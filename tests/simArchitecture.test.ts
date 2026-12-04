/**
 * Architecture guardrails for the simulation package.
 *
 * Two honest enforcement mechanisms, both dependency-free by design:
 *
 * 1. Export inventory — the public interface of `@reserve/sim` is the export
 *    surface of `packages/sim/src/index.ts`. It must not grow accidentally:
 *    every addition is a deliberate act that includes updating the inventory
 *    file in the same commit.
 *
 * 2. Dependency-direction ratchet — module cycles and layering violations
 *    inside sim are architecture debt. Today's violations are baselined
 *    honestly; the ratchet fails on any NEW violation, and also fails when a
 *    baselined violation is FIXED until the baseline is tightened — so the
 *    baseline can only shrink, never quietly grow.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const simSrc = join(repoRoot, 'packages/sim/src');

/** Every exported name in index.ts, with type-only exports prefixed 'type '. */
function exportSurface(indexSource: string): string[] {
  const names: string[] = [];
  const blockPattern = /export\s+(type\s+)?\{([^}]*)\}\s*from\s*'[^']*'/gs;
  for (const match of indexSource.matchAll(blockPattern)) {
    const blockIsType = match[1] !== undefined;
    for (const entry of (match[2] ?? '').split(',')) {
      let name = entry.trim();
      if (name === '') continue;
      let entryIsType = blockIsType;
      if (name.startsWith('type ')) {
        entryIsType = true;
        name = name.slice(5).trim();
      }
      const alias = name.split(/\s+as\s+/);
      name = (alias[1] ?? alias[0] ?? '').trim();
      names.push(entryIsType ? `type ${name}` : name);
    }
  }
  return names.sort();
}

/** Module graph edges: module -> imported relative modules (all imports count as coupling). */
function simModuleGraph(): Map<string, string[]> {
  const graph = new Map<string, string[]>();
  const importPattern =
    /import(?:\s+type)?(?:\s|\n)+(?:\{[^}]*\}|\*\s+as\s+\w+|\w+)?\s*from\s*'(\.\/[^']*)'/gs;
  for (const file of readdirSync(simSrc).filter((f) => f.endsWith('.ts'))) {
    const module = file.replace(/\.ts$/, '');
    const source = readFileSync(join(simSrc, file), 'utf-8');
    const targets: string[] = [];
    for (const match of source.matchAll(importPattern)) {
      const target = (match[1] ?? '').replace(/^\.\//, '').replace(/\.js$/, '');
      if (target !== '' && target !== module) targets.push(target);
    }
    graph.set(module, targets);
  }
  return graph;
}

/** Strongly connected components of size > 1 — the module cycles. */
function findCycles(graph: Map<string, string[]>): string[][] {
  // Tarjan's algorithm, iterative.
  const index = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const cycles: string[][] = [];
  let counter = 0;

  for (const start of graph.keys()) {
    if (index.has(start)) continue;
    const work: Array<[string, number]> = [[start, 0]];
    while (work.length > 0) {
      const frame = work[work.length - 1];
      if (frame === undefined) break;
      const [node, childIndex] = frame;
      if (childIndex === 0) {
        index.set(node, counter);
        lowlink.set(node, counter);
        counter += 1;
        stack.push(node);
        onStack.add(node);
      }
      const children = graph.get(node) ?? [];
      if (childIndex < children.length) {
        work[work.length - 1] = [node, childIndex + 1];
        const child = children[childIndex];
        if (child === undefined || !graph.has(child)) continue;
        if (!index.has(child)) {
          work.push([child, 0]);
        } else if (onStack.has(child)) {
          lowlink.set(node, Math.min(lowlink.get(node) ?? 0, index.get(child) ?? 0));
        }
      } else {
        work.pop();
        if (work.length > 0) {
          const parentFrame = work[work.length - 1];
          if (parentFrame !== undefined) {
            const parent = parentFrame[0];
            lowlink.set(parent, Math.min(lowlink.get(parent) ?? 0, lowlink.get(node) ?? 0));
          }
        }
        if (lowlink.get(node) === index.get(node)) {
          const component: string[] = [];
          let member: string;
          do {
            member = stack.pop() ?? '';
            onStack.delete(member);
            component.push(member);
          } while (member !== node);
          if (component.length > 1) cycles.push(component.sort());
        }
      }
    }
  }
  return cycles.sort((a, b) => (a[0] ?? '').localeCompare(b[0] ?? ''));
}

/** Deep imports into sim internals from anywhere outside the package — game must use the public surface. */
function gameDeepImports(): string[] {
  const violations: string[] = [];
  const scan = (dir: string, label: string): void => {
    const walk = (current: string): void => {
      for (const entry of readdirSync(current, { withFileTypes: true })) {
        if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name.startsWith('.')) {
          continue;
        }
        const full = join(current, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (/\.(ts|tsx)$/.test(entry.name)) {
          const source = readFileSync(full, 'utf-8');
          const pattern = /from\s*'(@reserve\/sim\/(?!index)|[^'"]*packages\/sim\/src)[^']*'/g;
          for (const match of source.matchAll(pattern)) {
            const matched = match[0];
            violations.push(
              `${label}:${full.slice(repoRoot.length + 1)} imports '${matched.slice(6, -1)}'`,
            );
          }
        }
      }
    };
    walk(dir);
  };
  scan(join(repoRoot, 'packages/game/src'), 'game');
  scan(join(repoRoot, 'tests'), 'tests');
  scan(join(repoRoot, 'scripts'), 'scripts');
  return violations.sort();
}

