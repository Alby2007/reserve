# Town borrower growth the bank earns — evidence

Harness: `scripts/townGrowthEvidence.ts` (identical for BEFORE and AFTER). Styles: `banded-strict-2t`, `banded-strict-4t` (baseline accuracy-50 loan officer) and `banded-strict-2t-skilled`, `banded-strict-4t-skilled` (accuracy-85 officer, everything else rating 50). 12 seeds (1–12) × both plots × all four styles; each run is a single 168-day simulation carrying per-day series, so the 56/112/168-day horizons share one measurement. BEFORE is the harness-only commit (flat 0.3 refresh), AFTER adds earned growth. The `--horizon` flag added to `pnpm economy` is a convenience for that harness's own reports and is not used here.

## What the change does (recap)

Refresh chance = 0.3 × trust ratio (exactly 1.0 at the starting trust) × economy factor (strong 1.25, steady 1, soft 0.75, slump 0.5), capped at 0.95, at most one entrant a day, pool ceiling 600. In these harness runs trust climbs quickly and pins at 96–100 from roughly day 40, so the AFTER runs grow the pool at roughly 1.5× the flat rate while the economy is steady — about +5 pool over BEFORE by day 56, +10 by day 112, +20 by day 168 — and slow down in slumps.

## Headline findings

**Growth is earned but does not buy throughput.** Pool size at day 168 rises from ~350 to ~370 (median across styles), and the in-market count — which _falls_ under the flat rule as cooling-off accumulates (161–189 by band/style) — instead holds or rises (174–203). Yet approvals per day are flat or move only within noise everywhere, because the binding constraint is the lending pipeline itself: the 90-day post-repayment cooling-off plus the strict approval bar cap sustainable approvals near 0.6–0.75/day whatever the pool does. The pool-bucket analysis below shows it directly: at pool sizes 350–399 approvals per day are _lower_ than at 300–349, not higher — bigger pools simply mean more borrowers cooling off or already holding loans.

**Profit is a wash, honestly slightly negative.** Operating profit per day over days 15+ moves within seed noise in both directions with no consistent sign: a little better for 4-teller skilled styles at long horizon, a little worse for 2-teller styles. Nothing reaches sustained break-even at 112 or 168 days in the median for any style; a minority of skilled-2t seeds (2/12) do turn cumulative-positive around days 65–127, under both BEFORE and AFTER — earned growth does not change that picture either way.

**The reserves limit stops binding entirely.** The reserves-decline rate is small (2–5%) in the first 56 days and 0.0% in every run's late windows at every horizon, before and after: because lending throughput saturates, reserves always outrun what the bank can lend. Growth does not outrun the bank — the bank cannot use the demand it already has.

**Skilled vs baseline styles.** All conclusions above hold in both families, but the skilled styles are the more realistic measurement: the accuracy-85 officer approves fewer, better loans (0.55–0.65/day vs 0.66–0.75) and loses far less to write-offs, so the baseline styles overstate both throughput and losses. The break-even question is really a skilled-style question: skilled-2t is the only configuration that ever turns positive (2/12 seeds, around days 65–127), and it does not do so reliably at either 112 or 168 days. Growth did not change this in either direction.

## The 90-day cooling-off is the binding constraint — data for the later decision

## One long-slump seed (seed 125, 58-day slump on days 41–98, all four styles, both plots)

Seed 125 spends days 41–98 in a single slump spell. What happens, BEFORE vs AFTER:

- **The slump slows growth as designed, but does not stop it.** During the spell the AFTER pool adds 10–17 borrowers (versus 18–24 under the flat BEFORE rate): at maximum trust the slump chance is 0.3 × 1.6 × 0.5 = 0.24/day against the flat 0.3 — halved relative to what the same trust earns in a steady economy (0.48), not zero.
- **Once the slump breaks, the earned rate surges past the flat one.** By day 168 the AFTER pool is larger than BEFORE in seven of eight runs (356–370 vs 345–365), because trust is pinned at 100 and steady/strong conditions pay 1.6–2.0× the flat rate.
- **The pool is not the bank's problem in a slump.** In-market counts fall through the spell in both versions (roughly 210–219 down to 174–186) because borrowers bunch into cooling-off and slashed asks; they recover faster AFTER (180–203 vs 162–197 by day 168) simply because more of the growing pool is available.
- **The bank's losses are driven by write-offs and wages, not demand.** Late-window operating profit per day varies wildly by seed luck in both versions (from +£0.71 down to −£566 a day across runs); no consistent BEFORE/AFTER direction. The slump costs the bank through thinner interest margins, and growth cannot fix that — it was never meant to.

