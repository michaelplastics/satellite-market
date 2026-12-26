# GPU cluster slot market

The compute version of the port/canal model (`../ports`). A GPU cluster is the port: jobs are ships, GPU-hours are
berth windows, and node failures, power caps and demand surges play the canal's water level.

- `engine.js`: the sim (no DOM). Replays a real job trace; rules: `quota`, `fcfs`, `priority`, `spot`, `queue`, `market`
  (tradeable reservations; `postedPrice` = a fixed price or `'ladder'`, a random report-independent price per offer).
- `data/venus.json`: GPU jobs and team quotas from the SenseTime Helios "Venus" cluster, Apr-Sep 2020
  (Hu et al., SC '21; [HeliosData](https://github.com/S-Lab-System-Group/HeliosData), CC BY 4.0), built by
  `tools/helios_extract.py`. `data/trace-stats.json`: summary statistics for all four Helios clusters.
- `tools/fit.js`: checks the status quo against the trace's queueing delays (fit.json).
- `tools/experiments.js` -> `results.json` (groups can run in parallel and be joined with `tools/merge.js`); `tools/learn.js` -> `learn.json` (learning bidders);
  `tools/check-cluster.js uranus` -> `check-uranus.json` (needs `helios_extract.py` run locally for uranus.json).
- `tools/run.js [mech] [scenario] [seed]`: one run.

## Google's Quota Marketplace (`mech: 'qm'`)

A version of the credit market in Sivan et al., "Quota Marketplace" (OSDI '26, [arXiv 2607.09802](https://arxiv.org/abs/2607.09802)),
on one pool and one chip type. Each minute every team bids credits, `min(demand, bid / price)` GPUs are granted at the lowest
price that fits the pool, bids must be affordable for 120 minutes, and teams pay for GPUs they occupy. Three relatives share
its scheduler and differ only in the entitlement: `static` (fixed quotas plus opportunistic use of idle GPUs), `share`
(spare quota re-divided by team weight, no money) and `global` (one queue by true value, a benchmark).

- `strat: {team: {shade, phantom}}` makes teams strategic: `shade` multiplies their limit prices, `phantom` adds demand for
  jobs that never run, as a multiple of quota. `qm: {charge: 'alloc'}` charges for quota granted instead of GPUs used.
- `tools/qm.js <load|deviate|learn|learn2|robust>` -> `qm/<part>.json` (3-10 minutes each on 4 cores).
- Not in the paper, so assumed: income leverage of 10, a balance target of 24 h of income, how bidders pace spending, free
  opportunistic use of idle GPUs, and teams running their own most valuable jobs first. See `QM` in engine.js.

## When prices pay: theory and checks on the waiting costs

- `tools/when.js <load|budget|spread|values|misjudge>` -> `theory/<part>.json`: fair share (`share`), the market (`qm`), the market
  with credits so plentiful no budget binds (`free`) and the cμ rule (`cmu`, mech `global`: most waiting cost per GPU-hour of
  work left goes first). Every row lists 20 runs: 5 separate 28-day windows x 4 seeds. Treat the 5 windows, not the 20 runs,
  as the sample.
- `tools/theory.js` -> `theory/fluid.json`: predicts the backlog from the trace with no scheduler, treating jobs as a fluid.
  `eff` (fitted: 0.9) is the share of GPUs that packing and restarts leave usable. It predicts how much work waits, not dollars.
- Engine options for these: `value` (overrides of `VALUE`), `urgencySpread`, `urgencyTeamSd` (true costs) and `misjudge`
  (teams act on wrong costs, `wb`, while results are scored on the true ones, `w`).

Waiting costs, cloud-burst costs and the scarcity shocks are assumptions (see `VALUE` and `defaults()` in engine.js).
