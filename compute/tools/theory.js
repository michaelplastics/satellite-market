// A back-of-envelope theory of when prices pay, with no scheduler in it: jobs become a fluid of GPU-hours.
// Work waiting = demand above capacity, piled up and drained over time (offered load minus GPUs). A backlog costs
// (GPU-hours waiting) x (waiting cost per GPU-hour of what waits), so a rule can only save money by choosing WHICH work waits:
//   cmu:   the least urgent work in the cluster waits (the cμ rule; what a frictionless market would do)
//   share: spare GPUs are split between teams by quota, and each team's own least urgent work waits
//   blind: waiting work is an average sample of all work (no ordering at all)
// predict(opt) -> {cmu, share, blind: $ per job of waiting; backlogGpuH; scarcePct, load}.
// opt takes the sim's options, plus shuffle: true to scatter the same jobs evenly over the window (load and spread without the bursts).
// Usage: node compute/tools/theory.js > compute/theory/fluid.json   (needs theory/{load,spread,values}.json)
const C=require('../engine.js'),trace=require('../data/venus.json');
const DT=10,K=40,EFF=0.9;// EFF: fitted to the simulated backlog (theory/load.json); leaving out any one window gives 0.9 or 0.92
function predict(opt){
 const {jobs,from,to,end,capAt,quotaAt,teams:TN}=C.run({trace,scenario:'normal',mech:'global',...opt,jobsOnly:true});
 const N=Math.ceil(end/DT),dens=j=>j.w/(j.g*j.dur/60);
 let sub=j=>j.sub;
 if(opt.shuffle){let a=opt.seed*977+5;const u=()=>{a=(Math.imul(a,1664525)+1013904223)>>>0;return a/4294967296};const m=new Map(jobs.map(j=>[j,u()*end]));sub=j=>m.get(j)}
 // urgency bins holding equal amounts of work, most urgent first
 const byD=[...jobs].sort((a,b)=>dens(b)-dens(a)),work=jobs.reduce((s,j)=>s+j.g*j.dur/60,0),bin=new Map(),bw=new Float64Array(K),bc=new Float64Array(K);
 // half the bins split the work evenly, half split the waiting cost evenly, so the very urgent sliver is resolved too
 const cost=jobs.reduce((s,j)=>s+j.w,0);let cw=0,cc=0;for(const j of byD){const k=Math.min(K-1,Math.floor((cw/work+cc/cost)*K/2));cw+=j.g*j.dur/60;cc+=j.w;bin.set(j,k);bw[k]+=j.g*j.dur/60;bc[k]+=j.w}
 const d=Array.from(bw,(x,k)=>x?bc[k]/x:0),avg=cost/work;
 const arr=new Float64Array(N*TN*K);let n=0,offered=0,capSum=0;
 for(const j of jobs){const s=sub(j),k=bin.get(j);if(s>=from&&s<to)n++;
  for(let t=Math.floor(s/DT);t<N&&t*DT<s+j.dur;t++)arr[(t*TN+j.vc)*K+k]+=j.g*Math.max(0,Math.min(s+j.dur,(t+1)*DT)-Math.max(s,t*DT))/60}
 const Bc=new Float64Array(K),Bs=new Float64Array(TN*K),tot=new Float64Array(TN),q=new Float64Array(TN);let cmu=0,share=0,back=0,backS=0,scarce=0,steps=0;
 for(let t=0;t<N;t++){const cap=capAt(t*DT)*DT/60*(1-0.0069)*(opt.eff||1);// 0.7% of nodes are down for repair; eff: the share of the rest that real packing and restarts leave usable
  let D=0;for(let v=0;v<TN;v++){let s=0;for(let k=0;k<K;k++){const a=arr[(t*TN+v)*K+k];Bc[k]+=a;s+=(Bs[v*K+k]+=a)}tot[v]=s;D+=s;q[v]=Math.max(8,quotaAt(v,t*DT))}
  const on=t*DT>=from&&t*DT<to;if(on){steps++;capSum+=cap;for(let i=t*TN*K;i<(t+1)*TN*K;i++)offered+=arr[i]}
  let left=cap;for(let k=0;k<K&&left>0;k++){const x=Math.min(left,Bc[k]);Bc[k]-=x;left-=x}
  let m=Infinity;if(D>cap){let lo=0,hi=cap;for(let i=0;i<40;i++){m=(lo+hi)/2;let s=0;for(let v=0;v<TN;v++)s+=Math.min(tot[v],m*q[v]);if(s>cap)hi=m;else lo=m}}
  for(let v=0;v<TN;v++){let l=Math.min(tot[v],m*q[v]);if(D<=cap)l=tot[v];for(let k=0;k<K&&l>0;k++){const x=Math.min(l,Bs[v*K+k]);Bs[v*K+k]-=x;l-=x}}
  if(on){let b=0;for(let k=0;k<K;k++){b+=Bc[k];cmu+=d[k]*Bc[k]*DT/60;let s=0;for(let v=0;v<TN;v++)s+=Bs[v*K+k];share+=d[k]*s*DT/60;backS+=s}back+=b;if(b>1e-6)scarce++}}
 return{cmu:cmu/n,share:share/n,blind:avg*back*DT/60/n,backlogGpuH:back/steps,scarcePct:100*scarce/steps,load:offered/capSum}}
module.exports=predict;
if(require.main===module){
 const fs=require('fs'),out=[],seen=new Set();
 // one seed per window: arrivals do not depend on the seed
 for(const part of ['load','spread','values']){const f=`${__dirname}/../theory/${part}.json`;if(!fs.existsSync(f))continue;const J=JSON.parse(fs.readFileSync(f));
  for(const row of J.rows){const key=row.label+JSON.stringify(row.opt);if(seen.has(key))continue;seen.add(key);
   for(const shuffle of part==='load'?[false,true]:[false]){const R=J.runs.filter(r=>r.seed===1).map(r=>predict({...row.opt,...r,shuffle,eff:EFF}));
    const o={part,label:row.label,opt:row.opt,shuffle};for(const k in R[0])o[k]=R.map(r=>+r[k].toPrecision(6));out.push(o)}}}
 console.log(JSON.stringify(out))}