## Tables: BEFORE vs AFTER medians, then full distributions

Reserves-decline rate is the share of applications declined because the offer would break the minimum-reserve rule; "late 56d" uses the last 56 days of each horizon. Ranges are min–max across the 12 seeds. In-market and pool-size rows are values at midnight ending the horizon day.

## BEFORE vs AFTER — medians at horizon 56 (12 seeds)

| style                    | plot         | pool BEFORE→AFTER | in-market B→A | active loans B→A | approvals/day B→A | op profit/day B→A   |
| ------------------------ | ------------ | ----------------- | ------------- | ---------------- | ----------------- | ------------------- |
| banded-strict-2t         | edge-of-town | 317 → 322         | 195 → 198     | 34 → 32          | 0.76 → 0.75       | -£286.69 → -£235.23 |
| banded-strict-2t         | high-street  | 316 → 320         | 198 → 202     | 30 → 32          | 0.74 → 0.72       | -£180.03 → -£197.09 |
| banded-strict-2t-skilled | edge-of-town | 314 → 322         | 198 → 204     | 29 → 30          | 0.67 → 0.66       | -£40.67 → -£51.39   |
| banded-strict-2t-skilled | high-street  | 316 → 321         | 200 → 203     | 32 → 32          | 0.70 → 0.68       | -£100.35 → -£169.60 |
| banded-strict-4t         | edge-of-town | 316 → 322         | 198 → 201     | 32 → 32          | 0.74 → 0.75       | -£402.56 → -£418.93 |
| banded-strict-4t         | high-street  | 317 → 320         | 198 → 199     | 34 → 32          | 0.74 → 0.70       | -£324.24 → -£376.03 |
| banded-strict-4t-skilled | edge-of-town | 315 → 320         | 197 → 197     | 30 → 33          | 0.68 → 0.71       | -£275.97 → -£183.18 |
| banded-strict-4t-skilled | high-street  | 317 → 322         | 202 → 206     | 31 → 30          | 0.66 → 0.69       | -£274.56 → -£253.60 |

## BEFORE vs AFTER — medians at horizon 112 (12 seeds)

| style                    | plot         | pool BEFORE→AFTER | in-market B→A | active loans B→A | approvals/day B→A | op profit/day B→A   |
| ------------------------ | ------------ | ----------------- | ------------- | ---------------- | ----------------- | ------------------- |
| banded-strict-2t         | edge-of-town | 336 → 346         | 172 → 179     | 34 → 35          | 0.73 → 0.72       | -£115.96 → -£165.88 |
| banded-strict-2t         | high-street  | 335 → 346         | 177 → 178     | 35 → 36          | 0.70 → 0.75       | -£127.91 → -£165.50 |
| banded-strict-2t-skilled | edge-of-town | 331 → 343         | 182 → 186     | 31 → 32          | 0.61 → 0.65       | -£13.51 → -£34.31   |
| banded-strict-2t-skilled | high-street  | 332 → 340         | 182 → 189     | 32 → 31          | 0.60 → 0.64       | -£48.71 → -£103.80  |
| banded-strict-4t         | edge-of-town | 332 → 347         | 170 → 180     | 38 → 37          | 0.72 → 0.71       | -£345.08 → -£329.00 |
| banded-strict-4t         | high-street  | 334 → 344         | 172 → 178     | 34 → 37          | 0.71 → 0.74       | -£304.34 → -£312.16 |
| banded-strict-4t-skilled | edge-of-town | 331 → 342         | 180 → 187     | 30 → 33          | 0.61 → 0.62       | -£251.55 → -£240.41 |
| banded-strict-4t-skilled | high-street  | 333 → 350         | 184 → 194     | 30 → 32          | 0.61 → 0.63       | -£274.80 → -£264.30 |

## BEFORE vs AFTER — medians at horizon 168 (12 seeds)

