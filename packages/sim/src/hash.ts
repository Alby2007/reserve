import type { World } from './world.js';

function isPlainJsonObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  const prototype = Object.getPrototypeOf(value) as object | null;
  return prototype === Object.prototype || prototype === null;
}

export function canonicalJson(value: unknown): string {
  if (value === null) {
    return 'null';
  }

  if (typeof value === 'string' || typeof value === 'boolean') {
    return JSON.stringify(value);
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new Error('Cannot hash NaN or Infinity');
    }

    return Object.is(value, -0) ? '0' : JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }

  if (isPlainJsonObject(value)) {
    if (Object.getOwnPropertySymbols(value).length > 0) {
      throw new Error('Cannot hash symbol-keyed data');
    }

    const entries = Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`);

    return `{${entries.join(',')}}`;
  }

  throw new Error('Cannot hash a value that is not plain JSON-safe data');
}

// 64-bit FNV-1a in exact number arithmetic, bit-identical to the BigInt form.
// The prime is 2^40 + 435, so x·prime mod 2^64 splits into exact pieces:
// x·2^40 contributes (lo mod 2^24)·2^8 to the high word only, and x·435 is
// exact in doubles for both words (41 bits at most, within the 53-bit
// mantissa). Math.imul supplies the low 32 bits of the high-word product.
const INVERSE_TWO_POW_32 = 1 / 4294967296;

function fnv1a64(text: string): string {
  let hi = 0xcbf29ce4;
  let lo = 0x84222325;

  for (let index = 0; index < text.length; index += 1) {
    lo = (lo ^ text.charCodeAt(index)) >>> 0;
    const product = lo * 435;
    const carry = Math.floor(product * INVERSE_TWO_POW_32);
    hi = (Math.imul(hi, 435) + Math.imul(lo & 0xffffff, 256) + carry) >>> 0;
    lo = product - carry * 4294967296;
  }

  return hi.toString(16).padStart(8, '0') + (lo >>> 0).toString(16).padStart(8, '0');
}

/** Returns a stable non-cryptographic hash, independent of object key insertion order. */
export function hashWorld(world: World): string {
  return fnv1a64(canonicalJson(world));
}
