// How much of the possible saving (fair share -> cμ rule) the market captures, by how often demand exceeds supply.
// Usage: node compute/tools/capture.js   (reads theory/load.json; each point is one 28-day window at one GPU cut, mean of 4 seeds)
const J=require('../theory/load.json'),mean=a=>a.reduce((s,x)=>s+x,0)/a.length,pts=[];
for(const usable of new Set(J.rows.map(r=>r.opt.usable)))for(let w=0;w<5;w++){
 const g=(rule,k)=>mean(J.rows.find(r=>r.opt.usable===usable&&r.rule===rule)[k].slice(w*4,w*4+4));
 pts.push({usable,w,scarce:g('qm','scarcePct'),share:g('share','cost'),qm:g('qm','cost'),free:g('free','cost'),cmu:g('cmu','cost')})}
const row=(name,P)=>{const c=k=>mean(P.map(p=>p[k])),s=c('share')-c('cmu');console.log(name.padEnd(22),`n ${P.length}  fair share $${c('share').toFixed(1)}  possible saving $${s.toFixed(1)}  market gets ${(100*(c('share')-c('qm'))/s).toFixed(0)}%  without budgets ${(100*(c('share')-c('free'))/s).toFixed(0)}%`)};
for(const [a,b] of [[0,2],[2,10],[10,40],[40,65],[65,80],[80,101]])row(`${a}-${Math.min(b,100)}% of the time`,pts.filter(p=>p.scarce>=a&&p.scarce<b));
for(let w=0;w<5;w++)for(const [n,us] of [['5-15% fewer GPUs',[.95,.9,.85]],['20-30% fewer GPUs',[.8,.75,.7]]])row(`window ${w+1}, ${n}`,pts.filter(p=>p.w===w&&us.includes(p.usable)));
