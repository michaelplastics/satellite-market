// Fits how hard the team quotas are (quotaSoft) to the queueing delays recorded in the trace, with the
// status-quo mechanism (quota). Usage: node compute/tools/fit.js > compute/fit.json
const C=require('../engine.js'),trace=require('../data/venus.json'),st=require('../data/trace-stats.json').Venus.queueMin;
const SEEDS=[1,2,3,4];
const res=[];
for(const quotaSoft of (process.argv[2]||'1,1.1,1.25,1.5').split(',').map(Number)){
 const m={fracWait:0,mean:0,p90:0,p95:0,p99:0,div:0};
 for(const seed of SEEDS){const r=C.run({trace,mech:'quota',seed,quotaSoft});
  m.fracWait+=r.fracWait;m.mean+=r.meanDelayMin;m.p90+=r.delayQ.p90;m.p95+=r.delayQ.p95;m.p99+=r.delayQ.p99;m.div+=r.diverted/r.jobs}
 for(const k in m)m[k]/=SEEDS.length;
 const loss=((m.fracWait-st.fracWait)/st.fracWait)**2+((m.mean-st.mean)/st.mean)**2+(Math.log((m.p95+1)/(st.p95+1)))**2+(Math.log((m.p99+1)/(st.p99+1)))**2;
 res.push({quotaSoft,loss,m});console.error(quotaSoft,loss.toFixed(3),JSON.stringify(m,(k,v)=>typeof v=='number'?Math.round(v*1000)/1000:v))}
res.sort((a,b)=>a.loss-b.loss);console.log(JSON.stringify({target:st,best:res[0],all:res}));
