// ===== GPU cluster slot market (no DOM; runs in Node, a page, or a Web Worker) =====
// The compute version of the port/canal model. A GPU cluster is the port: jobs are the ships, GPU-hours are
// the berth windows, and node failures, power caps and demand surges play the part of the canal's water level.
// Demand is a replay of a real cluster trace (SenseTime Helios "Venus", Apr-Sep 2020: every GPU job's submit
// time, GPU count, run time and team). What the trace does not record, and the sim assumes, is how much each
// job's owner loses per hour of waiting (see VALUE below) and what running elsewhere costs (cloud burst).
const Compute=(()=>{
const rng=seed=>{let a=seed>>>0;return()=>{a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}};
const gauss=r=>{let u=0;while(!u)u=r();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*r())};
const NODE=8;// GPUs per node (Helios nodes are 8-GPU servers; jobs above 8 GPUs take whole nodes)

// ---- waiting costs ($ per hour a job finishes later than it could have). ASSUMED, not in any trace.
// interactive: jobs that run <= 30 min (debugging, notebooks, short evals): a researcher is waiting on it.
// training: the value of getting results an hour sooner, in units of the job's own GPU cost per hour.
// serving: inference replicas (only in the mixed preset): lost requests and SLA penalties.
const VALUE={
 interactive:{perJob:100,sd:0.6,label:'Interactive / debug'},
 training:{perGpu:2.0,kappa:0.7,sd:1.0,deadlineP:0.1,deadlineMul:5,label:'Training'},
 serving:{perGpu:40,sd:0.5,label:'Inference serving'},
};

const MECHS={
 quota:'Team quotas, first come first served within each team (status quo in the trace)',
 fcfs:'Pooled first come, first served (no quotas, no start-time estimate)',
 priority:'Priority classes (serving > interactive > training), no money',
 spot:'On-demand + preemptible spot tier (price-chosen)',
 queue:'Pooled queue with a published start time (shared information, no money)',
 market:'Tradeable reservations: pay the job ahead to yield (with expiry)',
 // the family below shares one scheduler (preemption, opportunistic tier, each team runs its own most valuable
 // jobs first) and differs only in how many GPUs each team is entitled to from minute to minute
 static:'Fixed team quotas + opportunistic use of idle GPUs',
 share:'Pooled fair share: spare quota is re-divided every minute by team weight, no money',
 qm:'Quota Marketplace (Sivan et al., OSDI 26): teams bid credits, one clearing price a minute',
 global:'Benchmark: one queue ordered by true value (needs honest values from everyone)',
};
const FAM={static:1,share:1,qm:1,global:1};
const QM={
 cycleMin:1,          // market cycle (the paper: about a minute)
 affordMin:120,       // a bid must be sustainable for this long (the paper's minimum affordable duration)
 leverage:10,         // income leverage: bid <= leverage x income (the paper gives no number)
 startH:24,           // opening balance and the balance the bidder paces towards, in hours of income (ASSUMED)
 paceEta:0.002,       // how fast a team's credits-per-dollar moves when its balance is off target, per minute (ASSUMED)
 keep:1.5,            // a running job counts as this much more valuable than a waiting one (avoids churn; ASSUMED)
 charge:'use',        // 'use': pay for GPUs occupied (the paper); 'alloc': pay for the quota granted (a fix it mentions)
 price:'clear',       // 'clear': market-clearing price; 'posted': a random price nobody's report can move
 postedH:1,           // hours between draws of the posted price
};

const PRESETS={
 venus:{label:'Helios Venus (training cluster, ~1,000 GPUs)',trace:'venus',servingShare:0},
 mixed:{label:'Venus + inference serving (Alibaba-style mix)',trace:'venus',servingShare:0.4},
};
const SCENARIOS={
 normal:{label:'Normal times'},
 heatwave:{label:'Heat wave: 30% of nodes power-capped for 10 days',shock:{from:7,days:10,frac:0.7}},
 shortage:{label:'GPU shortage: 25% fewer GPUs for the whole run',capMul:0.75},
 crunch:{label:'Deadline crunch: busiest 4 weeks of the trace',window:'busiest'},
};

function defaults(){return{preset:'venus',scenario:'normal',mech:'quota',seed:1,start:null,days:28,warm:3,tail:10,
 cloudPremium:1.5,cloudSetup:200,cloudDelayH:1,gpuCost:1.5,// cloud burst: $/GPU-h over owned cost, fixed setup $, extra hours
 estSd:0.5,noInfoSd:0.8,attention:0.5,attnMinH:0.25,// duration estimate noise; wait guess noise without a published plan
 ckptMin:60,restartMin:5,repairH:12,nodeFailPerDay:0.0138,// checkpoint interval, restart overhead, node repair, failure rate (fitted)
 drainH:2,usable:1,quotaSoft:1,// quotaSoft (fitted): a team may run up to this multiple of its quota, or one job of any size when it runs nothing
 spotDiscount:0.6,// a job blocked this long stops jobs behind it from jumping ahead; spot price discount
 tradeEvery:10,ladderTries:20,tradeMargin:0.02,maxYieldH:Infinity,postedPrice:0,markups:null,notReady:0,expiry:true,holdMin:30,
 trace:null,records:false,
 value:null,urgencyTeamSd:0,urgencySpread:1,misjudge:null,// what-ifs on the waiting costs, see below
 qm:null,strat:null,teamOrder:'value',cloudRule:'forecast'}}// qm: overrides of QM; strat: {team:{shade,phantom}}; cloudRule 'patience': leave once waiting has cost as much as leaving, 'never': no cloud

function run(opt){
 const o=Object.assign(defaults(),opt||{}),P=PRESETS[o.preset],SC=SCENARIOS[o.scenario]||SCENARIOS.normal,mech=o.mech;
 const T=o.trace;if(!T)throw new Error('pass trace: the parsed compute/data/<cluster>.json');
 const r=rng(o.seed*7919+17),rf=rng(o.seed*104729+3),rw=rng(o.seed*31337+5);
 // ---- window of the trace to replay
 const total=o.warm+o.days+o.tail;
 let d0=o.start;
 if(d0==null){
  if(SC.window==='busiest'){// the 28+ days with the most GPU-hours submitted per GPU of capacity
   const dem=new Array(T.days).fill(0);for(const j of T.jobs){const d=Math.floor(j[0]/1440);if(d<T.days)dem[d]+=j[1]*j[2]/60}
   let best=0,bv=-1;for(let s=0;s+total<=T.days;s++){let v=0;for(let d=s+o.warm;d<s+o.warm+o.days;d++)v+=dem[d]/T.cap[d];if(v>bv){bv=v;best=s}}d0=best}
  else d0=5+Math.floor(rng(o.seed*131+7)()*(T.days-total-5))}
 const M0=d0*1440,MEND=(d0+total)*1440,mFrom=(d0+o.warm)*1440,mTo=(d0+o.warm+o.days)*1440;
 const capMul=(SC.capMul||1)*o.usable;
 // ---- jobs
 const VAL={};for(const k in VALUE)VAL[k]=Object.assign({},VALUE[k],(o.value||{})[k]);// value: overrides of VALUE by class
 const jobs=[];let id=0;
 for(const j of T.jobs){if(j[0]<M0)continue;if(j[0]>=MEND)break;jobs.push(mkJob(j[0]-M0,j[1],j[2],j[3]))}
 function mkJob(sub,g,dur,vc,serving){
  const jb={id:id++,sub,g,dur,vc,est:dur*Math.exp(o.estSd*gauss(rw)-o.estSd*o.estSd/2),done:-1,start:-1,work:0,state:'new',cash:0,yielded:0,lostGpuMin:0,
   counted:sub+M0>=mFrom&&sub+M0<mTo};
  if(serving){jb.cls='serving';jb.w=VAL.serving.perGpu*g*Math.exp(VAL.serving.sd*gauss(rw))}
  else if(dur<=30&&g<=NODE){jb.cls='interactive';jb.w=VAL.interactive.perJob*Math.exp(VAL.interactive.sd*gauss(rw)-0.18)}
  else{const V=VAL.training;jb.cls='training';jb.w=V.perGpu*g*V.kappa*Math.exp(V.sd*gauss(rw)-V.sd*V.sd/2)*(rw()<V.deadlineP?V.deadlineMul:1)}
  if(o.markups&&o.markups[jb.cls]){const pol=o.markups[jb.cls],u=rw();let a=0,k=0;for(;k<pol.p.length-1;k++){a+=pol.p[k];if(u<a)break}jb.mk=pol.grid[k];jb.mkI=k}
  const gh=g*dur/60;
  jb.divCost=gh*o.cloudPremium+o.cloudSetup+jb.w*o.cloudDelayH;
  return jb}
 // inference serving (mixed preset): replicas of 1-4 GPUs living 2-12 h, arriving with a day/night cycle,
 // sized so serving is servingShare of all GPU-hours (Alibaba 2023 GPU trace: latency-sensitive pods ~80%)
 let capScale=1;
 if(P.servingShare){
  const trainGH=jobs.reduce((s,j)=>s+j.g*j.dur/60,0),needGH=trainGH*P.servingShare/(1-P.servingShare),perJob=2.5*7;
  const n=Math.round(needGH/perJob),rs=rng(o.seed*977+1);
  for(let k=0;k<n;k++){let t;do{t=rs()*(MEND-M0)}while(rs()>0.55+0.45*Math.sin(2*Math.PI*((t/60)%24-8)/24));
   jobs.push(mkJob(Math.floor(t),1+Math.floor(rs()*4),120+Math.floor(rs()*600),-1,true))}
  jobs.sort((a,b)=>a.sub-b.sub);jobs.forEach((j,i)=>j.id=i);capScale=1/(1-P.servingShare)}
 // ---- what-ifs on the waiting costs. jb.w is the true cost; jb.wb is what the owner believes (or claims) and acts on.
 // urgencyTeamSd: some teams' work is truly more urgent (one lognormal factor per team, mean kept);
 // urgencySpread: raises each job's waiting cost per GPU-hour to this power, total waiting cost kept (0 = all alike);
 // misjudge {job, team, cls}: errors in the belief: lognormal per job, lognormal per team, and a fixed factor by class
 const redo=jb=>{jb.divCost=jb.g*jb.dur/60*o.cloudPremium+o.cloudSetup+jb.w*o.cloudDelayH};
 if(o.urgencyTeamSd||o.urgencySpread!==1){let a=0,b=0;
  for(const jb of jobs)a+=jb.w;
  for(const jb of jobs){const gh=jb.g*jb.dur/60;
   if(o.urgencyTeamSd)jb.w*=Math.exp(o.urgencyTeamSd*gauss(rng(o.seed*3571+jb.vc*101+7)));
   jb.w=gh*Math.pow(jb.w/gh,o.urgencySpread);b+=jb.w}
  for(const jb of jobs){jb.w*=a/b;redo(jb)}}
 const mj=o.misjudge||{},rm=rng(o.seed*8887+13);
 for(const jb of jobs){let k=1;if(mj.job)k*=Math.exp(mj.job*gauss(rm)-mj.job*mj.job/2);
  if(mj.team)k*=Math.exp(mj.team*gauss(rng(o.seed*4337+jb.vc*89+3)));
  if(mj.cls&&mj.cls[jb.cls])k*=mj.cls[jb.cls];
  jb.wb=jb.w*k;jb.divSeen=jb.divCost+(jb.wb-jb.w)*o.cloudDelayH}
 // ---- nodes and capacity
 const capAt=m=>{const d=Math.min(T.days-1,Math.floor((m+M0)/1440));let c=T.cap[d]*capScale*capMul;
  const sh=SC.shock;if(sh&&m>=(o.warm+sh.from)*1440&&m<(o.warm+sh.from+sh.days)*1440)c*=sh.frac;return Math.floor(c/NODE)};
 const maxNodes=Math.ceil(Math.max(...T.cap)*capScale/NODE)+1;
 const nodes=[];for(let i=0;i<maxNodes;i++)nodes.push({i,free:NODE,on:false,fail:false,jobs:new Set()});
 const quotaAt=(vc,m)=>{if(vc<0)return Infinity;const d=Math.min(T.days-1,Math.floor((m+M0)/1440));return T.quota[vc][d]*capMul*(capAt(m)*NODE/(T.cap[d]*capScale*capMul||1))};
 if(o.jobsOnly)return{jobs,startDay:d0,from:mFrom-M0,to:mTo-M0,end:MEND-M0,capAt:m=>capAt(m)*NODE,quotaAt,teams:T.quota.length};// inputs only, for tools/theory.js
 const vcUse=new Map();
 // ---- event queue (binary heap on time)
 const H=[];const push=(t,k,x,tok)=>{H.push({t,k,x,tok});let i=H.length-1;while(i>0){const p=(i-1)>>1;if(H[p].t<=H[i].t)break;[H[p],H[i]]=[H[i],H[p]];i=p}};
 const pop=()=>{const top=H[0],last=H.pop();if(H.length){H[0]=last;let i=0;for(;;){const a=2*i+1,b=a+1;let m=i;if(a<H.length&&H[a].t<H[m].t)m=a;if(b<H.length&&H[b].t<H[m].t)m=b;if(m===i)break;[H[m],H[i]]=[H[i],H[m]];i=m}}return top};
 const S={preempt:0,fails:0,swaps:0,paid:0,revenue:0,lapsed:0,lostGpuH:0,idleGpuMinWhileQueued:0,spotSlow:{s:0,n:0}};
 const fam=!!FAM[mech],q=Object.assign({},QM,o.qm||{});
 const queue=[];// waiting jobs, in mechanism order where it matters
 const running=new Set();
 let now=0;
 // ---- placement
 function canPlace(jb,allowEvict){
  const need=jb.g<=NODE?1:Math.ceil(jb.g/NODE),per=jb.g<=NODE?jb.g:NODE;
  const avail=n=>n.on&&!n.fail?n.free+(allowEvict?spotOn(n):0):-1;
  if(need===1){let best=null;for(const n of nodes){const a=avail(n);if(a>=per&&(!best||n.free<best.free||(allowEvict&&n.free>=per&&best.free<per)))best=n}return best?[best]:null}
  const ok=[];for(const n of nodes)if(avail(n)>=NODE){ok.push(n);if(ok.length===need)return ok}return null}
 const spotOn=n=>{let s=0;for(const j of n.jobs)if(j.spot)s+=j.per;return s};
 function start(jb,ns){
  const per=jb.g<=NODE?jb.g:NODE;jb.per=per;jb.nodes=ns;
  for(const n of ns){if(n.free<per){// evict spot jobs on this node, lowest value first
    const sp=[...n.jobs].filter(j=>j.spot).sort((a,b)=>a.w/a.g-b.w/b.g);for(const v of sp){if(n.free>=per)break;preempt(v,'spot')}}
   n.free-=per;n.jobs.add(jb)}
  jb.state='run';if(jb.start<0)jb.start=now;jb.runFrom=now;jb.tok=(jb.tok||0)+1;running.add(jb);
  if(jb.vc>=0)vcUse.set(jb.vc,(vcUse.get(jb.vc)||0)+jb.g);
  push(now+(jb.dur-jb.work),'end',jb,jb.tok)}
 function stop(jb){for(const n of jb.nodes){n.free+=jb.per;n.jobs.delete(jb)}jb.nodes=null;running.delete(jb);
  if(jb.vc>=0)vcUse.set(jb.vc,vcUse.get(jb.vc)-jb.g)}
 function preempt(jb,why){// lose the work since the last checkpoint (interactive jobs restart from scratch)
  const ran=now-jb.runFrom;stop(jb);jb.tok++;
  const done=jb.work+ran,kept=jb.cls==='interactive'?0:Math.floor(done/o.ckptMin)*o.ckptMin;
  const lost=done-kept+o.restartMin;jb.work=Math.max(0,kept-o.restartMin);jb.lostGpuMin+=lost*jb.g;
  if(why==='spot')S.preempt++;else if(why!=='defrag')S.fails++;
  jb.state='wait';jb.requeued=true;jb.ent=false;queue.push(jb);sortQueue()}
 // ---- mechanism order
 const prioCls={serving:0,interactive:1,training:2};
 let capNow=1;const fp=jb=>jb.g*jb.est/60/capNow;// hours of whole-cluster time the job takes (its footprint)
 function sortQueue(){
  if(mech==='priority')queue.sort((a,b)=>prioCls[a.cls]-prioCls[b.cls]||a.sub-b.sub);
  else if(mech==='spot')queue.sort((a,b)=>(a.spot?1:0)-(b.spot?1:0)||a.sub-b.sub);
  else if(mech==='market'){/* order is held by the reservations themselves; new jobs join at the back */}
  else queue.sort((a,b)=>a.sub-b.sub)}
 // ---- scheduling pass
 function schedule(){
  if(fam){famStart();return}
  let blockedOld=false;const blockedVc=new Set();
  // quick bounds so a long queue costs little when nothing fits
  let maxFree=0,fullFree=0,maxSp=0,fullSp=0;
  const bounds=()=>{maxFree=0;fullFree=0;maxSp=0;fullSp=0;for(const n of nodes){if(!n.on||n.fail)continue;const f=n.free;if(f>maxFree)maxFree=f;if(f===NODE)fullFree++;
   if(mech==='spot'){const a=f+spotOn(n);if(a>maxSp)maxSp=a;if(a===NODE)fullSp++}}};
  bounds();
  for(let i=0;i<queue.length;i++){const jb=queue[i];
   if(maxFree===0&&(mech!=='spot'||maxSp===0))break;
   {const ev=mech==='spot'&&!jb.spot,mf=ev?maxSp:maxFree,ff=ev?fullSp:fullFree;
    const fits=jb.g<=NODE?jb.g<=mf:Math.ceil(jb.g/NODE)<=ff;
    if(!fits){if(mech!=='quota'&&now-jb.sub>o.drainH*60&&jb.g>=NODE&&!(mech==='spot'&&jb.spot))break;if(mech==='quota'&&now-jb.sub>o.drainH*60&&jb.g>=NODE)blockedVc.add(jb.vc);continue}}
   if(jb.notReadyUntil>now)continue;
   if(mech==='quota'){if(blockedVc.has(jb.vc))continue;const u=vcUse.get(jb.vc)||0;if(u>0&&u+jb.g>o.quotaSoft*quotaAt(jb.vc,now)+1e-9){continue}}
   else if(blockedOld)break;
   const evict=mech==='spot'&&!jb.spot;
   const ns=canPlace(jb,evict);
   if(ns){
    if((mech==='market'||mech==='queue')&&!jb.readyChecked){jb.readyChecked=true;
     if(rf()<o.notReady){// the owner isn't ready when its turn comes (data not staged, code bug)
      if(o.expiry){S.lapsed+=jb.counted?1:0;queue.splice(i,1);queue.push(jb);jb.notReadyUntil=now+30;i--;continue}
      jb.notReadyUntil=now+o.holdMin;// without expiry the reservation holds its GPUs idle until the owner shows up
      S.idleGpuMinWhileQueued+=o.holdMin*jb.g;blockedOld=true;continue}}
    queue.splice(i,1);i--;start(jb,ns);bounds()}
   else if(now-jb.sub>o.drainH*60&&jb.g>=NODE){if(mech==='quota')blockedVc.add(jb.vc);else blockedOld=true}
  }}
 // ---- a plan: when will each queued job start? (conservative list schedule on pooled GPU counts,
 // in 10-minute bins over a 21-day horizon; durations are the owners' estimates, not the truth)
 const BIN=10,NB=21*144;let lastFree=null,planAt=-1e9,planCache=null;
 function earliest(free,g,est){const len=Math.max(1,Math.ceil(est/BIN));let t=0;
  while(t<NB){if(free[t]<g){t++;continue}let ok=true,m=t;for(;m<Math.min(NB,t+len);m++)if(free[m]<g){ok=false;break}
   if(ok)return t;t=m+1}return -1}
 function plan(){
  const cap=capAt(now)*NODE,free=new Float64Array(NB).fill(cap);
  for(const j of running){const e=Math.min(NB,Math.ceil(Math.max(1,j.runFrom+j.est-j.work-now)/BIN));for(let k=0;k<e;k++)free[k]-=j.g}
  const out=new Map();let nq=0,tail=0;
  for(const jb of queue){if(mech==='spot'&&jb.spot){out.set(jb,null);continue}
   if(mech==='quota'){out.set(jb,null);continue}
   const t=++nq>300?-1:earliest(free,jb.g,jb.est);
   if(t<0){tail+=jb.g*jb.est/Math.max(1,cap);out.set(jb,NB*BIN+tail);continue}
   out.set(jb,t*BIN);const e=Math.min(NB,t+Math.ceil(jb.est/BIN));for(let k=t;k<e;k++)free[k]-=jb.g}
  lastFree=free;return out}
 const cachedPlan=()=>{if(now-planAt>30||!planCache){planCache=plan();planAt=now}return planCache};
 function slotFor(jb){cachedPlan();const t=earliest(lastFree,jb.g,jb.est);return t<0?NB*BIN:t*BIN}
 function vcWait(jb){let a=0;for(const q of queue)if(q.vc===jb.vc&&q!==jb)a+=q.g*q.est;const c=Math.max(jb.g,o.quotaSoft*quotaAt(jb.vc,now));const u=vcUse.get(jb.vc)||0;return (a+Math.max(0,u+jb.g-c)*30)/c}
 const hasInfo=mech==='queue'||mech==='market';
 // ---- cloud burst decision: compare the wait still ahead (sunk time is sunk) with running elsewhere
 function waitCostRate(jb,planned){return jb.w*(hasInfo&&jb.cls==='interactive'&&planned>o.attnMinH*60?1-o.attention:1)}
 function reconsider(){
  if(o.cloudRule==='never')return;
  if(o.cloudRule==='patience'){for(const jb of [...queue])if(jb.cls!=='serving'&&(fam||!jb.requeued)&&jb.wb*(now-jb.sub)/60>jb.divSeen)divert(jb);return}
  if(fam){for(const jb of [...queue])if(jb.cls!=='serving'&&jb.wb*famWait(jb)/60>jb.divSeen)divert(jb);return}// preempted jobs may leave too
  const pl=plan();planCache=pl;planAt=now;
  for(const jb of [...queue]){if(jb.cls==='serving'||jb.requeued)continue;
   let wait=mech==='quota'?vcWait(jb):pl.get(jb);
   if(wait==null){if(mech==='spot')wait=Math.max(0,S.spotSlow.n?S.spotSlow.s/S.spotSlow.n:0)*jb.est;else continue}
   if(!hasInfo)wait*=Math.exp(o.noInfoSd*gauss(rf)-o.noInfoSd*o.noInfoSd/2);
   if(waitCostRate(jb,wait)*wait/60>jb.divCost)divert(jb)}}
 function divert(jb){const i=queue.indexOf(jb);if(i>=0)queue.splice(i,1);jb.state='div';jb.divAt=now}
 // ---- the market: adjacent swaps. The job behind pays the job ahead to swap places; the job ahead is
 // delayed by the behind job's footprint and the one behind gains the ahead job's footprint (c-mu rule).
 // ---- the entitlement family (static, share, qm, global). Every cycle each team is granted x GPUs and fills them
 // with its own best jobs; running jobs beyond that keep going only as opportunistic work (spot), evicted on demand.
 const teams=new Map(),F={n:0,scarce:0,p:0,used:0,opp:0,cap:0,defrag:0,price:0,backlog:0,waitRate:0,posted:1,postedAt:-1e9},rp=rng(o.seed*6151+11);
 const strat=vc=>(o.strat&&(o.strat[vc]||o.strat.all))||{};
 function team(vc){let t=teams.get(vc);if(!t){t={vc,bal:null,mu:1,x:0,jobs:[],d:0,rate:0,inc:0,st:strat(vc)};teams.set(vc,t)}return t}
 // value of running a job now, per GPU-hour of work left ($ of waiting avoided per hour, per GPU-hour)
 const density=jb=>o.teamOrder==='fcfs'?1e6/(1+jb.sub):jb.wb/(jb.g*Math.max(jb.est-jb.work-(jb.state==='run'?now-jb.runFrom:0),0.1*jb.est,5)/60);
 if(fam)for(const jb of jobs)jb.guess=Math.exp(o.noInfoSd*gauss(rng(o.seed*99991+jb.id*7+3))-o.noInfoSd*o.noInfoSd/2);
 function famCycle(){
  const cap=nodes.reduce((s,n)=>s+(n.on&&!n.fail?NODE:0),0),dt=q.cycleMin;
  // settle the last cycle: income in, charges out
  let W=0;for(const jb of queue)team(jb.vc);for(const t of teams.values()){t.inc=Math.max(NODE,quotaAt(t.vc,now));W+=t.inc;t.jobs.length=0;t.paidUse=0}
  let used=0,opp=0;for(const jb of running){used+=jb.g;if(jb.spot)opp+=jb.g;else team(jb.vc).paidUse+=jb.g}
  // weights cover every team with a quota, so credits minted a minute equal the GPUs in the pool
  let Q=0;for(let v=0;v<T.quota.length;v++)Q+=quotaAt(v,now);W=Math.max(W,Q);
  for(const t of teams.values()){t.inc*=cap/Math.max(1,W);if(t.bal==null)t.bal=t.inc*60*q.startH;
   t.bal+=dt*(t.inc-(t.price||0)*(q.charge==='alloc'?Math.max(t.x,t.paidUse):t.paidUse));
   if(F.price>0){const tg=Math.max(1,t.inc*60*q.startH);t.mu*=Math.exp(q.paceEta*dt*Math.max(-1,Math.min(1,(t.bal-tg)/tg)));t.mu=Math.max(1e-4,Math.min(1e4,t.mu))}}
  for(const jb of running)push1(jb,q.keep);for(const jb of queue)push1(jb,1);
  function push1(jb,k){jb.rho=density(jb)*k;team(jb.vc).jobs.push(jb)}
  let D=0;for(const t of teams.values()){t.ph=(t.st.phantom||0)*Math.max(NODE,quotaAt(t.vc,now));t.d=t.ph;for(const jb of t.jobs)t.d+=jb.g;D+=t.d;t.price=0}
  F.price=0;const scarce=D>cap;
  if(scarce||mech==='static')for(const t of teams.values())t.jobs.sort((a,b)=>b.rho-a.rho);
  if(mech==='static')for(const t of teams.values()){const Q=quotaAt(t.vc,now);t.rate=Q;t.x=Math.min(t.d,Q);if(t.jobs.length&&t.x<t.jobs[0].g&&t.jobs[0].g>Q)t.x=t.jobs[0].g}
  else if(!scarce)for(const t of teams.values()){t.x=t.d;t.rate=cap}
  else if(mech==='share'){// split by weight, up to each team's demand; a team whose best job is bigger than its share
   // still gets that one job (as under fixed quotas), as long as such jobs take no more than half the pool
   const big=new Set();let left=cap,m;
   for(;;){let lo=0,hi=cap;for(let k=0;k<40;k++){m=(lo+hi)/2;let s=0;for(const t of teams.values())if(!big.has(t))s+=Math.min(t.d,m*t.inc);if(s>left)hi=m;else lo=m}
    m=lo;let add=null;for(const t of teams.values())if(!big.has(t)&&t.jobs.length&&t.jobs[0].g>m*t.inc+1e-6&&left-t.jobs[0].g>=cap/2&&(!add||t.jobs[0].g<add.jobs[0].g))add=t;
    if(!add)break;big.add(add);left-=add.jobs[0].g}
   for(const t of teams.values()){t.rate=m*t.inc;t.x=big.has(t)?t.jobs[0].g:Math.min(t.d,t.rate)}}
  else if(mech==='global'){const all=[...running,...queue].sort((a,b)=>b.rho-a.rho);for(const t of teams.values()){t.x=0;t.rate=cap}
   let left=cap;for(const jb of all){jb.ent=jb.g<=left;if(jb.ent){left-=jb.g;team(jb.vc).x+=jb.g}}}
  else{// Quota Marketplace: bid b credits a minute, limit price per job; grant min(demand at p, b/p)
   for(const t of teams.values()){t.b=Math.min(q.leverage*t.inc,t.inc+Math.max(0,t.bal)/q.affordMin);let c=t.ph;const k=(t.st.shade||1)*t.mu;t.lim=t.jobs.map(jb=>[jb.rho*k,c+=jb.g])}
   const want=(t,p)=>{let a=0,b=t.lim.length;while(a<b){const m=(a+b)>>1;if(t.lim[m][0]>=p)a=m+1;else b=m}return Math.min(t.b/p,a?t.lim[a-1][1]:t.ph)};
   if(q.price==='posted'){if(now-F.postedAt>=q.postedH*60){F.postedAt=now;F.posted=0.1*Math.exp(Math.log(100)*rp())}
    F.price=F.posted;let left=cap;const ord=[...teams.values()].map(t=>[Math.log(1-rp())/t.inc,t]).sort((a,b)=>b[0]-a[0]);
    // whoever already holds quota keeps what it still buys; the rest goes out in random order, by weight
    for(const [,t] of ord){const w=want(t,F.price);t.w1=w;t.x=Math.min(w,t.paidUse,left);left-=t.x}
    for(const [,t] of ord){const a=Math.min(left,t.w1-t.x);t.x+=a;left-=a}}
   else{let lo=-14,hi=14;for(let k=0;k<30;k++){const m=(lo+hi)/2,p=Math.exp(m);let s=0;for(const t of teams.values())s+=want(t,p);if(s>cap)lo=m;else hi=m}
    F.price=Math.exp(hi);for(const t of teams.values())t.x=want(t,F.price)}
   for(const t of teams.values()){t.price=F.price;t.rate=t.b/F.price}}
  // teams fill their grant with their own jobs, best first (phantom demand never uses its share)
  if(!(mech==='global'&&scarce))for(const t of teams.values()){let left=t.x+1e-6;for(const jb of t.jobs){jb.ent=jb.g<=left;if(jb.ent)left-=jb.g}}
  for(const jb of running)jb.spot=!jb.ent;
  if(now+M0>=mFrom&&now+M0<mTo){F.n++;F.used+=used;F.opp+=opp;F.cap+=cap;if(scarce){F.scarce++;F.p+=F.price}
   for(const jb of queue){F.backlog+=jb.g*(jb.dur-jb.work)/60;F.waitRate+=jb.w}}}
 function famStart(){
  if(!queue.length)return;
  // room left in each grant since the cycle (an arrival can use quota its team already holds)
  const use=new Map();for(const jb of running)if(!jb.spot)use.set(jb.vc,(use.get(jb.vc)||0)+jb.g);
  const ents=[];for(const jb of queue){const t=team(jb.vc);
   if(jb.ent===undefined||jb.ent===null){jb.rho=density(jb);jb.ent=(use.get(jb.vc)||0)+jb.g<=t.x}
   if(jb.ent&&(use.get(jb.vc)||0)+jb.g<=t.x+1e-6)ents.push(jb)}
  ents.sort((a,b)=>b.rho-a.rho);
  const go=(jb,ns,spot)=>{queue.splice(queue.indexOf(jb),1);jb.spot=spot;start(jb,ns)};
  for(const jb of ents){if((use.get(jb.vc)||0)+jb.g>team(jb.vc).x+1e-6)continue;
   let ns=canPlace(jb,true);
   if(!ns&&jb.g>=NODE&&now-(jb.entAt||(jb.entAt=now))>o.drainH*60){// defragment: clear the nodes with the least paid work on them
    const need=Math.ceil(jb.g/NODE),c=nodes.filter(n=>n.on&&!n.fail).map(n=>[NODE-n.free-spotOn(n),n]).sort((a,b)=>a[0]-b[0]).slice(0,need);
    if(c.length===need&&c.every(x=>[...x[1].jobs].every(j=>j.g<NODE))){for(const [,n] of c)for(const j of [...n.jobs])if(!j.spot){use.set(j.vc,use.get(j.vc)-j.g);preempt(j,'defrag');F.defrag++}ns=canPlace(jb,true)}}
   if(ns){go(jb,ns,false);use.set(jb.vc,(use.get(jb.vc)||0)+jb.g)}}
  // idle GPUs go to whatever is waiting, oldest first, as opportunistic work
  let mx=0,full=0;for(const n of nodes)if(n.on&&!n.fail){mx=Math.max(mx,n.free);if(n.free===NODE)full++}
  if(mx)for(const jb of [...queue]){if(jb.state!=='wait'||(jb.g<=NODE?jb.g>mx:jb.g/NODE>full))continue;const ns=canPlace(jb,false);if(ns){go(jb,ns,true);mx=0;full=0;for(const n of nodes)if(n.on&&!n.fail){mx=Math.max(mx,n.free);if(n.free===NODE)full++}}}}
 // the owner's rough forecast of the wait: its team's better jobs at the team's current entitlement, plus, where
 // teams compete on value, everything waiting that outranks it; the same guesswork noise as the other rules
 function famWait(jb){const t=team(jb.vc),r0=density(jb),k=mech==='qm'?t.mu*(t.st.shade||1):1;let own=0,all=0;
  for(const j of queue){if(j===jb)continue;const d=j.rho||density(j);if(j.vc===jb.vc&&d>r0)own+=j.g*j.est;
   if(mech==='global'?d>r0:mech==='qm'&&d*team(j.vc).mu*(team(j.vc).st.shade||1)>r0*k)all+=j.g*j.est}
  const cap=Math.max(1,capAt(now)*NODE),c=Math.max(jb.g,Math.min(cap,t.rate||cap)),u=mech==='global'?0:t.paidUse||0;
  return Math.max(mech==='global'?0:(own+Math.max(0,u+jb.g-c)*30)/c,all/cap)*jb.guess}
 const mk=jb=>jb.mk||0;
 function wants(A,B){// does B (behind) buy A's place?
  // B can gain at most the wait it still faces (a small job behind a big one is often backfilled anyway)
  // and once it has bought that much (since the last plan), passing more jobs gains it nothing more
  if(B.boughtAt!==planAt){B.boughtAt=planAt;B.bought=0}
  const fB=fp(B),wB=planCache&&planCache.get(B),fA=Math.min(fp(A),wB!=null?Math.max(0,wB/60-B.bought):Infinity);
  if(fA<=0)return 0;
  // a posted price leaves nothing to haggle over: yield iff your hour is worth less than p, buy iff the gain beats p (markups are moot)
  if(o.postedPrice){// 'ladder': each offer is quoted at a fresh random price from $2-$2,000/h, set before anyone reports anything
   // (up to ladderTries offers per pair, each at a fresh price, so a bad draw does not end a job's walk up the line)
   for(let k=0;k<(o.postedPrice==='ladder'?o.ladderTries:1);k++){const p=o.postedPrice==='ladder'?2*Math.exp(Math.log(1000)*rw()):o.postedPrice;
    if(A.w<p&&B.w*fA>p*fB)return p*fB}
   return 0}
  const gain=B.w*fA*(1-mk(B)),loss=A.w*fB*(1+mk(A));
  return gain>loss*(1+o.tradeMargin)?(gain+loss)/2:0}
 function swapAt(i){const A=queue[i],B=queue[i+1];
  if(A.cls==='serving'&&B.cls==='serving')return false;
  if(A.yielded+fp(B)>o.maxYieldH)return false;
  const price=wants(A,B);if(!price)return false;
  queue[i]=B;queue[i+1]=A;A.yielded+=fp(B);B.bought+=fp(A);A.cash+=price;B.cash-=price;
  if(A.counted){S.paid+=price;S.swaps++}return true}
 function trade(newJob){
  if(newJob){// a new reservation walks up the line, buying each place it values more than the holder
   let i=queue.length-2;while(i>=0&&swapAt(i))i--;return}
  // periodic passes over the front of the line (values change as jobs wait, capacity moves)
  const K=Math.min(queue.length,400);
  for(let pass=0;pass<40;pass++){let n=0;for(let i=0;i+1<K;i++)if(swapAt(i))n++;if(!n)break}}
 // ---- spot tier choice: a job goes spot if the expected extra delay costs less than the discount
 function chooseSpot(jb){if(jb.cls==='serving')return false;
  const slow=S.spotSlow.n>20?S.spotSlow.s/S.spotSlow.n:0.3;
  const save=o.spotDiscount*o.gpuCost*jb.g*jb.est/60;return jb.w*slow*jb.est/60<save}
 // ---- main loop
 for(const jb of jobs)push(jb.sub,'arr',jb);
 for(let m=0;m<MEND-M0;m+=1440)push(m,'day');
 for(let m=0;m<MEND-M0;m+=30)push(m+15,'tick');
 if(mech==='market')for(let m=0;m<MEND-M0;m+=o.tradeEvery)push(m+1,'trade');
 if(fam)for(let m=0;m<MEND-M0;m+=q.cycleMin)push(m+0.5,'cycle');
 const failRate=o.nodeFailPerDay/1440;
 for(const n of nodes){let t=0;for(;;){t+=-Math.log(1-rf())/failRate;if(t>=MEND-M0)break;push(t,'fail',n)}}
 const series=[];let lastCap=-1;
 while(H.length){const e=pop();now=e.t;if(now>=MEND-M0)break;
  if(e.k==='arr'){const jb=e.x;jb.state='wait';
   if(mech==='spot')jb.spot=chooseSpot(jb);
   if(fam){if(jb.cls!=='serving'&&o.cloudRule==='forecast'&&!canPlace(jb,false)&&jb.wb*famWait(jb)/60>jb.divSeen){jb.state='div';jb.divAt=now;continue}
    queue.push(jb);famStart();continue}
   if(jb.cls!=='serving'&&o.cloudRule==='forecast'){// decide at once whether to burst to the cloud
    let wait=mech==='quota'?vcWait(jb):mech==='spot'&&jb.spot?(S.spotSlow.n?S.spotSlow.s/S.spotSlow.n:0.3)*jb.est:mech==='priority'||mech==='spot'?null:slotFor(jb);
    if(wait==null){wait=0;for(const q of queue)if(prioCls[q.cls]<=prioCls[jb.cls]&&!q.spot)wait+=q.g*q.est;wait=wait/Math.max(1,capAt(now)*NODE)+slotFor({g:jb.g,est:jb.est})*0.2}
    if(!hasInfo)wait*=Math.exp(o.noInfoSd*gauss(rf)-o.noInfoSd*o.noInfoSd/2);
    if(waitCostRate(jb,wait)*wait/60>jb.divCost){jb.state='div';jb.divAt=now;schedule();continue}}
   queue.push(jb);sortQueue();planAt=-1e9;
   if(mech==='market')trade(jb);
   schedule()}
  else if(e.k==='end'){const jb=e.x;if(e.tok!==jb.tok||jb.state!=='run')continue;stop(jb);jb.state='done';jb.done=now;
   if(jb.spot&&jb.counted){S.spotSlow.s+=Math.max(0,(now-jb.sub-jb.dur))/jb.dur;S.spotSlow.n++}schedule()}
  else if(e.k==='fail'){const n=e.x;if(!n.on||n.fail)continue;n.fail=true;S.fails++;for(const jb of [...n.jobs])preempt(jb,'fail');push(now+o.repairH*60,'repair',n);schedule()}
  else if(e.k==='repair'){e.x.fail=false;schedule()}
  else if(e.k==='day'||e.k==='tick'){
   const want=capAt(now);capNow=Math.max(1,want*NODE);if(want!==lastCap){lastCap=want;
    // power cuts and shrinkage: the highest-numbered nodes go dark; jobs on them are preempted
    for(const n of nodes){const should=n.i<want;if(should&&!n.on){n.on=true}else if(!should&&n.on){n.on=false;for(const jb of [...n.jobs])preempt(jb,'cap')}}}
   if(e.k==='tick'){
    // queued GPUs while GPUs sit idle (fragmentation, quota walls)
    let q=0;for(const j of queue)q+=j.g;let idle=0;for(const n of nodes)if(n.on&&!n.fail)idle+=n.free;
    if(now>=mFrom-M0&&now<mTo-M0&&(Math.floor(now/30)%48===0))series.push({t:now/1440,cap:want*NODE,queued:q,idle,running:running.size});
    reconsider()}
   schedule()}
  else if(e.k==='cycle'){famCycle();famStart()}
  else if(e.k==='trade'){trade();schedule()}
 }
 // ---- results: social cost per job = waiting + rework + cloud burst; payments are transfers
 const byCls={},byTeam={},delays=[];const curved={0.5:0,1.5:0};let n=0,nDiv=0,waitC=0,reworkC=0,divC=0,cash=0,unfinished=0;
 for(const jb of jobs){if(!jb.counted)continue;n++;
  const B=byCls[jb.cls]||(byCls[jb.cls]={label:VALUE[jb.cls].label,n:0,div:0,cost:0,net:0,delayMin:0,served:0,cash:0});B.n++;
  const rework=jb.lostGpuMin/60*o.gpuCost;let c;
  if(jb.state==='div'){nDiv++;B.div++;const wt=jb.divAt-jb.sub;c=jb.w*wt/60+jb.divCost+rework;waitC+=jb.w*wt/60;divC+=jb.divCost}
  else if(jb.state!=='done'){unfinished++;const d=Math.max(0,now-jb.sub-jb.work);c=jb.w*d/60+jb.divCost+rework;waitC+=jb.w*d/60;divC+=jb.divCost}
  else{const d=Math.max(0,jb.done-jb.sub-jb.dur),planned=jb.start-jb.sub;const rate=waitCostRate(jb,planned);
   c=(rate*Math.min(d,planned)+jb.w*Math.max(0,d-planned))/60+rework;waitC+=c-rework;delays.push(d);B.delayMin+=d;B.served++}
  {const h=Math.max(0,(jb.state==='done'?jb.done-jb.sub-jb.dur:(jb.state==='div'?jb.divAt:now)-jb.sub)/60),x=(jb.state==='done'?0:jb.divCost)+rework;for(const p in curved)curved[p]+=jb.w*Math.pow(h,+p)+x}
  reworkC+=rework;B.cost+=c;{const t=byTeam[jb.vc]||(byTeam[jb.vc]={n:0,cost:0,gpuH:0});t.n++;t.cost+=c;t.gpuH+=jb.g*jb.dur/60}
  B.net+=c-jb.cash;B.cash+=jb.cash;cash+=jb.cash}
 delays.sort((a,b)=>a-b);const qt=p=>delays.length?delays[Math.min(delays.length-1,Math.floor(p*delays.length))]:0;
 const recs=o.records?jobs.filter(j=>j.counted&&j.mkI!=null).map(j=>({cls:j.cls,mkI:j.mkI,net:(j.state==='done'?j.w*Math.max(0,j.done-j.sub-j.dur)/60:j.w*Math.max(0,(j.divAt||now)-j.sub)/60+j.divCost)+j.lostGpuMin/60*o.gpuCost-j.cash})):null;
 return{opt:Object.assign({},o,{trace:undefined}),preset:P.label,scenario:SC.label,mech:MECHS[mech],startDay:d0,jobs:n,diverted:nDiv,unfinished,
  meanDelayMin:delays.reduce((s,x)=>s+x,0)/Math.max(1,delays.length),fracWait:delays.filter(x=>x>0.5).length/Math.max(1,delays.length),
  delayQ:{p50:qt(.5),p90:qt(.9),p95:qt(.95),p99:qt(.99)},
  costPerJob:{wait:waitC/n,rework:reworkC/n,cloud:divC/n,total:(waitC+reworkC+divC)/n,curved:{0.5:curved[0.5]/n,1.5:curved[1.5]/n}},// curved: the same schedule if waiting h hours really cost w*h^p
  preempt:S.preempt,fails:S.fails,swaps:S.swaps,paidPerJob:S.paid/n,lapsed:S.lapsed,
  byCls:Object.fromEntries(Object.entries(byCls).map(([k,B])=>[k,{label:B.label,n:B.n,divertedPct:100*B.div/B.n,meanDelayMin:B.served?B.delayMin/B.served:0,costPerJob:B.cost/B.n,netPerJob:B.net/B.n,cashPerJob:B.cash/B.n}])),
  series,recs,byTeam,market:fam?{cycles:F.n,scarcePct:100*F.scarce/F.n,meanPrice:F.p/Math.max(1,F.scarce),occupancy:F.used/F.cap,oppShare:F.opp/Math.max(1,F.used),defrag:F.defrag,
   backlogGpuH:F.backlog/F.n,waitRate:F.waitRate/F.n}:null}// mean GPU-hours of work waiting, and the $ per hour it costs
}
return{run,QM,PRESETS,SCENARIOS,MECHS,VALUE,defaults}
})();
if(typeof module!=='undefined')module.exports=Compute;
