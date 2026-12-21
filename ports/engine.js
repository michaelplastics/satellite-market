// ===== Port and canal slot market (no DOM; runs in the page, a Web Worker, or Node) =====
// One bottleneck (a canal's lock transits or a terminal's berth windows) serves ships that sail in from
// thousands of miles away. Each mechanism decides who gets which service window, and when a ship learns it.
// Physics: fuel burn ~ speed^3 (so ~ speed^2 per mile), weather pushes each ship's progress around (AR(1)),
// and for the canal a Gatun Lake water balance sets how many transits per day the lake can afford.
const Ports=(()=>{
const rng=seed=>{let a=seed>>>0;return()=>{a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}};
const gauss=r=>{let u=0;while(!u)u=r();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*r())};
const CO2_PER_T=3.114; // t CO2 per t of fuel oil (IMO factor for HFO/VLSFO)

// Ship classes. w = value of an hour (charter + cargo carrying cost + schedule penalty), $ median.
// v = service speed (kn), fd = main-engine fuel at service speed (t/day), fa = fuel at anchor (t/day).
const CLASSES={
 container:{w:3500,v:20,fd:120,fa:6,label:'Container'},
 bulk:{w:700,v:13.5,fd:32,fa:3,label:'Dry bulk'},
 tanker:{w:1300,v:14,fd:42,fa:5,label:'Tanker'},
 gas:{w:2600,v:18.5,fd:95,fa:22,label:'LNG/LPG'},
 roro:{w:2000,v:19,fd:60,fa:5,label:'Car carrier'},
};

const PRESETS={
 // fit: tools/fit.js against the 2024-25 anchorage study, ACP auction prices and the 2023 drought (see fit.json)
 canal:{label:'Panama Canal (lock transits)',kind:'canal',cap:36,minCap:22,lambda:36,fit:{divertScale:2,bidShade:0.4},
  mix:{container:.32,bulk:.24,tanker:.2,gas:.17,roro:.07},distNm:[1200,7000],
  divertDays:[6,16],lake:true,elnino:false,startLevel:87.5,disrupt:0,lanes:true},
 drought:{label:'Panama Canal, El Niño dry season',kind:'canal',cap:36,minCap:22,lambda:36,fit:{divertScale:2,bidShade:0.4},
  mix:{container:.32,bulk:.24,tanker:.2,gas:.17,roro:.07},distNm:[1200,7000],
  divertDays:[6,16],lake:true,elnino:true,startLevel:84.5,disrupt:0,lanes:true},
 // Replay of the 2023-24 drought with the canal's announced daily transit limits (day 0 = 1 July 2023).
 // Sources: ADB working paper 822 (limits through Jan 2024), Ballast/ACP (22-24 at the Feb-Mar 2024 low, 35-36 by Aug 2024).
 replay2023:{label:'Panama Canal, 2023-24 drought replay',kind:'canal',cap:36,minCap:22,lambda:36,lanes:true,fit:{divertScale:2,bidShade:0.4,bookFrac:0.65,warm:5,days:420},
  mix:{container:.32,bulk:.24,tanker:.2,gas:.17,roro:.07},distNm:[1200,7000],divertDays:[6,16],lake:true,elnino:true,startLevel:82,startDoy:181,disrupt:0,
  capSchedule:[[0,34],[29,32],[125,25],[130,24],[153,22],[199,24],[244,27],[319,31],[350,32],[380,35],[428,36]]},
 port:{label:'Container port (San Pedro Bay style)',kind:'port',cap:6,minCap:3,lambda:5.75,
  mix:{container:.82,roro:.1,tanker:.08},distNm:[2500,6000],
  divertDays:[2,5],lake:false,elnino:false,disrupt:0.012},
};

const MECHS={
 fcfs:'First come, first served (race to anchorage)',
 queue:'Virtual queue (slot told at departure, no money)',
 book:'Booking + daily auction (Panama-style)',
 market:'Tradeable slots, pay whoever yields',
};

function defaults(){return{preset:'drought',mech:'market',rights:'position',seed:1,days:120,warm:15,
 fuelPrice:620,carbonPrice:0,weather:0.10,annDays:14,lockH:12,bookFrac:0.75,shockP:0.3,bidShade:0.6,
 tradeEvery:6,notReady:null,forecast:'persist',tradeMargin:0.02,noticeH:Infinity,maxYieldH:Infinity,markups:null,records:false,postedPrice:0,divertScale:1}}

// ---------- capacity path (identical for every mechanism with the same seed) ----------
// Gatun Lake: ~425 km2, so 1 ft of level is ~130 Mm3. A transit draws ~0.2 Mm3 (Neopanamax with water-saving
// basins less, Panamax more); towns and evaporation ~1.6 Mm3/day. Inflow is seasonal (dry Jan-Apr) and El Niño
// cuts it roughly in half. The canal authority maps level to daily slots (36 above 84 ft, down to 22 at 79.5 ft).
function capacityPath(P,o,nDays){
 const r=rng(o.seed*7919+11),cap=new Array(nDays),level=new Array(nDays);
 let L=P.startLevel||86,down=0;
 for(let d=0;d<nDays;d++){
  const share=P.share||1,cap0=P.cap/share,min0=P.minCap/share;
  let c=P.cap,tot=cap0;
  if(P.lake){
   tot=Math.round(min0+(cap0-min0)*Math.min(1,Math.max(0,(L-79.5)/(84-79.5))));
   if(P.capSchedule){for(const [dd,cc] of P.capSchedule)if(d>=dd)tot=cc}
   c=Math.max(1,Math.round(tot*share));
   const doy=((P.startDoy??335)+d)%365; // day 0 = 1 December unless the preset says otherwise
   const dry=doy<120||doy>=335; // Dec-Apr
   let inflow=(dry?(doy>=335?6.5:3.6):14)*(P.elnino?0.5:1)*Math.exp(0.35*gauss(r)-0.06);
   const use=tot*0.2+1.6;
   L=Math.min(87.5,L+(inflow-use)/130);
  }
  if(P.disrupt){ // labor action, crane outage, storm closure: capacity drops 30-50% for 3-12 days
   if(down>0){down--;c=Math.max(P.minCap,Math.round(c*0.6))}
   else if(r()<P.disrupt){down=3+Math.floor(r()*10);c=Math.max(P.minCap,Math.round(c*0.6))}
  }
  cap[d]=c;level[d]=L;
 }
 return{cap,level}
}

// ---------- ships (identical for every mechanism with the same seed) ----------
function makeShips(P,o,nDays){
 const r=rng(o.seed*104729+3),ships=[];let t=0,id=0;
 const types=Object.keys(P.mix),cum=[];let s=0;for(const k of types){s+=P.mix[k];cum.push(s)}
 const endH=nDays*24; // ships keep coming to the end, so the cohort we measure never gets an empty canal
 while(true){
  t+=-Math.log(1-r())*24/P.lambda;if(t>endH)break;
  const u=r()*s;let k=types[0];for(let i=0;i<types.length;i++)if(u<=cum[i]){k=types[i];break}
  const C=CLASSES[k],dist=P.distNm[0]+r()*(P.distNm[1]-P.distNm[0]);
  const w=C.w*Math.exp(0.6*gauss(r)-0.18),v=C.v*(0.95+0.1*r()),fd=C.fd*(v/C.v)**3*(0.85+0.3*r());
  const shockAt=r()<o.shockP?t+r()*dist/v:Infinity,shockMul=Math.exp(0.9*gauss(r));
  const extraDays=P.divertDays[0]+r()*(P.divertDays[1]-P.divertDays[0]);
  const divertCost=extraDays*(w*24+fd*o.fuelPrice*(1+0*0))+ (P.kind==='port'?150000:0);
  ships.push({id:id++,type:k,dep:t,dist,vmax:v,vmin:v*0.55,fd,fa:C.fa,w0:w,w,shockAt,shockMul,divertCost,
   ideal:t+dist/v,wseed:(o.seed*1000003+id*7919)>>>0});
 }
 return ships
}

function run(opt){
 const P=(opt&&opt.presetObj)||PRESETS[(opt&&opt.preset)||defaults().preset],o=Object.assign(defaults(),P.fit||{},opt||{});
 const nDays=o.warm+o.days+60,H=nDays*24;
 const {cap,level}=capacityPath(P,o,nDays),ships=makeShips(P,o,nDays);
 const mech=o.mech,notReadyP=o.notReady!=null?o.notReady:(P.kind==='port'?0.25:0.05);
 const rr=rng(o.seed*31337+5);
 // ----- windows: day d has cap[d] evenly spaced start times. Announced capacity is known annDays ahead;
 // beyond that, planners assume the last announced level persists.
 const windows=[];let annThrough=-1,assumed=cap[0];
 const dayWins=[];// day -> array of window objects (live ones)
 function makeDay(d,c){const arr=[];for(let k=0;k<c;k++){const wdw={t:d*24+(k+0.5)*24/c,day:d,holder:null,booked:Math.floor((k+1)*o.bookFrac)>Math.floor(k*o.bookFrac),late:0,dead:false};
   arr.push(wdw);windows.push(wdw)}dayWins[d]=arr;sortCache=null}
 // We materialize windows lazily as far ahead as anyone needs; days not yet announced use the assumed level.
 let builtThrough=-1;
 function buildTo(d){d=Math.min(d,nDays-1);while(builtThrough<d){builtThrough++;makeDay(builtThrough,builtThrough<=annThrough||o.forecast==='perfect'?cap[builtThrough]:assumed)}}
 let sortCache=null;
 const sorted=()=>sortCache||(sortCache=windows.filter(x=>!x.dead).sort((a,b)=>a.t-b.t));
 const firstAt=(ws,t0)=>{let lo=0,hi=ws.length;while(lo<hi){const m=(lo+hi)>>1;if(ws[m].t<t0)lo=m+1;else hi=m}return lo};

 const S={prices:[],served:0,diverted:0,bumped:0,missed:0,wasted:0,revenue:0,paid:0,swaps:0,fuel:0,anchorH:0};
 const live=[];let nextShip=0;const anchor=[];// ships at anchor, arrival order
 const enroute=new Set();
 // per-ship weather state
 function wx(sh){if(!sh.wr){sh.wr=rng(sh.wseed);sh.eps=0}
  sh.eps=0.95*sh.eps+Math.sqrt(1-0.95*0.95)*o.weather*gauss(sh.wr);return sh.eps}
 const etaSd=remH=>o.weather*Math.sqrt(2*20*Math.max(remH,0));
 const feasibleAt=(sh,t)=>t+sh.rem/sh.vmax; // earliest expected arrival if it sails flat out from t
 const buffer=sh=>3+etaSd(sh.rem/sh.vmax);

 // ----- assignment helpers
 function freeWindowsFrom(t0){return sorted().filter(x=>x.t>=t0&&!x.holder)}
 function assignEarliest(sh,t0,filter){ // earliest free window at/after t0 (optionally booked-only)
  buildTo(Math.floor(t0/24)+120);
  let best=null;for(const x of windows)if(!x.dead&&!x.holder&&x.t>=t0&&(!filter||filter(x))&&(!best||x.t<best.t))best=x;
  if(best){best.holder=sh;sh.win=best}return best}
 function release(sh){if(sh.win){sh.win.holder=null;sh.win=null}}

 function divert(sh,t){release(sh);sh.state='div';sh.end=t;enroute.delete(sh);S.diverted+=sh.counted?1:0;
  let i=anchor.indexOf(sh);if(i>=0)anchor.splice(i,1);i=pool.indexOf(sh);if(i>=0)pool.splice(i,1)}

 // ----- capacity announcements (daily). Cuts remove windows; rights decide who absorbs the cut.
 function announce(day,t){
  const d=day+o.annDays;if(d>=nDays)return;
  annThrough=d;assumed=cap[d];
  if(d<=builtThrough){// adjust an already-built day to its true capacity
   const arr=dayWins[d].filter(x=>!x.dead),want=cap[d];
   if(arr.length!==want){
    const hold=arr.filter(x=>x.holder).map(x=>x.holder);
    sortCache=null;for(const x of arr){x.dead=true;if(x.holder){x.holder.lastT=x.t;x.holder.win=null;x.holder=null}}
    makeDay(d,want);
    const fresh=dayWins[d];
    if(mech==='book'){const nb=Math.min(want,Math.max(fresh.filter(x=>x.booked).length,hold.length));fresh.forEach((x,i)=>{x.booked=i<nb})}
    if(o.rights==='date'||mech==='book'){
     // date rights: holders keep their window if it still exists (same rank in the day), the rest are bumped
     hold.sort((a,b)=>a.id-b.id);
     const keepN=mech==='book'?fresh.filter(x=>x.booked).length:fresh.length;
     const avail=mech==='book'?fresh.filter(x=>x.booked):fresh;
     hold.forEach((sh,i)=>{if(i<keepN){avail[i].holder=sh;sh.win=avail[i]}else bump(sh,t)});
    }else{hold.forEach(sh=>{sh.pendingRemap=true})}
   }
  }
  for(let dd=builtThrough+1;dd<=Math.min(nDays-1,d+120);dd++){}// nothing: unbuilt days use the assumed level
  // unannounced but built days beyond d keep their old assumption until they are announced
 }
 function bump(sh,t){S.bumped+=sh.counted?1:0;
  if(mech==='book'){sh.booking=false;sh.win=null;sh.race=true;return}
  assignEarliest(sh,Math.max(t+o.lockH,feasibleAt(sh,t)+buffer(sh)))}
 // position rights: everyone keeps their place in line and the whole line shifts onto the new windows
 function remap(t){
  const t0=t+o.lockH;buildTo(Math.floor(t0/24)+120);
  const holders=[];for(const x of windows)if(!x.dead&&x.holder&&x.t>=t0){holders.push(x.holder)}
  for(const sh of enroute)if(sh.pendingRemap&&!sh.win)holders.push(sh);
  if(!holders.some(s=>s.pendingRemap))return;
  holders.sort((a,b)=>(a.win?a.win.t:a.lastT||0)-(b.win?b.win.t:b.lastT||0));
  for(const sh of holders){if(sh.win){sh.lastT=sh.win.t;sh.win.holder=null;sh.win=null}sh.pendingRemap=false}
  const ws=freeWindowsFrom(t0);let p=0;
  for(const sh of holders){const need=Math.max(t0,feasibleAt(sh,t)+buffer(sh));
   while(p<ws.length&&ws[p].t<need)p++;
   if(p<ws.length){ws[p].holder=sh;sh.win=ws[p];p++}else assignEarliest(sh,need)}
 }
 // fill free windows from ships further back that can still reach them. queue: by place in line; market:
 // the ship that values the move most (it pays nothing for a free window).
 function compact(t){
  const t0=t+o.lockH,ws=sorted().filter(x=>x.t>=t0&&x.t<t+30*24);
  for(let i=0;i<ws.length;i++){const x=ws[i];if(x.holder)continue;
   let best=null,bv=0;
   for(let j=i+1;j<ws.length&&j<i+400;j++){const y=ws[j];const sh=y.holder;if(!sh||sh.state!=='sail')continue;
    if(feasibleAt(sh,t)+buffer(sh)>x.t)continue;
    const v=mech==='market'?sh.w*(y.t-x.t):1e12-y.t;if(v>bv){bv=v;best=y}
    if(mech!=='market')break}
   if(best){const sh=best.holder;best.holder=null;x.holder=sh;sh.win=x}}
 }
 // the market: adjacent swaps (tail-to-head sequential bidding). The ship behind pays the ship ahead
 // half-way between their two costs of the delay, so both gain; repeated passes sort by value per hour.
 function trade(t){
  const t0=t+o.lockH,ws=sorted().filter(x=>x.t>=t0&&x.holder);
  for(let pass=0;pass<60;pass++){let n=0;
   for(let i=0;i+1<ws.length;i++){const a=ws[i],b=ws[i+1],A=a.holder,B=b.holder;
    if(o.postedPrice){if(!(B.w>o.postedPrice&&A.w<o.postedPrice))continue}
    else if(B.w*(1-(B.mk||0))<=A.w*(1+(A.mk||0))*(1+o.tradeMargin))continue;
    if((A.yielded||0)+(b.t-a.t)>o.maxYieldH)continue;
    if(B.state!=='sail'&&B.state!=='anchor')continue;
    if(B.state==='sail'&&feasibleAt(B,t)+buffer(B)>a.t)continue;
    const dt=b.t-a.t,price=(o.postedPrice||(A.w*(1+(A.mk||0))+B.w*(1-(B.mk||0)))/2)*dt;A.yielded=(A.yielded||0)+dt;
    a.holder=B;b.holder=A;A.win=b;B.win=a;A.cash+=price;B.cash-=price;S.paid+=A.counted?price:0;S.swaps+=A.counted?1:0;n++}
   if(!n)break}
 }

 // a ship walks up the line, paying each ship ahead that values time less to swap with it (dry: just price it)
 function buyUp(sh,t,dry){
  if(!sh.win)return{t:Infinity,pay:0};
  const t0=t+o.lockH,ws=sorted(),lo=firstAt(ws,t0);
  const here=sh.state==='anchor'?t:feasibleAt(sh,t)+buffer(sh);
  let i=ws.indexOf(sh.win,lo),cur=sh.win,pay=0;
  if(i<0)return{t:sh.win.t,pay:0};
  while(i>lo){const a=ws[i-1],A=a.holder;if(a.t<here)break;
   if(A){if(A.state!=='sail'&&A.state!=='anchor')break;if(o.postedPrice?!(sh.w>o.postedPrice&&A.w<o.postedPrice):sh.w*(1-(sh.mk||0))<=A.w*(1+(A.mk||0))*(1+o.tradeMargin))break;
    if((A.yielded||0)+(cur.t-a.t)>o.maxYieldH)break;
    const price=(o.postedPrice||(A.w*(1+(A.mk||0))+sh.w*(1-(sh.mk||0)))/2)*(cur.t-a.t);pay+=price;
    if(!dry){A.yielded=(A.yielded||0)+(cur.t-a.t);a.holder=sh;cur.holder=A;A.win=cur;sh.win=a;A.cash+=price;sh.cash-=price;S.paid+=A.counted?price:0;S.swaps+=A.counted?1:0}}
   else if(!dry){cur.holder=null;a.holder=sh;sh.win=a}
   cur=dry?a:sh.win;i--}
  return{t:cur.t,pay}}
 // a ship that leaves (late, or giving up) sells its window to whoever values it most, at the second-highest value
 function sellWindow(x,t,dry,seller){
  let best=null,b1=0,b2=0;const cands=[];
  const ws=sorted();for(let j=firstAt(ws,x.t+1e-6);j<ws.length&&cands.length<600;j++){const y=ws[j];if(y.holder&&y.holder!==seller)cands.push(y.holder)}
  for(const a of anchor)if(!a.win&&a!==seller)cands.push(a);
  for(const h of cands){if(h.state==='sail'&&feasibleAt(h,t)+buffer(h)>x.t)continue;if(h.state!=='sail'&&h.state!=='anchor')continue;
   const v=h.w*((h.win?h.win.t:x.t+48)-x.t);if(v>b1){b2=b1;b1=v;best=h}else if(v>b2)b2=v}
  if(best&&!dry){if(best.win)best.win.holder=null;x.holder=best;best.win=x;best.cash-=b2;if(seller){seller.cash+=b2;S.paid+=seller.counted?b2:0}}
  return{buyer:best,price:best?b2:0}}
 // ----- booking + auction (Panama-style). Booked windows: first come at booking. The rest: sealed-bid,
 // first-price auction each day among ships waiting at anchor; proceeds go to the canal.
 const pool=[];// unbooked ships at anchor
 function estPoolWait(){const rate=Math.max(1,(assumed*(1-o.bookFrac)))/24;return pool.length/rate}

 // ----- every day each ship still waiting compares the delay it now expects with going another way
 function reconsider(t){
  const rate=Math.max(1,assumed)/24,poolRate=Math.max(1,assumed*(1-o.bookFrac))/24;
  const poolRank=new Map();if(mech==='book')[...pool].sort((a,b)=>b.w-a.w).forEach((a,i)=>poolRank.set(a,i));
  const anchorPos=new Map();anchor.forEach((a,i)=>anchorPos.set(a,i));
  for(const sh of [...enroute]){if(sh.state!=='sail'&&sh.state!=='anchor')continue;
   const here=sh.state==='anchor'?t:feasibleAt(sh,t);let wait;
   // going another way costs more the further the ship has already come
   let exit=sh.divertCost*o.divertScale*(sh.state==='anchor'?1.5:1+0.5*(1-sh.rem/sh.dist)),stay;
   if(mech==='market'&&sh.win){const b=buyUp(sh,t,true);stay=sh.w*Math.max(0,b.t-here)+b.pay;
    if(stay<=exit)continue;const sale=sellWindow(sh.win,t,true,sh);if(stay<=exit-sale.price)continue;
    const x=sh.win;release(sh);sellWindow(x,t,false,sh);divert(sh,t);continue}
   if(sh.win)wait=sh.win.t-here;
   else if(mech==='fcfs')wait=(sh.state==='anchor'?anchorPos.get(sh):anchor.length)/rate;
   else if(mech==='book')wait=(sh.state==='anchor'?poolRank.get(sh)||0:pool.length)/poolRate;
   else continue;
   // sunk time is sunk: only the wait still ahead counts
   if(sh.w*wait>exit)divert(sh,t)}
 }
 // ----- main loop
 const series=[];let dayU={s:0,n:0};const step=1;const measuredFrom=o.warm*24,measuredTo=(o.warm+o.days)*24;
 for(let t=0;t<H;t+=step){
  const day=Math.floor(t/24);
  if(t%24===0){if(t>=measuredFrom&&t<measuredTo)series.push({cap:cap[day],level:level[day],anchor:anchor.length,pool:pool.length,uWait:dayU.n?dayU.s/dayU.n:null,slow:[...enroute].filter(x=>x.state==='sail'&&!x.race&&x.win).length});dayU={s:0,n:0};announce(day,t);if(mech==='queue'||mech==='market'){remap(t);compact(t)}reconsider(t)}
  if(mech==='market'&&t%o.tradeEvery===0)trade(t);
  // departures
  while(nextShip<ships.length&&ships[nextShip].dep<t+step){const sh=ships[nextShip++];
   if(o.markups&&o.markups[sh.type]){const pol=o.markups[sh.type],u=rr();let a=0,k=0;for(;k<pol.p.length-1;k++){a+=pol.p[k];if(u<a)break}sh.mk=pol.grid[k];sh.mkI=k}
   sh.state='sail';sh.rem=sh.dist;sh.cash=0;sh.fuel=0;sh.anch=0;sh.counted=sh.dep>=measuredFrom&&sh.dep<measuredTo;
   enroute.add(sh);buildTo(Math.floor(sh.ideal/24)+30);
   if(mech==='fcfs'){const estW=anchor.length/(assumed/24);sh.race=true;
    if(sh.w*estW+sh.fa*o.fuelPrice*estW/24>sh.divertCost*o.divertScale){divert(sh,t);continue}}
   else if(mech==='queue'){
    const x=assignEarliest(sh,sh.ideal+buffer(sh));
    if(!x||sh.w*(x.t-sh.ideal)>sh.divertCost*o.divertScale){divert(sh,t);continue}}
   else if(mech==='market'){ // price the climb up the line before deciding to come at all
    const x=assignEarliest(sh,sh.ideal+buffer(sh));if(!x){divert(sh,t);continue}
    const b=buyUp(sh,t,true);if(sh.w*(b.t-sh.ideal)+b.pay>sh.divertCost*o.divertScale){divert(sh,t);continue}
    buyUp(sh,t,false)}
   else if(mech==='book'){
    const x=assignEarliest(sh,sh.ideal+buffer(sh),y=>y.booked);
    const poolW=estPoolWait();
    if(x&&x.t-sh.ideal<=poolW+12){sh.booking=true}
    else{if(x)release(sh);sh.race=true;
     if(sh.w*Math.min(poolW,x?x.t-sh.ideal:poolW)>sh.divertCost*o.divertScale){divert(sh,t);continue}}}
  }
  // sailing
  for(const sh of enroute){if(sh.state!=='sail')continue;
   if(t>=sh.shockAt){sh.w*=sh.shockMul;sh.shockAt=Infinity}
   let v=sh.vmax;
   if(!sh.race&&sh.win&&sh.win.t-t<=o.noticeH){const target=sh.win.t-buffer(sh);v=Math.min(sh.vmax,Math.max(sh.vmin,sh.rem/Math.max(1,target-t)))}
   const made=v*step*(1+wx(sh));sh.rem-=made;sh.fuel+=sh.fd*(v/sh.vmax)**3*step/24*(sh.vmax/sh.vmax);
   if(sh.rem<=0){sh.state='anchor';sh.arr=t+step;anchor.push(sh);if(mech==='book'&&!sh.booking)pool.push(sh)}
   else if(!sh.race&&sh.win&&feasibleAt(sh,t)>sh.win.t+1){// will miss its window
    S.missed+=sh.counted?1:0;const x=sh.win;release(sh);
    if(mech==='book'){sh.booking=false;sh.race=true}
    else if(mech==='market'){sellWindow(x,t,false,sh);assignEarliest(sh,feasibleAt(sh,t)+buffer(sh))}
    else assignEarliest(sh,feasibleAt(sh,t)+buffer(sh))}
  }
  // service: windows starting in [t,t+1)
  const due=[];for(const d of [day,day+1])if(dayWins[d])for(const x of dayWins[d])if(!x.dead&&x.t>=t&&x.t<t+step)due.push(x);
  for(const x of due){
   // terminal or lock not ready: the window slips (port: crane gangs, berth overrun; canal: rare)
   let tx=x.t;if(rr()<notReadyP)tx+=-Math.log(1-rr())*(P.kind==='port'?10:3);
   let sh=x.holder&&x.holder.state==='anchor'?x.holder:null;
   if(!sh){
    if(x.holder){const h=x.holder;h.win=null;x.holder=null;S.missed+=h.counted?1:0;
     if(mech==='book'){h.booking=false;h.race=true}else assignEarliest(h,feasibleAt(h,t)+buffer(h))}
    if(mech==='fcfs')sh=anchor[0]||null;
    else if(mech==='book'){// auction among the unbooked pool (and anyone waiting without a slot yet)
     if(pool.length){let best=null,b2=null;for(const a of pool){if(!best||a.w>best.w){b2=best;best=a}else if(!b2||a.w>b2.w)b2=a}
      sh=best;const wait=estPoolWait();if(best.counted)S.prices.push(o.bidShade*best.w*Math.min(wait,240));S.revenue+=best.counted?o.bidShade*best.w*Math.min(wait,240):0;best.cash-=o.bidShade*best.w*Math.min(wait,240)}}
    else{// standby: the anchored ship with the latest window (queue: earliest arrival) moves up
     let best=null;for(const a of anchor){const val=mech==='market'?a.w*((a.win?a.win.t:t+48)-t):-(a.arr);if(!best||val>best.v)best={a,v:val}}
     if(best){sh=best.a;if(sh.win){sh.win.holder=null;}}}
   }
   if(!sh){S.wasted+=(t>=measuredFrom&&t<measuredTo)?1:0;continue}
   // serve
   if(sh.win&&sh.win!==x){sh.win.holder=null}
   x.holder=sh;sh.win=x;sh.start=tx;sh.state='done';sh.end=tx;
   const ai=anchor.indexOf(sh);if(ai>=0)anchor.splice(ai,1);const pi=pool.indexOf(sh);if(pi>=0)pool.splice(pi,1);
   enroute.delete(sh);sh.anch=tx-sh.arr;if(mech==='book'&&!sh.booking||mech==='fcfs'){dayU.s+=sh.anch;dayU.n++}sh.fuel+=sh.fa*sh.anch/24;S.served+=sh.counted?1:0;
  }
 }
 // ----- results
 const out={opt:o,preset:P.label,mech:MECHS[mech],cap:cap.slice(o.warm,o.warm+o.days),level:P.lake?level.slice(o.warm,o.warm+o.days):null};
 const byType={};const anchs=[],recs=[];let unfinished=0,n=0,nDiv=0,timeC=0,fuelC=0,co2=0,divC=0,anchH=0,delay=0;const delays=[],costs=[];
 for(const sh of ships){if(!sh.counted||!sh.state)continue;
  const T=byType[sh.type]||(byType[sh.type]={n:0,div:0,delay:0,cost:0,net:0,anch:0,cash:0});
  if(sh.state==='div'){nDiv++;T.div++;divC+=sh.divertCost;const c=sh.divertCost+sh.fuel*o.fuelPrice;if(o.records)recs.push({type:sh.type,mkI:sh.mkI,net:c-sh.cash});T.cost+=c;T.net+=c-sh.cash;T.cash+=sh.cash;fuelC+=sh.fuel*o.fuelPrice;co2+=sh.fuel*CO2_PER_T;costs.push(c);continue}
  if(sh.state!=='done'){ // still waiting when the run ends: charge the wait so far plus going another way
   n++;T.n++;unfinished++;const d=H-sh.ideal,c=sh.w*Math.max(0,d)+sh.divertCost+sh.fuel*(o.fuelPrice+o.carbonPrice*CO2_PER_T);
   timeC+=sh.w*Math.max(0,d);divC+=sh.divertCost;fuelC+=sh.fuel*o.fuelPrice;co2+=sh.fuel*CO2_PER_T;delay+=d;delays.push(d);T.delay+=d;T.cost+=c;T.net+=c-sh.cash;T.cash+=sh.cash;costs.push(c-sh.cash);continue}
  n++;T.n++;const d=sh.start-sh.ideal;const fuel=sh.fuel*(o.fuelPrice+o.carbonPrice*CO2_PER_T);
  const c=sh.w*Math.max(0,d)+fuel;timeC+=sh.w*Math.max(0,d);fuelC+=sh.fuel*o.fuelPrice;co2+=sh.fuel*CO2_PER_T;
  anchs.push(sh.anch);if(o.records)recs.push({type:sh.type,mkI:sh.mkI,net:c-sh.cash});anchH+=sh.anch;delay+=d;delays.push(d);T.delay+=d;T.anch+=sh.anch;T.cost+=c;T.net+=c-sh.cash;T.cash+=sh.cash;costs.push(c-sh.cash)}
 delays.sort((a,b)=>a-b);const q=p=>delays.length?delays[Math.min(delays.length-1,Math.floor(p*delays.length))]:0;
 const N=n+nDiv;
 anchs.sort((a,b)=>a-b);const qa=p=>anchs.length?anchs[Math.min(anchs.length-1,Math.floor(p*anchs.length))]:0;
 const pr=S.prices.sort((a,b)=>a-b),qp=p=>pr.length?pr[Math.min(pr.length-1,Math.floor(p*pr.length))]:0;
 Object.assign(out,{_delays:delays,_anchs:anchs,recs,anchorQ:{p50:qa(.5),p90:qa(.9),p95:qa(.95)},auction:{n:pr.length,p50:qp(.5),p95:qp(.95),max:pr.length?pr.at(-1):0},series,unfinished,ships:N,served:n,diverted:nDiv,missed:S.missed,bumped:S.bumped,swaps:S.swaps,wasted:S.wasted,
  meanDelayH:delay/n,p50DelayH:q(.5),p95DelayH:q(.95),anchorH:anchH/n,
  fuelT:(fuelC/o.fuelPrice)/N,co2T:co2/N,
  costPerShip:{time:timeC/N,fuel:fuelC/N,carbon:co2*o.carbonPrice/N,divert:divC/N,total:(timeC+fuelC+co2*o.carbonPrice+divC)/N},
  revenuePerShip:S.revenue/N,paidBetweenShipsPerShip:S.paid/N,
  byType:Object.fromEntries(Object.entries(byType).map(([k,T])=>[k,{label:CLASSES[k].label,n:T.n,diverted:T.div,
   meanDelayH:T.n?T.delay/T.n:0,anchorH:T.n?T.anch/T.n:0,netCostPerShip:(T.n+T.div)?T.net/(T.n+T.div):0,cashPerShip:(T.n+T.div)?T.cash/(T.n+T.div):0}]))});
 return out
}
// The canal has two sets of locks that ships cannot swap between: Neopanamax (big container ships, LNG and
// large gas carriers) and Panamax (everything that fits the 1914 locks). Each lane is its own bottleneck with
// its own share of the daily slots, so we run them separately on one lake and add the results up.
const LANES=[
 {name:'Neopanamax',share:0.28,lambdaShare:0.27,mix:{container:.55,gas:.33,bulk:.08,tanker:.04}},
 {name:'Panamax',share:0.72,lambdaShare:0.73,mix:{container:.2,bulk:.3,tanker:.26,gas:.1,roro:.14}},
];
function runLanes(opt){
 const P=(opt&&opt.presetObj)||PRESETS[(opt&&opt.preset)||defaults().preset],o=Object.assign(defaults(),P.fit||{},opt||{});
 if(!P.lanes)return run(opt);
 const outs=LANES.map((L,i)=>run(Object.assign({},opt,{seed:o.seed*10+i,presetObj:Object.assign({},P,{share:L.share,
   cap:P.cap*L.share,minCap:P.minCap*L.share,lambda:P.lambda*L.lambdaShare,mix:L.mix,lanes:false})})));
 const N=outs.reduce((s,r)=>s+r.ships,0),wm=f=>outs.reduce((s,r)=>s+f(r)*r.ships,0)/N,sum=f=>outs.reduce((s,r)=>s+f(r),0);
 const delays=outs.flatMap(r=>r._delays).sort((a,b)=>a-b),anchs=outs.flatMap(r=>r._anchs).sort((a,b)=>a-b);
 const q=(a,p)=>a.length?a[Math.min(a.length-1,Math.floor(p*a.length))]:0;
 const r0=outs[0],byType={};
 for(const r of outs)for(const [k,T] of Object.entries(r.byType)){const m=T.n+T.diverted,B=byType[k]||(byType[k]={label:T.label,n:0,diverted:0,_m:0,meanDelayH:0,anchorH:0,netCostPerShip:0,cashPerShip:0});
  B.meanDelayH=(B.meanDelayH*B.n+T.meanDelayH*T.n)/Math.max(1,B.n+T.n);B.anchorH=(B.anchorH*B.n+T.anchorH*T.n)/Math.max(1,B.n+T.n);
  B.netCostPerShip=(B.netCostPerShip*B._m+T.netCostPerShip*m)/Math.max(1,B._m+m);B.cashPerShip=(B.cashPerShip*B._m+T.cashPerShip*m)/Math.max(1,B._m+m);
  B.n+=T.n;B.diverted+=T.diverted;B._m+=m}
 const prices=[];// auction stats: combine by max/quantile of lane quantiles (lanes keep their own lists)
 return{opt:r0.opt,preset:P.label,mech:r0.mech,lanes:outs.map((r,i)=>({name:LANES[i].name,ships:r.ships,meanDelayH:r.meanDelayH,anchorH:r.anchorH,costPerShip:r.costPerShip.total,auction:r.auction})),
  cap:r0.cap.map((c,i)=>c+outs[1].cap[i]),level:r0.level,
  series:r0.series.map((d,i)=>({cap:d.cap+outs[1].series[i].cap,level:d.level,anchor:d.anchor+outs[1].series[i].anchor,slow:d.slow+outs[1].series[i].slow,pool:d.pool+outs[1].series[i].pool})),
  ships:N,served:sum(r=>r.served),diverted:sum(r=>r.diverted),missed:sum(r=>r.missed),bumped:sum(r=>r.bumped),swaps:sum(r=>r.swaps),wasted:sum(r=>r.wasted),unfinished:sum(r=>r.unfinished),
  meanDelayH:wm(r=>r.meanDelayH),p50DelayH:q(delays,.5),p95DelayH:q(delays,.95),anchorH:wm(r=>r.anchorH),anchorQ:{p50:q(anchs,.5),p90:q(anchs,.9),p95:q(anchs,.95)},
  auction:{n:sum(r=>r.auction.n),p50:wm(r=>r.auction.p50),p95:Math.max(...outs.map(r=>r.auction.p95)),max:Math.max(...outs.map(r=>r.auction.max))},
  fuelT:wm(r=>r.fuelT),co2T:wm(r=>r.co2T),
  costPerShip:Object.fromEntries(Object.keys(r0.costPerShip).map(k=>[k,wm(r=>r.costPerShip[k])])),
  revenuePerShip:wm(r=>r.revenuePerShip),paidBetweenShipsPerShip:wm(r=>r.paidBetweenShipsPerShip),byType,recs:outs.flatMap(r=>r.recs),_delays:delays,_anchs:anchs}
}
return{run:runLanes,runOne:run,PRESETS,MECHS,CLASSES,LANES,defaults,capacityPath}
})();
if(typeof module!=='undefined')module.exports=Ports;
