# Usage: python3 -I filter_ais.py <parquet in> <parquet out>
# Keeps cargo (70-79) and tanker (80-89) class-A positions in a box around San Pedro Bay.
import sys, numpy as np, pyarrow as pa, pyarrow.parquet as pq, pyarrow.compute as pc
src, dst = sys.argv[1], sys.argv[2]
cols = ['mmsi','base_date_time','sog','cog','heading','vessel_name','imo','vessel_type','status','length','width','draft','geometry']
f = pq.ParquetFile(src); parts = []
for g in range(f.metadata.num_row_groups):
    t = f.read_row_group(g, columns=cols)
    vt = t['vessel_type'].to_numpy(zero_copy_only=False)
    m = (vt >= 70) & (vt <= 89)
    t = t.filter(pa.array(m))
    geom = t['geometry'].combine_chunks()
    buf = np.frombuffer(geom.buffers()[2], dtype=np.uint8)
    off = np.frombuffer(geom.buffers()[1], dtype=np.int32)[:-1] + geom.offset * 0
    idx = off[:, None] + np.arange(5, 21)[None, :]
    xy = buf[idx].copy().view('<f8').reshape(-1, 2)
    lon, lat = xy[:, 0], xy[:, 1]
    k = (lat > 32.0) & (lat < 34.6) & (lon > -122.0) & (lon < -117.0)
    t = t.drop(['geometry']).append_column('lon', pa.array(lon)).append_column('lat', pa.array(lat)).filter(pa.array(k))
    parts.append(t)
pq.write_table(pa.concat_tables(parts), dst)
