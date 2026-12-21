// Runs the comparisons in the write-up. Usage: node compute/tools/experiments.js [seeds] [cluster] > compute/results.json
const C=require('../engine.js');
const SEEDS=+process.argv[2]||6,cluster=process.argv[3]||'venus',trace=require(`../data/${cluster}.json`);
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length,sd=a=>{const m=mean(a);return Math.sqrt(a.reduce((s,x)=>s+(x-m)**2,0)/Math.max(1,a.length-1))};
function agg(opt){const rs=[];for(let s=1;s<=SEEDS;s++)rs.push(C.run(Object.assign({trace},opt,{seed:s})));
 const f=g=>({mean:mean(rs.map(g)),se:sd(rs.map(g))/Math.sqrt(rs.length)});
 const cls=[...new Set(rs.flatMap(r=>Object.keys(r.byCls)))];
 const row={opt,total:f(r=>r.costPerJob.total),wait:f(r=>r.costPerJob.wait),rework:f(r=>r.costPerJob.rework),cloud:f(r=>r.costPerJob.cloud),
  divertedPct:f(r=>100*r.diverted/r.jobs),delay:f(r=>r.meanDelayMin),p95:f(r=>r.delayQ.p95),p99:f(r=>r.delayQ.p99),fracWait:f(r=>r.fracWait),
  paid:f(r=>r.paidPerJob),preempt:f(r=>r.preempt),unfinished:f(r=>r.unfinished),
  byCls:Object.fromEntries(cls.map(k=>[k,{label:rs[0].byCls[k]?.label,cost:mean(rs.map(r=>r.byCls[k]?.costPerJob||0)),net:mean(rs.map(r=>r.byCls[k]?.netPerJob||0)),
   delay:mean(rs.map(r=>r.byCls[k]?.meanDelayMin||0)),div:mean(rs.map(r=>r.byCls[k]?.divertedPct||0))}]))};
 console.error(JSON.stringify(opt),row.total.mean.toFixed(1),'±',row.total.se.toFixed(1));return row}
const M=['quota','fcfs','priority','spot','queue','market'];
const out={cluster,seeds:SEEDS,when:new Date().toISOString(),e1:[],e2:[],e3:[],e4:[],e5:[],e6:[],e7:[]};
// E1 every rule in every scenario
for(const scenario of ['normal','crunch','heatwave','shortage'])for(const mech of M)out.e1.push(agg({scenario,mech}));
// E2 load sweep: how scarce must GPUs be before prices pay? (usable share of the trace's GPUs)
for(const usable of [1,0.9,0.85,0.8,0.75,0.7])for(const mech of ['quota','fcfs','priority','queue','market'])out.e2.push(agg({scenario:'normal',mech,usable}));
// E3 fairness: cap on hours a job can be paid to yield
for(const maxYieldH of [2,8,24])out.e3.push(agg({scenario:'shortage',mech:'market',maxYieldH}));
// E4 posted price for priority ($ per hour of delay imposed)
for(const postedPrice of [25,50,100,200])out.e4.push(agg({scenario:'shortage',mech:'market',postedPrice}));
// E5 assumptions: no attention saving from a published start time; cheaper cloud; dearer cloud
for(const mech of ['fcfs','queue','market'])out.e5.push(agg({scenario:'shortage',mech,attention:0}));
for(const cloudPremium of [0.5,4])for(const mech of ['quota','queue','market'])out.e5.push(agg({scenario:'shortage',mech,cloudPremium}));
// E6 inference serving mixed in (Alibaba-style)
for(const scenario of ['normal','shortage'])for(const mech of M)out.e6.push(agg({preset:'mixed',scenario,mech}));
// E7 reservations whose owner is not ready: expire (lapse to the back) vs hold GPUs idle
for(const expiry of [true,false])out.e7.push(agg({scenario:'shortage',mech:'market',notReady:0.05,expiry}));
console.log(JSON.stringify(out));