const canonical = (cycles: string[][]): string[] => cycles.map((c) => c.join(' <-> ')).sort();

describe('sim architecture guardrails', () => {
  it('export surface matches the checked-in inventory exactly', () => {
    const indexSource = readFileSync(join(simSrc, 'index.ts'), 'utf-8');
    // The surface is pure re-export blocks by convention: a direct export
    // would bypass inventory review of where the symbol actually lives.
    const directExports = [
      ...indexSource.matchAll(
        /^export\s+(?!\{|type\s+\{)(const|let|var|function|class|interface|type\s+\w)/gm,
      ),
    ].map((match) => match[0].trim());
    expect(
      directExports,
      `index.ts is a pure re-export surface; move these declarations to their owning module: ${directExports.join(', ')}`,
    ).toEqual([]);
    const actual = exportSurface(indexSource);
    const inventoryPath = join(repoRoot, 'packages/sim/export-inventory.txt');
    const expected = readFileSync(inventoryPath, 'utf-8')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '' && !line.startsWith('#'))
      .sort();
    const added = actual.filter((name) => !expected.includes(name));
    const removed = expected.filter((name) => !actual.includes(name));
    const problems: string[] = [];
    if (added.length > 0) {
      problems.push(
        `new exports not in the inventory: ${added.join(', ')} — if deliberate, add them to packages/sim/export-inventory.txt in this commit; the public interface grows only on purpose`,
      );
    }
    if (removed.length > 0) {
      problems.push(
        `inventory entries no longer exported: ${removed.join(', ')} — remove them from the inventory in this commit`,
      );
    }
    expect(problems, problems.join('\n')).toEqual([]);
  });

  it('dependency-direction ratchet: no new cycles, no quietly-fixed ones', () => {
    const cycles = canonical(findCycles(simModuleGraph()));
    const baselinePath = join(repoRoot, 'tests/fixtures/simArchitectureBaseline.json');
    const baseline = JSON.parse(readFileSync(baselinePath, 'utf-8')) as {
      cycles: Array<{ modules: string } | string>;
    };
    const current = new Set(cycles);
    const baselined = new Set(
      baseline.cycles.map((entry) => (typeof entry === 'string' ? entry : entry.modules)),
    );
    const newViolations = cycles.filter((c) => !baselined.has(c));
    const baselinedNames = baseline.cycles.map((entry) =>
      typeof entry === 'string' ? entry : entry.modules,
    );
    const fixedViolations = baselinedNames.filter((c) => !current.has(c));
    const problems: string[] = [];
    if (newViolations.length > 0) {
      problems.push(
        `NEW dependency cycles: ${newViolations.join('; ')} — module cycles are architecture debt and new ones are not admitted`,
      );
    }
    if (fixedViolations.length > 0) {
      problems.push(
        `baselined cycles now FIXED: ${fixedViolations.join('; ')} — tighten tests/fixtures/simArchitectureBaseline.json in this commit to ratchet the win`,
      );
    }
    expect(problems, problems.join('\n')).toEqual([]);
  });

  it('active-branch seam: direct branches[0] indexing only where genuinely positional', () => {
    const baselinePath = join(repoRoot, 'tests/fixtures/activeBranchBaseline.json');
    const baseline = JSON.parse(readFileSync(baselinePath, 'utf-8')) as {
      allowed: Record<string, number>;
    };
    const roots = ['packages/sim/src', 'packages/game/src', 'scripts'];
    const actual = new Map<string, number>();
    for (const root of roots) {
      const walk = (): void => {
        for (const entry of readdirSync(join(repoRoot, root), { withFileTypes: true })) {
          if (entry.name === 'dist' || entry.name === 'node_modules') continue;
          const rel = `${root}/${entry.name}`;
          if (entry.isDirectory()) {
            for (const sub of readdirSync(join(repoRoot, rel))) {
              if (/\.(ts|tsx)$/.test(sub)) {
                const subRel = `${rel}/${sub}`;
                const count = (
                  readFileSync(join(repoRoot, subRel), 'utf-8').match(/branches\[0\]/g) ?? []
                ).length;
                if (count > 0) actual.set(subRel, (actual.get(subRel) ?? 0) + count);
              }
            }
          } else if (/\.(ts|tsx)$/.test(entry.name)) {
            const count = (readFileSync(join(repoRoot, rel), 'utf-8').match(/branches\[0\]/g) ?? [])
              .length;
            if (count > 0) actual.set(rel, (actual.get(rel) ?? 0) + count);
          }
        }
      };
      walk();
    }
    const problems: string[] = [];
    for (const [file, count] of actual) {
      const allowed = baseline.allowed[file] ?? 0;
      if (count > allowed) {
        problems.push(
          `${file}: ${count} direct branches[0] uses (baseline allows ${allowed}) — use getActiveBranch; direct indexing is for genuinely positional semantics only`,
        );
      }
    }
    for (const [file, count] of Object.entries(baseline.allowed)) {
      const current = actual.get(file) ?? 0;
      if (current < count) {
        problems.push(
          `${file}: direct uses dropped to ${current} (baseline ${count}) — tighten tests/fixtures/activeBranchBaseline.json to ratchet the win`,
        );
      }
    }
    expect(problems, problems.join('\n')).toEqual([]);
  });

  it('nothing outside sim reaches into sim internals', () => {
    const violations = gameDeepImports();
    expect(
      violations,
      `deep imports bypass the public interface:\n${violations.join('\n')}`,
    ).toEqual([]);
  });
});