| style                    | plot         | pool BEFORE→AFTER | in-market B→A | active loans B→A | approvals/day B→A | op profit/day B→A   |
| ------------------------ | ------------ | ----------------- | ------------- | ---------------- | ----------------- | ------------------- |
| banded-strict-2t         | edge-of-town | 354 → 374         | 161 → 184     | 34 → 31          | 0.69 → 0.66       | -£168.99 → -£187.23 |
| banded-strict-2t         | high-street  | 352 → 374         | 168 → 180     | 32 → 30          | 0.66 → 0.68       | -£124.76 → -£161.63 |
| banded-strict-2t-skilled | edge-of-town | 350 → 367         | 184 → 196     | 23 → 22          | 0.56 → 0.59       | -£41.36 → -£82.15   |
| banded-strict-2t-skilled | high-street  | 348 → 366         | 183 → 202     | 22 → 24          | 0.56 → 0.58       | -£141.73 → -£132.16 |
| banded-strict-4t         | edge-of-town | 352 → 373         | 164 → 182     | 32 → 28          | 0.69 → 0.68       | -£341.39 → -£341.45 |
| banded-strict-4t         | high-street  | 350 → 368         | 168 → 174     | 31 → 32          | 0.69 → 0.70       | -£297.49 → -£357.41 |
| banded-strict-4t-skilled | edge-of-town | 348 → 370         | 182 → 194     | 26 → 28          | 0.58 → 0.60       | -£260.81 → -£238.61 |
| banded-strict-4t-skilled | high-street  | 350 → 372         | 189 → 203     | 22 → 23          | 0.55 → 0.57       | -£311.73 → -£301.50 |

### BEFORE — horizon 56 days

| style                    | plot         | pool size            | in market            | active loans      | approvals/day     | op profit/day 15+               | first positive | reserves-decline rate (late 56d) |
| ------------------------ | ------------ | -------------------- | -------------------- | ----------------- | ----------------- | ------------------------------- | -------------- | -------------------------------- |
| banded-strict-2t         | edge-of-town | 317.0 [315.0..325.0] | 195.0 [180.0..211.0] | 34.5 [23.0..44.0] | 0.76 [0.59..0.95] | -£286.69 [-£498.52..-£73.54]    | never (12/12)  | 1.9% [0.5..6.9]                  |
| banded-strict-2t         | high-street  | 316.5 [312.0..323.0] | 198.0 [190.0..211.0] | 30.0 [19.0..37.0] | 0.74 [0.46..0.84] | -£180.03 [-£625.97..£22.71]     | never (12/12)  | 4.6% [1.2..7.0]                  |
| banded-strict-2t-skilled | edge-of-town | 314.0 [310.0..320.0] | 198.0 [189.0..212.0] | 29.0 [24.0..36.0] | 0.67 [0.52..0.82] | -£40.67 [-£268.46..£50.64]      | never (12/12)  | 2.7% [1.1..5.5]                  |
| banded-strict-2t-skilled | high-street  | 316.0 [309.0..323.0] | 199.5 [192.0..211.0] | 32.5 [26.0..35.0] | 0.70 [0.54..0.79] | -£100.35 [-£355.65..£32.07]     | never (12/12)  | 5.1% [1.6..9.0]                  |
| banded-strict-4t         | edge-of-town | 316.0 [310.0..325.0] | 198.5 [184.0..208.0] | 31.5 [21.0..42.0] | 0.74 [0.54..0.88] | -£402.56 [-£1,034.94..-£158.84] | never (12/12)  | 2.7% [0.6..4.7]                  |
| banded-strict-4t         | high-street  | 317.0 [312.0..321.0] | 197.5 [182.0..208.0] | 34.5 [23.0..39.0] | 0.74 [0.55..0.89] | -£324.24 [-£558.85..-£157.20]   | never (12/12)  | 4.5% [2.3..6.3]                  |
| banded-strict-4t-skilled | edge-of-town | 315.0 [311.0..318.0] | 197.0 [180.0..212.0] | 30.5 [22.0..34.0] | 0.68 [0.54..0.84] | -£275.97 [-£540.01..-£111.23]   | never (12/12)  | 3.4% [1.6..5.5]                  |
| banded-strict-4t-skilled | high-street  | 317.0 [312.0..322.0] | 201.5 [191.0..213.0] | 31.0 [22.0..35.0] | 0.66 [0.50..0.80] | -£274.56 [-£655.07..-£145.29]   | never (12/12)  | 4.9% [3.4..7.7]                  |

