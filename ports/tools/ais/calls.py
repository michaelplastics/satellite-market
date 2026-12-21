# Port calls at Los Angeles / Long Beach from filtered AIS (Jan-Jun 2024).
import glob, numpy as np, pandas as pd, pyarrow.parquet as pq, json, sys
fs=sorted(glob.glob('/tmp/ais/out/2024-*.parquet'))
df=pd.concat([pq.read_table(f,columns=['mmsi','base_date_time','sog','status','vessel_type','length','draft','lat','lon']).to_pandas() for f in fs])
df=df.sort_values(['mmsi','base_date_time']).reset_index(drop=True)
for col in ['sog','lat','lon','length','draft']: df[col]=df[col].astype('float64')
df['vessel_type']=df.vessel_type.astype('float64')
df['t']=df.base_date_time.astype('datetime64[ns]').astype('int64')/3.6e12  # hours
PORT=(33.70,33.785,-118.30,-118.14)   # inside the breakwaters
ANCH=(33.58,33.725,-118.32,-118.02)   # San Pedro Bay anchorages outside the breakwater
inb=lambda b:(df.lat>b[0])&(df.lat<b[1])&(df.lon>b[2])&(df.lon<b[3])
df['inport']=inb(PORT); df['inanch']=inb(ANCH)&~df.inport&(df.sog<1.0)
# distance (nm) to Angels Gate (33.708,-118.25)
la,lo=np.radians(df.lat),np.radians(df.lon);la0,lo0=np.radians(33.708),np.radians(-118.25)
df['dist']=3440.1*2*np.arcsin(np.sqrt(np.sin((la-la0)/2)**2+np.cos(la)*np.cos(la0)*np.sin((lo-lo0)/2)**2))
calls=[]
for m,g in df.groupby('mmsi',sort=False):
    t=g.t.values;ip=g.inport.values;ia=g.inanch.values;sog=g.sog.values;dist=g.dist.values
    if ip.sum()<10: continue
    vmax=np.nanpercentile(sog[sog<30],97) if (sog<30).sum()>50 else np.nan
    # port visits: runs of in-port points separated by > 6 h outside
    idx=np.where(ip)[0]; starts=[idx[0]]; ends=[]
    for a,b in zip(idx[:-1],idx[1:]):
        if t[b]-t[a]>6: ends.append(a); starts.append(b)
    ends.append(idx[-1])
    for s,e in zip(starts,ends):
        tin,tout=t[s],t[e]
        if tin-t[0]<24 or t[-1]-tout<1: continue   # need history before the call
        pre=(t<tin)&(t>tin-96)
        # anchorage episode right before entry: anchored points in the 14 days before, after the ship's last departure
        prevout=t[(t<tin)&ip]; t0=prevout.max() if len(prevout) else t[0]
        an=(t>t0)&(t<tin)&ia
        wait=(t[an].max()-t[an].min()) if an.sum()>=3 else 0.0
        arr_anch=t[an].min() if an.sum()>=3 else tin
        # approach: mean speed while 40-150 nm out, in the 4 days before arriving (at anchorage or port)
        ap=(t<arr_anch)&(t>arr_anch-96)&(dist>40)&(dist<150)&(sog>3)
        vapp=float(np.mean(sog[ap])) if ap.sum()>=5 else np.nan
        calls.append(dict(mmsi=int(m),type=int(g.vessel_type.iloc[0]),length=float(np.nanmedian(g.length)),tin=tin,stay=tout-tin,wait=wait,vapp=vapp,vmax=vmax))
c=pd.DataFrame(calls); c=c[(c.stay>2)&(c.stay<400)]
c['kind']=np.where(c.type>=80,'tanker','cargo'); c['big']=c.length>=250
days=(df.t.max()-df.t.min())/24
out={'days':days,'calls':len(c),'callsPerDay':len(c)/days,'byKind':{}}
for k,g in c.groupby('kind'):
    w=g.wait; r=(g.vapp/g.vmax).dropna()
    out['byKind'][k]={'n':len(g),'perDay':len(g)/days,'anchoredShare':float((w>1).mean()),'waitMean':float(w.mean()),'waitP50':float(w.median()),'waitP90':float(w.quantile(.9)),'waitP95':float(w.quantile(.95)),
      'stayP50':float(g.stay.median()),'vappKn':float(g.vapp.median()),'vmaxKn':float(g.vmax.median()),'lengthP50':float(g.length.median()),'stayMean':float(g.stay.mean()),'vappOverVmax':float(r.median()),'n_v':int(r.size)}
cc=c.dropna(subset=['vapp','vmax']); cc=cc[cc.vmax>8]
cc['ratio']=cc.vapp/cc.vmax
out['speedVsWait']={'corr':float(np.corrcoef(cc.ratio,cc.wait)[0,1]),
  'ratioWhenWait<2h':float(cc[cc.wait<2].ratio.median()),'ratioWhenWait>24h':float(cc[cc.wait>24].ratio.median()),
  'n<2':int((cc.wait<2).sum()),'n>24':int((cc.wait>24).sum())}
# fuel lost to racing then waiting, inside the last 150 nm: cubic law, could have arrived just in time
def jit(row):
    d=110.0; v=row.vapp; tt=d/v; W=min(row.wait,96); v2=max(d/(tt+W),0.55*row.vmax)
    return 1-(v2/v)**2   # share of fuel saved per mile over that stretch
cc['jitSave']=cc.apply(jit,axis=1)
out['jitShareSavedOnLast110nm']=float(cc[cc.wait>1].jitSave.mean())
c.to_csv('/tmp/ais/calls.csv',index=False); print(json.dumps(out,indent=1))
