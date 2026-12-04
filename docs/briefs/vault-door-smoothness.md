# Vault door slide smoothness brief

Goal: the vault door's slow functional slide reads jerky in live play — make it visibly smooth. Cosmetic-only polish on top of the functional door state; zero sim behaviour change.

Branch: `vault-door-smoothness` (brief already recorded here). One focused PR.

## Status checklist

- [x] Vault door slide animates smoothly.
- [x] Ordinary doors unaffected or equally smooth.
- [x] Browser verification; `pnpm check` green.

## Context

Since the cash-logistics milestone the vault door is _functional_: opening spans 6 in-game minutes, closing 2 — the leaf should travel continuously across that whole slow motion. What the user sees instead is jerky/stepped movement. Ordinary doors kept their 200ms cosmetic tween and are not the complaint — but check whether they share the render path.

## Likely root cause (investigate, don't assume)

The slide position probably derives from tick-quantized sim progress — progress updating once per tick (5 per second at 1x) rather than interpolating smoothly per frame. People movement already solves exactly this problem with frame-based interpolation between sim positions; the door leaf should use the same approach — renderer-side smoothing of a changing sim quantity, never new sim state. If the cause turns out different (e.g. stepped redraw thresholds or integer-pixel rounding), report what it actually was.

## Requirements

- The leaf's position must be continuous across the whole open/close duration — no visible stepping at any game speed, including 4x where ticks come faster.
- Direction, pocket geometry, timing and all functional behaviour unchanged — this is purely how an already-changing position is drawn.
- Ordinary cosmetic doors: if they share the mechanism, smooth them equally; if they're already fine, don't touch them.
- Art-off fallback slides smoothly too.

## Verification

- Browser evidence on a live bank with cash trips running: the vault door visibly gliding during a teller's wait. Frozen mid-slide captures are hard (the capture round-trip problem from the polish milestone) — instead verify live and describe honestly, or capture two frames a fraction of a second apart showing continuous positional progression.
- `pnpm check` green; keep pure geometry in tested helpers where it exists.
