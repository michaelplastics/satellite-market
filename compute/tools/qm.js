// Experiments on Google's Quota Marketplace (mech 'qm') against its non-market relatives, and with strategic teams.
// Usage: node compute/tools/qm.js <load|deviate|learn|learn2|robust> > compute/qm/<part>.json   (each part takes 3-10 min on 4 cores)
const pool=require('./pool.js'),part=process.argv[2];
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length,se=a=>{const m=mean(a);return Math.sqrt(a.reduce((s,x)=>s+(x-m)**2,0)/Math.max(1,a.length-1)/a.length)};
const seq=(n,from=1)=>Array.from({length:n},(_,i)=>from+i),tot=r=>r.costPerJob.total;
const note=(...a)=>console.error(...a);
// one row per configuration: cost per job by seed plus the market's own statistics
async function grid(cfgs,seeds){
 const rs=await pool(cfgs.flatMap(c=>seeds.map(seed=>({...c,seed}))));
 return cfgs.map((c,i)=>{const R=seeds.map((_,k)=>rs[i*seeds.length+k]),m=k=>R[0].market?mean(R.map(r=>r.market[k])):null;
  const row={opt:c,cost:mean(R.map(tot)),se:se(R.map(tot)),bySeed:R.map(tot),wait:mean(R.map(r=>r.costPerJob.wait)),rework:mean(R.map(r=>r.costPerJob.rework)),
   cloud:mean(R.map(r=>r.costPerJob.cloud)),occupancy:m('occupancy'),oppShare:m('oppShare'),scarcePct:m('scarcePct'),price:m('meanPrice'),preempt:mean(R.map(r=>r.preempt))};
  note(JSON.stringify(c),row.cost.toFixed(1),'±',row.se.toFixed(1));return row})}
