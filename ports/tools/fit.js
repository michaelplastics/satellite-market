// Fits demand, diversion behaviour and auction bidding to published Panama figures.
// Status quo = booking + auction ('book'). Targets:
//  normal year (Jul 2024-Jun 2025 AIS anchorage study, MDPI JMSE 13:1888): mean 15.0 h, median 4.9 h, p90 38.5 h, p95 60.9 h
//  normal auction median ~$55k (ACP, Oct 2025-Feb 2026)
//  2023-24 replay: ~154 ships waiting and ~18-21 day waits for unbooked ships on 8 Aug 2023 (day 38);
//  (ACP cut booking slots in the drought, so the replay's booked share is fitted too)
//  record auction price $3.975M (Nov 2023)
// Usage: node ports/tools/fit.js > ports/fit.json
const Ports=require('../engine.js');
const SEEDS=[1,2];
function score(p){
 const t={mean:15.0,p50:4.9,p90:38.5,p95:60.9,auc:55000,q:154,uw:19.5*24,amax:3.975e6};
 let m={mean:0,p50:0,p90:0,p95:0,auc:0,q:0,uw:0,amax:0};
 for(const seed of SEEDS){
  const n=Ports.run(Object.assign({preset:'canal',mech:'book',seed,days:120},p));
  m.mean+=n.anchorH;m.p50+=n.anchorQ.p50;m.p90+=n.anchorQ.p90;m.p95+=n.anchorQ.p95;m.auc+=n.auction.p50;
  const r=Ports.run(Object.assign({preset:'replay2023',mech:'book',seed,warm:5,days:200},p,{bookFrac:p.replayBook??0.75}));
  const win=r.series.slice(30,40);m.q+=win.reduce((s,d)=>s+d.anchor,0)/win.length;
  m.uw+=win.reduce((s,d)=>s+24*d.pool/Math.max(1,d.cap*(1-(p.replayBook??p.bookFrac??0.75))),0)/win.length;/* expected wait of an unbooked ship, h */m.amax+=r.auction.max}
 for(const k in m)m[k]/=SEEDS.length;
 const e=[(m.mean-t.mean)/t.mean,(m.p50-t.p50)/10,(m.p90-t.p90)/t.p90,(m.p95-t.p95)/t.p95,Math.log(Math.max(1,m.auc)/t.auc),
  (m.q-t.q)/t.q,(m.uw-t.uw)/t.uw,Math.log(Math.max(1,m.amax)/t.amax)];
 return{loss:e.reduce((s,x)=>s+x*x,0),m,t}}
const P=Ports.PRESETS,res=[];
for(const lambda of [36,37,38])for(const divertScale of [1,1.5,2])for(const bidShade of [0.4,0.6])for(const replayBook of [0.5,0.65,0.75]){
 P.canal.lambda=lambda;P.replay2023.lambda=lambda;
 const s=score({divertScale,bidShade,replayBook});res.push({lambda,divertScale,bidShade,replayBook,...s});
 console.error(lambda,divertScale,bidShade,replayBook,s.loss.toFixed(3),JSON.stringify(s.m,(k,v)=>typeof v=='number'?Math.round(v):v))}
res.sort((a,b)=>a.loss-b.loss);console.log(JSON.stringify({best:res[0],top:res.slice(0,5),all:res}));