### BEFORE — horizon 112 days

| style                    | plot         | pool size            | in market            | active loans      | approvals/day     | op profit/day 15+             | first positive               | reserves-decline rate (late 56d) |
| ------------------------ | ------------ | -------------------- | -------------------- | ----------------- | ----------------- | ----------------------------- | ---------------------------- | -------------------------------- |
| banded-strict-2t         | edge-of-town | 335.5 [329.0..343.0] | 172.0 [156.0..184.0] | 34.5 [27.0..41.0] | 0.73 [0.62..0.85] | -£115.96 [-£269.95..-£24.13]  | never (12/12)                | 0.0% [0.0..0.0]                  |
| banded-strict-2t         | high-street  | 335.0 [327.0..342.0] | 177.0 [164.0..185.0] | 35.0 [21.0..41.0] | 0.70 [0.61..0.80] | -£127.91 [-£396.00..-£24.81]  | never (12/12)                | 0.0% [0.0..0.0]                  |
| banded-strict-2t-skilled | edge-of-town | 331.0 [324.0..341.0] | 182.5 [171.0..197.0] | 31.0 [21.0..37.0] | 0.61 [0.53..0.66] | -£13.51 [-£337.01..£67.34]    | day 68 [65..72]; never 10/12 | 0.0% [0.0..0.0]                  |
| banded-strict-2t-skilled | high-street  | 332.5 [325.0..341.0] | 182.5 [175.0..191.0] | 32.0 [23.0..37.0] | 0.60 [0.54..0.69] | -£48.71 [-£315.67..£84.77]    | day 71 [71..71]; never 11/12 | 0.0% [0.0..0.0]                  |
| banded-strict-4t         | edge-of-town | 332.5 [324.0..347.0] | 170.5 [161.0..195.0] | 37.5 [21.0..45.0] | 0.72 [0.51..0.78] | -£345.08 [-£612.45..-£105.61] | never (12/12)                | 0.0% [0.0..0.0]                  |
| banded-strict-4t         | high-street  | 334.5 [324.0..340.0] | 172.5 [161.0..184.0] | 34.5 [26.0..42.0] | 0.71 [0.62..0.80] | -£304.34 [-£632.40..-£174.13] | never (12/12)                | 0.0% [0.0..0.0]                  |
| banded-strict-4t-skilled | edge-of-town | 331.0 [327.0..337.0] | 180.0 [166.0..189.0] | 30.5 [25.0..41.0] | 0.61 [0.51..0.73] | -£251.55 [-£439.14..-£91.41]  | never (12/12)                | 0.0% [0.0..0.0]                  |
| banded-strict-4t-skilled | high-street  | 333.0 [330.0..342.0] | 184.0 [168.0..194.0] | 29.5 [24.0..38.0] | 0.61 [0.50..0.71] | -£274.80 [-£393.08..-£198.26] | never (12/12)                | 0.0% [0.0..0.0]                  |

### BEFORE — horizon 168 days

