// Learning bidders for the slot market. Each ship class keeps Hedge weights over a grid of markups: a ship
// asks w*(1+m) to give way and offers only w*(1-m) to move up. After each simulated season every class
// shifts weight toward the markups whose ships ended up with the lowest net cost (time + fuel + turning
// away - payments). Usage: node ports/tools/learn.js [preset] [episodes] > ports/learn.json
const Ports=require('../engine.js');
const preset=process.argv[2]||'drought',EP=+process.argv[3]||16,grid=[0,0.1,0.25,0.5,1],eta=1.5;
const types=Object.keys(Ports.CLASSES),W={};for(const k of types)W[k]=grid.map(()=>1);
const pol=()=>Object.fromEntries(types.map(k=>{const s=W[k].reduce((a,b)=>a+b,0);return[k,{grid,p:W[k].map(x=>x/s)}]}));
const hist=[];
for(let ep=0;ep<EP;ep++){
 const r=Ports.run({preset,mech:'market',seed:100+ep,markups:pol(),records:true});
 const acc={};for(const x of r.recs){if(x.mkI==null)continue;const a=acc[x.type]||(acc[x.type]=grid.map(()=>({s:0,n:0})));a[x.mkI].s+=x.net;a[x.mkI].n++}
 for(const k of Object.keys(acc)){const m=acc[k].map(a=>a.n?a.s/a.n:null),v=m.filter(x=>x!=null),lo=Math.min(...v),hi=Math.max(...v);
  W[k]=W[k].map((w,i)=>m[i]==null?w:w*Math.exp(-eta*(m[i]-lo)/Math.max(1,hi-lo)));const s=W[k].reduce((a,b)=>a+b,0);W[k]=W[k].map(x=>Math.max(1e-6,x/s))}
 const P=pol(),mean=k=>P[k].p.reduce((s,p,i)=>s+p*grid[i],0);
 hist.push({ep,cost:r.costPerShip.total,paid:r.paidBetweenShipsPerShip,div:r.diverted/r.ships,meanMarkup:Object.fromEntries(types.map(k=>[k,mean(k)]))});
 console.error(ep,Math.round(r.costPerShip.total/1e3)+'k',types.map(k=>k+':'+mean(k).toFixed(2)).join(' '))}
// evaluate the learned policy against truthful bidding on fresh seeds
const ev=m=>{let s=0;for(const seed of [1,2,3,4])s+=Ports.run({preset,mech:'market',seed,markups:m}).costPerShip.total;return s/4};
const learned=pol(),truthful=Object.fromEntries(types.map(k=>[k,{grid:[0],p:[1]}]));
const out={preset,grid,episodes:EP,hist,learned,cost:{truthful:ev(truthful),learned:ev(learned),
 queue:[1,2,3,4].reduce((s,seed)=>s+Ports.run({preset,mech:'queue',seed}).costPerShip.total,0)/4,
 fcfs:[1,2,3,4].reduce((s,seed)=>s+Ports.run({preset,mech:'fcfs',seed}).costPerShip.total,0)/4}};
console.log(JSON.stringify(out));
