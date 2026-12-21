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

Waiting costs, cloud-burst costs and the scarcity shocks are assumptions (see `VALUE` and `defaults()` in engine.js).
