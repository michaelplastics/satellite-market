"""Extract a compact job trace and summary statistics from the SenseTime Helios traces (CC BY 4.0,
Hu et al., SC '21, github.com/S-Lab-System-Group/HeliosData) for the compute slot-market sim.

Usage: python3 -I compute/tools/helios_extract.py <path to unzipped HeliosData data/> compute/data
Writes <out>/<cluster>.json: {t0, cap:[GPUs per day], quota:{vc:[...]}, jobs:[[submitMin, gpus, durMin, vc, queueMin], ...]}
and <out>/trace-stats.json (the targets the sim is checked against)."""
import sys, json, pathlib
import numpy as np, pandas as pd

base, out = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
T0, T1 = pd.Timestamp('2020-04-01'), pd.Timestamp('2020-09-28')
stats = {}
for c in ['Venus', 'Earth', 'Saturn', 'Uranus']:
    d = pd.read_csv(base / c / 'cluster_log.csv', parse_dates=['submit_time', 'start_time', 'end_time'])
    q = pd.read_csv(base / c / 'cluster_gpu_number.csv', parse_dates=['date']).set_index('date')
    g = d[(d.gpu_num > 0) & (d.submit_time >= T0) & (d.submit_time < T1)].dropna(subset=['start_time', 'end_time']).copy()
    g = g.sort_values('submit_time')
    vcs = [v for v in q.columns if v != 'total']
    vi = {v: i for i, v in enumerate(vcs)}
    g = g[g.vc.isin(vi)]
    sub = ((g.submit_time - T0) / pd.Timedelta('1min')).round().astype(int)
    dur = np.maximum(1, np.round(g.duration / 60)).astype(int)
    qm = np.round(g.queue / 60).astype(int)
    jobs = np.stack([sub, g.gpu_num.astype(int), dur, g.vc.map(vi).astype(int), qm], 1).tolist()
    days = (T1 - T0).days
    rec = {'cluster': c, 't0': str(T0.date()), 'days': days, 'vcs': vcs,
           'cap': q.total.values[:days].astype(int).tolist(),
           'quota': [q[v].values[:days].astype(int).tolist() for v in vcs], 'jobs': jobs,
           'nodeFail': int((g.state == 'NODE_FAIL').sum()), 'failed': int((g.state == 'FAILED').sum())}
    (out / f'{c.lower()}.json').write_text(json.dumps(rec, separators=(',', ':')))
    gh = g.gpu_num * g.duration / 3600
    qq = g.queue / 60
    hw = ((g.submit_time.dt.dayofweek * 24 + g.submit_time.dt.hour).value_counts().sort_index() / (days / 7)).reindex(range(168), fill_value=0)
    stats[c] = {
        'gpus': float(q.total.mean()), 'jobsPerDay': len(g) / days, 'gpuHoursPerDay': float(gh.sum() / days),
        'util': float(gh.sum() / days / 24 / q.total.mean()),
        'durMin': {k: float(np.quantile(g.duration / 60, p)) for k, p in [('p50', .5), ('p90', .9), ('p99', .99)]},
        'gpuShareGE8': float(gh[g.gpu_num >= 8].sum() / gh.sum()),
        'queueMin': {'fracWait': float((qq > 0).mean()), 'mean': float(qq.mean()), 'p90': float(qq.quantile(.9)),
                     'p95': float(qq.quantile(.95)), 'p99': float(qq.quantile(.99))},
        'queueByClass': {k: float(qq[m].mean()) for k, m in [('short<=30m', g.duration <= 1800), ('long>30m', g.duration > 1800),
                                                             ('1gpu', g.gpu_num == 1), ('>=8gpu', g.gpu_num >= 8)]},
        'nodeFailPerNodeDay': float((g.state == 'NODE_FAIL').sum() / days / (q.total.mean() / 8)),
        'hourOfWeekArrivals': hw.round(2).tolist(),
    }
    print(c, len(g), json.dumps({k: v for k, v in stats[c].items() if k != 'hourOfWeekArrivals'}))
(out / 'trace-stats.json').write_text(json.dumps(stats, indent=1))