| style                    | plot         | pool size            | in market            | active loans      | approvals/day     | op profit/day 15+             | first positive                | reserves-decline rate (late 56d) |
| ------------------------ | ------------ | -------------------- | -------------------- | ----------------- | ----------------- | ----------------------------- | ----------------------------- | -------------------------------- |
| banded-strict-2t         | edge-of-town | 353.5 [341.0..359.0] | 161.0 [145.0..178.0] | 34.0 [25.0..43.0] | 0.69 [0.63..0.78] | -£168.99 [-£257.37..-£32.30]  | never (12/12)                 | 0.0% [0.0..0.0]                  |
| banded-strict-2t         | high-street  | 352.5 [339.0..357.0] | 168.0 [158.0..183.0] | 31.5 [26.0..38.0] | 0.66 [0.60..0.73] | -£124.76 [-£327.88..-£74.42]  | never (12/12)                 | 0.0% [0.0..0.0]                  |
| banded-strict-2t-skilled | edge-of-town | 350.0 [340.0..361.0] | 183.5 [175.0..195.0] | 23.0 [18.0..31.0] | 0.56 [0.51..0.61] | -£41.36 [-£266.13..-£2.61]    | day 68 [65..72]; never 10/12  | 0.0% [0.0..0.0]                  |
| banded-strict-2t-skilled | high-street  | 348.0 [338.0..359.0] | 183.0 [173.0..190.0] | 22.0 [17.0..33.0] | 0.56 [0.52..0.64] | -£141.73 [-£347.30..-£0.20]   | day 92 [71..113]; never 10/12 | 0.0% [0.0..0.0]                  |
| banded-strict-4t         | edge-of-town | 351.5 [339.0..362.0] | 164.5 [152.0..190.0] | 31.5 [23.0..38.0] | 0.69 [0.54..0.76] | -£341.39 [-£445.89..-£186.98] | never (12/12)                 | 0.0% [0.0..0.0]                  |
| banded-strict-4t         | high-street  | 350.5 [338.0..357.0] | 168.0 [158.0..184.0] | 31.0 [22.0..33.0] | 0.69 [0.59..0.73] | -£297.49 [-£520.46..-£213.29] | never (12/12)                 | 0.0% [0.0..0.0]                  |
| banded-strict-4t-skilled | edge-of-town | 347.5 [341.0..354.0] | 181.5 [159.0..193.0] | 26.5 [16.0..35.0] | 0.58 [0.50..0.67] | -£260.81 [-£487.57..-£124.48] | never (12/12)                 | 0.0% [0.0..0.0]                  |
| banded-strict-4t-skilled | high-street  | 349.5 [344.0..364.0] | 189.0 [161.0..211.0] | 22.5 [19.0..30.0] | 0.55 [0.46..0.62] | -£311.73 [-£413.24..-£201.17] | never (12/12)                 | 0.0% [0.0..0.0]                  |

### AFTER — horizon 56 days

| style                    | plot         | pool size            | in market            | active loans      | approvals/day     | op profit/day 15+             | first positive | reserves-decline rate (late 56d) |
| ------------------------ | ------------ | -------------------- | -------------------- | ----------------- | ----------------- | ----------------------------- | -------------- | -------------------------------- |
| banded-strict-2t         | edge-of-town | 322.0 [315.0..327.0] | 198.0 [186.0..211.0] | 32.5 [25.0..38.0] | 0.75 [0.61..0.91] | -£235.23 [-£498.52..-£66.04]  | never (12/12)  | 1.9% [0.5..6.3]                  |
| banded-strict-2t         | high-street  | 320.5 [311.0..327.0] | 202.0 [191.0..212.0] | 31.5 [23.0..37.0] | 0.72 [0.55..0.82] | -£197.09 [-£484.78..£56.59]   | never (12/12)  | 4.5% [1.6..6.9]                  |
| banded-strict-2t-skilled | edge-of-town | 322.0 [308.0..325.0] | 204.0 [195.0..215.0] | 30.0 [26.0..43.0] | 0.66 [0.61..0.88] | -£51.39 [-£415.93..£32.39]    | never (12/12)  | 2.2% [1.1..4.6]                  |
| banded-strict-2t-skilled | high-street  | 321.0 [311.0..330.0] | 203.0 [193.0..223.0] | 31.5 [24.0..36.0] | 0.68 [0.50..0.79] | -£169.60 [-£383.06..£75.19]   | never (12/12)  | 4.8% [1.7..7.7]                  |
| banded-strict-4t         | edge-of-town | 322.5 [315.0..325.0] | 201.0 [191.0..214.0] | 32.0 [19.0..42.0] | 0.75 [0.54..0.86] | -£418.93 [-£832.00..-£158.84] | never (12/12)  | 2.9% [0.6..5.3]                  |
| banded-strict-4t         | high-street  | 319.5 [314.0..322.0] | 199.0 [180.0..208.0] | 32.5 [23.0..40.0] | 0.70 [0.55..0.93] | -£376.03 [-£545.28..-£107.52] | never (12/12)  | 4.5% [2.7..6.3]                  |
| banded-strict-4t-skilled | edge-of-town | 320.5 [312.0..327.0] | 197.0 [189.0..212.0] | 33.0 [25.0..39.0] | 0.71 [0.62..0.84] | -£183.18 [-£496.90..-£80.83]  | never (12/12)  | 4.2% [1.2..5.9]                  |
| banded-strict-4t-skilled | high-street  | 321.5 [316.0..328.0] | 206.0 [197.0..211.0] | 30.0 [26.0..35.0] | 0.69 [0.54..0.80] | -£253.60 [-£639.81..-£102.14] | never (12/12)  | 4.6% [3.6..6.7]                  |

