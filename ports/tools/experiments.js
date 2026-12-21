// Runs the comparisons in the write-up. Usage: node ports/tools/experiments.js [seeds] > ports/results.json
const Ports=require('../engine.js');
const SEEDS=+process.argv[2]||8;
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length,sd=a=>{const m=mean(a);return Math.sqrt(a.reduce((s,x)=>s+(x-m)**2,0)/Math.max(1,a.length-1))};
function agg(opt){const rs=[];for(let s=1;s<=SEEDS;s++)rs.push(Ports.run(Object.assign({},opt,{seed:s})));
 const f=g=>({mean:mean(rs.map(g)),se:sd(rs.map(g))/Math.sqrt(rs.length)});
 const types=Object.keys(rs[0].byType);
 return{opt,total:f(r=>r.costPerShip.total),time:f(r=>r.costPerShip.time),fuel:f(r=>r.costPerShip.fuel),carbon:f(r=>r.costPerShip.carbon),
  divert:f(r=>r.costPerShip.divert),divertedPct:f(r=>100*r.diverted/r.ships),delay:f(r=>r.meanDelayH),p95:f(r=>r.p95DelayH),
  anchorH:f(r=>r.anchorH),fuelT:f(r=>r.fuelT),co2T:f(r=>r.co2T),revenue:f(r=>r.revenuePerShip),paid:f(r=>r.paidBetweenShipsPerShip),
  missed:f(r=>r.missed),unfinished:f(r=>r.unfinished),bumped:f(r=>r.bumped),wasted:f(r=>r.wasted),
  byType:Object.fromEntries(types.map(k=>[k,{label:rs[0].byType[k].label,net:mean(rs.map(r=>r.byType[k].netCostPerShip)),cash:mean(rs.map(r=>r.byType[k].cashPerShip)),
   delay:mean(rs.map(r=>r.byType[k].meanDelayH)),div:mean(rs.map(r=>100*r.byType[k].diverted/Math.max(1,r.byType[k].n+r.byType[k].diverted)))}]))}}
const out={seeds:SEEDS,when:new Date().toISOString(),e1:[],e2:[],e3:[],e4:[],e5:[],e6:[],e7:[],e8:[]};
const M=['fcfs','queue','book','market'];
for(const preset of ['canal','drought','replay2023','port'])for(const mech of M)out.e1.push(agg({preset,mech}));
// E2 information: weather/ETA noise and capacity forecast quality
for(const mech of ['queue','book','market'])for(const forecast of ['persist','perfect'])out.e2.push(agg({preset:'drought',mech,forecast}));
for(const weather of [0.05,0.2])out.e2.push(agg({preset:'drought',mech:'market',weather}));
// E3 rights that follow capacity drift (position) vs fixed-date rights
for(const mech of ['queue','market'])for(const rights of ['date','position'])out.e3.push(agg({preset:'drought',mech,rights}));
// E4 carbon price
for(const carbonPrice of [100,380])for(const mech of M)out.e4.push(agg({preset:'canal',mech,carbonPrice}));
// E5 trading friction (strategic shading / haggling): a swap needs the buyer to value time this much more
for(const tradeMargin of [0.02,0.25,1,3])out.e5.push(agg({preset:'drought',mech:'market',tradeMargin}));
// E6 how early a ship learns its berth time (virtual queue at a port): 2 h is today's norm in many ports
for(const noticeH of [2,24,72,Infinity])out.e6.push(agg({preset:'port',mech:'queue',noticeH}));
// E7 a cap on how many hours one ship can be paid to give way (fairness vs efficiency)
for(const maxYieldH of [72,168,336])out.e7.push(agg({preset:'drought',mech:'market',maxYieldH}));
// E8 a posted hourly price for priority: strategy-proof, so shading cannot block trades
for(const postedPrice of [800,1200,2000])out.e8.push(agg({preset:'drought',mech:'market',postedPrice}));
console.log(JSON.stringify(out));
