# Experiment: refusing to dodge, fines, and drift-following rights

Branch `exp/refusal-penalty`. Not merged into `main`: the results below show the mechanism does not feed the
drift-following resellable-rights idea.

## What was added (engine.js, behind `cfg.refuse`, off by default)

- The satellite told to yield may refuse. It compares its net cost of complying (yield cost minus any payment)
  with its private expected loss from staying put: Pc × (own satellite value + its fleet's share of
  satellites in that ±30 km shell × debris harm), plus a regulator's fine `fineMult × Pc × $20M`.
- If it refuses, the keeper makes the same choice, unpaid. If neither moves, the risk stays.

## Runs

`refusal.js`: one day, 20 companies, ~3,000 satellites, radar tracking, 6 h warning, Pc ≥ 1e-5, seeds 1–3.

| Rule | Fine (× Pc × $20M) | Own-fleet debris risk | Refusals/day | Collision prob./day | Avoidance Δv |
|---|---|---|---|---|---|
| First-come, no refusal | – | – | 0 | 3.2e-3 | 8.2 m/s |
| First-come | 0 | no | 84 of ~85 unpaid yields | 1.3e-2 | 3.4 |
| First-come | 0 | yes | 82 | 1.3e-2 | 3.8 |
| First-come | 1 (Pigouvian) | yes | 62 | 7.6e-3 | 5.3 |
| First-come | 10 | yes | 14 | 3.4e-3 | 7.7 |
| Second-price market | 0 | yes | **0** | 3.1e-3 | 8.1 |

- Fine needed to stop a refusal: median 3×, 90th percentile 15× the expected social harm (Pc × $20M), i.e.
  about $5k–12k per conjunction against an expected harm of about $2k.
- Paying the yielder its cost (the market) makes compliance self-enforcing with no fine at all.
- Right of way is worth about $180 per satellite-day (cheaper side's yield cost) against about $5,840 of
  revenue per satellite-day: about 3% of what a satellite earns.

`drift.js`: 48 licence-like orbits per seed (half sun-synchronous), seeds 1–3, epochs every 30 days to day 180.

| | Sun-synchronous | Inclined |
|---|---|---|
| Close approaches < 50 km per 12 h (median) | 51 | 38 |
| Variation of that exposure over 180 days (CV) | 0.22 (0.14 is pure noise) | 0.26 (0.16 is noise) |
| Variation of day-0 best user's coverage value (CV) | 0.07 | 0.75 |
| Day-0 best user still best | 100% of epochs | 43% |
| Correlation of exposure with coverage value over time | – | median 0.07 |

Conjunction exposure, which is what right of way protects, barely moves with nodal drift and is unrelated to
the coverage-value drift that the resellable-rights idea is built on.

Reproduce: `node experiments/refusal.js <seed> <fcfs|vickrey> <fineMult> <selfDebris 0|1> <refuse 0|1>` and
`LIM=50 node experiments/drift.js <seed>`.