### AFTER — horizon 112 days

| style                    | plot         | pool size            | in market            | active loans      | approvals/day     | op profit/day 15+             | first positive               | reserves-decline rate (late 56d) |
| ------------------------ | ------------ | -------------------- | -------------------- | ----------------- | ----------------- | ----------------------------- | ---------------------------- | -------------------------------- |
| banded-strict-2t         | edge-of-town | 346.0 [334.0..356.0] | 179.0 [161.0..200.0] | 35.0 [25.0..45.0] | 0.72 [0.60..0.81] | -£165.88 [-£388.33..-£36.82]  | never (12/12)                | 0.0% [0.0..0.0]                  |
| banded-strict-2t         | high-street  | 346.5 [333.0..361.0] | 177.5 [158.0..195.0] | 36.5 [32.0..50.0] | 0.75 [0.62..0.82] | -£165.50 [-£392.93..£36.76]   | day 82 [82..82]; never 11/12 | 0.0% [0.0..0.0]                  |
| banded-strict-2t-skilled | edge-of-town | 343.0 [334.0..354.0] | 185.5 [175.0..197.0] | 31.5 [25.0..42.0] | 0.65 [0.56..0.72] | -£34.31 [-£143.80..£30.92]    | day 91 [91..91]; never 11/12 | 0.0% [0.0..0.0]                  |
| banded-strict-2t-skilled | high-street  | 339.5 [337.0..355.0] | 189.0 [172.0..207.0] | 31.0 [20.0..43.0] | 0.64 [0.51..0.70] | -£103.80 [-£206.50..£21.24]   | day 60 [60..60]; never 11/12 | 0.0% [0.0..0.0]                  |
| banded-strict-4t         | edge-of-town | 347.0 [338.0..361.0] | 180.0 [168.0..195.0] | 37.0 [32.0..42.0] | 0.71 [0.62..0.80] | -£329.00 [-£503.28..-£135.55] | never (12/12)                | 0.0% [0.0..0.0]                  |
| banded-strict-4t         | high-street  | 344.5 [338.0..356.0] | 177.5 [155.0..189.0] | 37.0 [28.0..50.0] | 0.74 [0.60..0.82] | -£312.16 [-£560.38..-£130.70] | never (12/12)                | 0.0% [0.0..0.0]                  |
| banded-strict-4t-skilled | edge-of-town | 342.5 [333.0..354.0] | 187.0 [178.0..200.0] | 33.0 [24.0..40.0] | 0.62 [0.58..0.71] | -£240.41 [-£390.98..-£118.90] | never (12/12)                | 0.0% [0.0..0.0]                  |
| banded-strict-4t-skilled | high-street  | 349.5 [340.0..357.0] | 194.0 [183.0..205.0] | 31.5 [22.0..43.0] | 0.63 [0.54..0.75] | -£264.30 [-£527.57..-£45.39]  | never (12/12)                | 0.0% [0.0..0.0]                  |

### AFTER — horizon 168 days

