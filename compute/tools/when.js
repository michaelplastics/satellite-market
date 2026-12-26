// When does the market beat pooled fair share, how close does it get to the cμ rule, and what if the waiting costs are wrong?
// Usage: node compute/tools/when.js <load|budget|spread|values|misjudge> > compute/theory/<part>.json   (2-15 min each on 4 cores)
// Runs are drawn from 5 separate 28-day windows of the trace x 4 random seeds, so that errors can be clustered by window:
// randomly placed windows overlap heavily (the trace has only 180 days) and make results look surer than they are.
const pool=require('./pool.js'),part=process.argv[2];
const STARTS=[5,38,71,104,137],SEEDS=[1,2,3,4],RUNS=STARTS.flatMap(start=>SEEDS.map(seed=>({start,seed})));
const FREE={startH:1e6,paceEta:0,leverage:1e9};// the same market with credits so plentiful that no budget ever binds
const RULES={share:{mech:'share'},qm:{mech:'qm'},free:{mech:'qm',qm:FREE},cmu:{mech:'global'}};
const r4=x=>+x.toPrecision(6);
async function grid(cfgs,rules){
 const list=cfgs.flatMap(c=>rules.flatMap(k=>RUNS.map(r=>({scenario:'normal',...c.opt,...RULES[k],...r}))));
 let n=0;const rs=await pool(list,()=>{if(++n%100===0)console.error(n+'/'+list.length)});let i=0;
 return cfgs.flatMap(c=>rules.map(rule=>{const R=RUNS.map(()=>rs[i++]),f=g=>R.map(g).map(r4);
  const row={label:c.label,opt:c.opt,rule,cost:f(r=>r.costPerJob.total),wait:f(r=>r.costPerJob.wait),cloud:f(r=>r.costPerJob.cloud),rework:f(r=>r.costPerJob.rework),
   curved05:f(r=>r.costPerJob.curved[0.5]),curved15:f(r=>r.costPerJob.curved[1.5]),jobs:f(r=>r.jobs),scarcePct:f(r=>r.market.scarcePct),occupancy:f(r=>r.market.occupancy),
   backlogGpuH:f(r=>r.market.backlogGpuH),waitRate:f(r=>r.market.waitRate)};
  console.error(c.label,JSON.stringify(c.opt),rule,(row.cost.reduce((a,b)=>a+b)/R.length).toFixed(2));return row}))}
const three=['share','qm','cmu'],at=(us,list)=>us.flatMap(usable=>list.map(([label,x])=>({label,opt:{usable,...x}})));
const parts={
 load:()=>grid(at([1,0.95,0.9,0.85,0.8,0.75,0.7],[['base',{}]]),['share','qm','free','cmu']),
 // is it the budgets? let teams save for less or more time than the base 24 hours
 budget:()=>grid(at([0.9,0.7],[6,240].map(h=>['savings target '+h+' h',{qm:{startH:h}}])),['qm']),
 // urgency spread: 0 = every GPU-hour of work equally urgent, 1 = base, total waiting cost held fixed
 spread:()=>grid(at([0.9,0.8,0.7],[0,0.25,0.5,1.5].map(s=>['spread '+s,{urgencySpread:s}])),three),
 // the assumed costs are wrong, but teams know their own true costs
 values:()=>grid(at([0.85,0.75],[
  ['interactive waiting costs 10x less',{value:{interactive:{perJob:10}}}],
  ['interactive waiting costs 10x more',{value:{interactive:{perJob:1000}}}],
  ['no variation within a class, no deadlines',{value:{interactive:{sd:0},training:{sd:0,deadlineP:0}}}],
  ['twice the variation within a class',{value:{interactive:{sd:1.2},training:{sd:2}}}],
  ['some teams far more urgent than others',{urgencyTeamSd:1.5}]]),three),
 // the costs are right, but teams misjudge or misstate them
 misjudge:()=>grid(at([0.75],[['right',{}],
  ['each job off by about 3x',{misjudge:{job:1.1}}],['each job off by about 10x',{misjudge:{job:2.3}}],
  ['each team off by about 3x',{misjudge:{team:1.1}}],['each team off by about 10x',{misjudge:{team:2.3}}],
  ['interactive understated 10x',{misjudge:{cls:{interactive:0.1}}}],['training overstated 10x',{misjudge:{cls:{training:10}}}]]),three)};
if(!parts[part]){console.error('part must be one of',Object.keys(parts).join(', '));process.exit(1)}
parts[part]().then(rows=>console.log(JSON.stringify({part,runs:RUNS,rows})));
