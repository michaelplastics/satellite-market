// Learning bidders (AI agents buying compute). Each job class keeps Hedge weights over a grid of markups:
// an agent asks w*(1+m) to give up its place and offers only w*(1-m) to move up. After each simulated
// month the class shifts weight toward markups whose jobs ended with the lowest net cost (waiting + rework
// + cloud - payments received). Then the learned policy is scored on fresh seeds, with and without a posted price.
// Usage: node compute/tools/learn.js [scenario] [episodes] > compute/learn.json
const C=require('../engine.js'),trace=require('../data/venus.json');
const scenario=process.argv[2]||'shortage',EP=+process.argv[3]||16,grid=[0,0.1,0.25,0.5,1,2],eta=1.5;
const classes=['interactive','training'],W={};for(const k of classes)W[k]=grid.map(()=>1);
const pol=()=>Object.fromEntries(classes.map(k=>{const s=W[k].reduce((a,b)=>a+b,0);return[k,{grid,p:W[k].map(x=>x/s)}]}));
const hist=[];
for(let ep=0;ep<EP;ep++){
 const r=C.run({trace,scenario,mech:'market',seed:100+ep,markups:pol(),records:true});
 const acc={};for(const x of r.recs){const a=acc[x.cls]||(acc[x.cls]=grid.map(()=>({s:0,n:0})));a[x.mkI].s+=x.net;a[x.mkI].n++}
 for(const k of Object.keys(acc)){const m=acc[k].map(a=>a.n?a.s/a.n:null),v=m.filter(x=>x!=null),lo=Math.min(...v),hi=Math.max(...v);
  W[k]=W[k].map((w,i)=>m[i]==null?w:w*Math.exp(-eta*(m[i]-lo)/Math.max(1,hi-lo)));const s=W[k].reduce((a,b)=>a+b,0);W[k]=W[k].map(x=>Math.max(1e-6,x/s))}
 const P=pol(),mean=k=>P[k].p.reduce((s,p,i)=>s+p*grid[i],0);
 hist.push({ep,cost:r.costPerJob.total,paid:r.paidPerJob,meanMarkup:Object.fromEntries(classes.map(k=>[k,mean(k)]))});
 console.error(ep,r.costPerJob.total.toFixed(1),classes.map(k=>k+':'+mean(k).toFixed(2)).join(' '))}
const SE=[1,2,3,4,5,6],ev=o=>SE.reduce((s,seed)=>s+C.run(Object.assign({trace,scenario,seed},o)).costPerJob.total,0)/SE.length;
const learned=pol();
const out={scenario,grid,episodes:EP,hist,learned,cost:{truthful:ev({mech:'market'}),learned:ev({mech:'market',markups:learned}),
 postedLearned:Object.fromEntries([25,50,100,200,'ladder'].map(p=>[p,ev({mech:'market',markups:learned,postedPrice:p})])),postedTruthful:Object.fromEntries([100,'ladder'].map(p=>[p,ev({mech:'market',postedPrice:p})])),
 priority:ev({mech:'priority'}),queue:ev({mech:'queue'}),fcfs:ev({mech:'fcfs'}),quota:ev({mech:'quota'})}};
console.log(JSON.stringify(out));