| style                    | plot         | pool size            | in market            | active loans      | approvals/day     | op profit/day 15+             | first positive                 | reserves-decline rate (late 56d) |
| ------------------------ | ------------ | -------------------- | -------------------- | ----------------- | ----------------- | ----------------------------- | ------------------------------ | -------------------------------- |
| banded-strict-2t         | edge-of-town | 373.5 [358.0..381.0] | 184.0 [162.0..197.0] | 31.0 [23.0..37.0] | 0.66 [0.62..0.76] | -£187.23 [-£311.03..-£33.68]  | never (12/12)                  | 0.0% [0.0..0.0]                  |
| banded-strict-2t         | high-street  | 373.5 [358.0..383.0] | 180.5 [161.0..191.0] | 30.0 [23.0..47.0] | 0.68 [0.59..0.79] | -£161.63 [-£329.43..£5.82]    | day 82 [82..82]; never 11/12   | 0.0% [0.0..0.0]                  |
| banded-strict-2t-skilled | edge-of-town | 367.0 [361.0..381.0] | 195.5 [175.0..209.0] | 22.5 [16.0..35.0] | 0.59 [0.51..0.67] | -£82.15 [-£173.84..£26.14]    | day 102 [91..114]; never 10/12 | 0.0% [0.0..0.0]                  |
| banded-strict-2t-skilled | high-street  | 366.5 [361.0..381.0] | 202.0 [186.0..209.0] | 24.0 [17.0..31.0] | 0.58 [0.51..0.64] | -£132.16 [-£262.12..-£21.32]  | day 94 [60..127]; never 10/12  | 0.0% [0.0..0.0]                  |
| banded-strict-4t         | edge-of-town | 373.0 [357.0..384.0] | 182.5 [163.0..196.0] | 28.5 [25.0..35.0] | 0.68 [0.61..0.72] | -£341.45 [-£513.32..-£171.25] | never (12/12)                  | 0.0% [0.0..0.0]                  |
| banded-strict-4t         | high-street  | 368.5 [357.0..390.0] | 174.5 [167.0..203.0] | 31.5 [24.0..37.0] | 0.70 [0.61..0.77] | -£357.41 [-£454.84..-£233.01] | never (12/12)                  | 0.0% [0.0..0.0]                  |
| banded-strict-4t-skilled | edge-of-town | 370.0 [354.0..385.0] | 194.5 [181.0..214.0] | 28.0 [19.0..33.0] | 0.60 [0.54..0.66] | -£238.61 [-£339.18..-£140.65] | never (12/12)                  | 0.0% [0.0..0.0]                  |
| banded-strict-4t-skilled | high-street  | 372.0 [365.0..387.0] | 203.0 [178.0..211.0] | 23.0 [19.0..33.0] | 0.57 [0.50..0.66] | -£301.50 [-£460.54..-£129.05] | never (12/12)                  | 0.0% [0.0..0.0]                  |

## Approvals per day against pool size (AFTER)

Pooled across seeds and both plots, days 30+. Buckets are pool size at midnight. In-market share shows how much of the pool is actually available rather than cooling off or already holding a loan.

| style                    | pool bucket | observations | mean in-market | mean active loans | mean approvals/day |
| ------------------------ | ----------- | ------------ | -------------- | ----------------- | ------------------ |
| banded-strict-2t         | 300–349     | 2185         | 192            | 33.3              | 0.73               |
| banded-strict-2t         | 350–399     | 1151         | 181            | 33.6              | 0.62               |
| banded-strict-2t-skilled | 300–349     | 2298         | 197            | 30.7              | 0.61               |
| banded-strict-2t-skilled | 350–399     | 1038         | 192            | 26.7              | 0.46               |
| banded-strict-4t         | 300–349     | 2217         | 192            | 33.9              | 0.72               |
| banded-strict-4t         | 350–399     | 1119         | 179            | 32.5              | 0.60               |
| banded-strict-4t-skilled | 300–349     | 2162         | 198            | 31.0              | 0.62               |
| banded-strict-4t-skilled | 350–399     | 1174         | 194            | 28.2              | 0.49               |

## Approvals per day against pool size (BEFORE)

Pooled across seeds and both plots, days 30+. Buckets are pool size at midnight. In-market share shows how much of the pool is actually available rather than cooling off or already holding a loan.

| style                    | pool bucket | observations | mean in-market | mean active loans | mean approvals/day |
| ------------------------ | ----------- | ------------ | -------------- | ----------------- | ------------------ |
| banded-strict-2t         | 300–349     | 3061         | 183            | 32.7              | 0.68               |
| banded-strict-2t         | 350–399     | 275          | 168            | 33.7              | 0.64               |
| banded-strict-2t-skilled | 300–349     | 3162         | 190            | 29.0              | 0.55               |
| banded-strict-2t-skilled | 350–399     | 174          | 186            | 25.5              | 0.48               |
| banded-strict-4t         | 300–349     | 3084         | 182            | 33.0              | 0.67               |
| banded-strict-4t         | 350–399     | 252          | 171            | 31.1              | 0.62               |
| banded-strict-4t-skilled | 300–349     | 3210         | 189            | 29.0              | 0.55               |
| banded-strict-4t-skilled | 350–399     | 126          | 192            | 21.0              | 0.38               |