const MECH=['quota','fcfs','static','share','qm','global'];
const base={scenario:'shortage',mech:'qm'};
const TEAMS=[3,0,1,10,8,14,2,16];// the eight biggest teams that hold a quota all through the trace
const parts={
 // how scarce must GPUs be before prices beat pooling? (usable share of the trace's GPUs)
 async load(){const seeds=seq(10);return{seeds,rows:await grid([1,0.9,0.85,0.8,0.75,0.7,0.65].flatMap(usable=>MECH.map(mech=>({scenario:'normal',usable,mech}))),seeds)}},
 // do the rankings survive other assumptions? (75% of GPUs)
 async robust(){const seeds=seq(6),S={scenario:'shortage'},rows=[];
  for(const [label,x] of [['leave for the cloud after waiting has cost as much as leaving',{cloudRule:'patience'}],['no cloud',{cloudRule:'never'}],['teams run their own jobs oldest first',{teamOrder:'fcfs'}]])
   for(const r of await grid(['static','share','qm','global'].map(mech=>({...S,...x,mech})),seeds))rows.push({label,...r});
  for(const [label,qm] of [['leverage 3',{leverage:3}],['leverage 100',{leverage:100}],['balance target 6 h',{startH:6}],['balance target 96 h',{startH:96}],['pacing 5x faster',{paceEta:0.01}],['charged for quota granted',{charge:'alloc'}],['random posted price',{price:'posted',charge:'alloc'}]])
   for(const r of await grid([{...base,qm}],seeds))rows.push({label,...r});
  return{seeds,rows}},
 // one team departs from honest bidding, everyone else stays honest: what happens to it and to the others?
 async deviate(){const seeds=seq(5),rows=[];
  for(const charge of ['use','alloc']){
   const st=charge==='use'?[{shade:0.1},{shade:0.3},{shade:3},{shade:10},{phantom:0.25},{phantom:1},{phantom:3}]:[{phantom:1},{phantom:3}];
   const cf=[{},...TEAMS.flatMap(t=>st.map(s=>({[t]:s})))].map(strat=>({...base,qm:{charge},strat})),rs=await pool(cf.flatMap(c=>seeds.map(seed=>({...c,seed}))));
   const own=(r,t)=>r.byTeam[t]?r.byTeam[t].cost/r.byTeam[t].n:null,oth=(r,t)=>{const b=r.byTeam[t]||{cost:0,n:0};return(tot(r)*r.jobs-b.cost)/(r.jobs-b.n)};
   st.forEach((s,j)=>{const own0=[],own1=[],o0=[],o1=[],byTeam={};TEAMS.forEach((t,a)=>{const x0=[],x1=[];seeds.forEach((_,k)=>{const b=rs[k],r=rs[(1+a*st.length+j)*seeds.length+k];if(own(b,t)==null)return;
      x0.push(own(b,t));x1.push(own(r,t));o0.push(oth(b,t));o1.push(oth(r,t))});own0.push(...x0);own1.push(...x1);byTeam[t]=[mean(x0),mean(x1)]});
    const lr=own0.map((x,i)=>Math.log((own1[i]+1)/(x+1)));
    const row={charge,dev:s,n:own0.length,ownHonest:mean(own0),ownDeviating:mean(own1),ownRatio:Math.exp(mean(lr)),ratioSe:se(lr),gainedPct:100*mean(lr.map(x=>x<0?1:0)),othersHonest:mean(o0),othersDeviating:mean(o1),othersDiffSe:se(o1.map((x,i)=>x-o0[i])),byTeam};
    rows.push(row);note(JSON.stringify({...row,byTeam:undefined},(k,v)=>typeof v==='number'?+v.toFixed(3):v))})}
  return{seeds,rows}},
 // every team is a learning agent: each month it draws a strategy, compares its cost with what honest bidding by
 // everyone would have cost it, and shifts weight toward what worked (Hedge on log cost, experience shared by all teams)
 async learn(rep=0,charges=['use','alloc']){const acts=[];for(const shade of [0.1,0.3,1,3,10])for(const phantom of [0,0.25,1])acts.push({shade,phantom});
  const R=12,K=8,eta=1.5,ev=seq(10),out={acts,rounds:R,runsPerRound:K,runs:[]};
  let a=12345+rep*777;const u=()=>{a=(Math.imul(a,1664525)+1013904223)>>>0;return a/4294967296};
  const draw=w=>{let x=u()*w.reduce((s,y)=>s+y,0);for(let i=0;i<w.length;i++){x-=w[i];if(x<0)return i}return w.length-1};
  const profile=w=>{const pick={},strat={};for(let t=0;t<25;t++){pick[t]=draw(w);strat[t]=acts[pick[t]]}return{pick,strat}};
  for(const charge of charges){let w=acts.map(()=>1);const hist=[],S=acts.map(()=>0),N=acts.map(()=>0);
   for(let ep=0;ep<R;ep++){const seeds=seq(K,100+rep*1000+ep*K),pr=seeds.map(()=>profile(w));
    const rs=await pool([...seeds.map((seed,i)=>({...base,qm:{charge},seed,strat:pr[i].strat})),...seeds.map(seed=>({...base,qm:{charge},seed}))]);
    const s=acts.map(()=>0),n=acts.map(()=>0);
    seeds.forEach((_,i)=>{const r=rs[i].byTeam,b=rs[K+i].byTeam;for(const t in r){const k=pr[i].pick[t],l=Math.log((r[t].cost/r[t].n+1)/(b[t].cost/b[t].n+1));s[k]+=l;n[k]++;S[k]+=l;N[k]++}});
    const all=s.reduce((x,y)=>x+y,0)/n.reduce((x,y)=>x+y,0);
    w=w.map((x,i)=>x*Math.exp(-eta*(n[i]?(s[i]-n[i]*all)/(n[i]+3):0)));const W=w.reduce((x,y)=>x+y,0);w=w.map(x=>Math.max(1e-4,x/W));
    const h={ep,cost:mean(rs.slice(0,K).map(tot)),honest:mean(rs.slice(K).map(tot)),phantomShare:w.reduce((x,y,i)=>x+(acts[i].phantom?y:0),0),phantom:w.reduce((x,y,i)=>x+y*acts[i].phantom,0),logShade:w.reduce((x,y,i)=>x+y*Math.log(acts[i].shade),0)};
    hist.push(h);note(charge,JSON.stringify(h,(k,v)=>typeof v==='number'?+v.toFixed(3):v))}
   const rs=await pool([...ev.map(seed=>({...base,qm:{charge},seed,strat:profile(w).strat})),...ev.map(seed=>({...base,qm:{charge},seed}))]);
   const L=rs.slice(0,ev.length).map(tot),H=rs.slice(ev.length).map(tot);
   out.runs.push({charge,hist,policy:w,meanLogCost:S.map((x,i)=>N[i]?x/N[i]:null),plays:N,learned:{cost:mean(L),se:se(L),bySeed:L},honest:{cost:mean(H),se:se(H),bySeed:H}});note(charge,'learned',mean(L),'honest',mean(H))}
  return out}};
// the same learning under Google's charging rule with other random draws, to see how much it depends on luck
parts.learn2=()=>parts.learn(1,['use']);
if(!parts[part]){note('part must be one of',Object.keys(parts).join(', '));process.exit(1)}
parts[part]().then(r=>console.log(JSON.stringify({part,when:new Date().toISOString(),...r})));
