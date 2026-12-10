const http=require('http'),fs=require('fs'),path=require('path'),{WebSocketServer}=require('ws');
const D=require('./data/players.json'),PUB=path.join(__dirname,'public'),TEAMS=['CSK','MI','RCB','KKR','DC','SRH','RR','PBKS','GT','LSG'];
const rooms={},where={},MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.jpg':'image/jpeg'};

const srv=http.createServer((q,s)=>{
  const u=q.url.split('?')[0],f=path.join(PUB,u==='/'?'index.html':u);
  if(!f.startsWith(PUB))return s.writeHead(403).end();
  fs.readFile(f,(e,d)=>{if(e)return s.writeHead(404).end('Not found');const x=path.extname(f);
    s.writeHead(200,{'Content-Type':MIME[x]||'text/plain','Cache-Control':x==='.html'?'no-cache':'public,max-age=86400'});s.end(d)});
});
const wss=new WebSocketServer({server:srv});

const shuffle=a=>{for(let i=a.length-1;i>0;i--){const j=Math.random()*(i+1)|0;[a[i],a[j]]=[a[j],a[i]]}return a};

/* ---------- Pool balance ----------
   The auction pool is built with a realistic mix of roles and a fixed share of overseas players,
   so every pool size (30..150) has batters, keepers, all-rounders and bowlers in proportion. */
const SHARE={B:.28,W:.12,A:.24,O:.36},OV_SHARE=.30;
function makeOrder(n){
  n=Math.min(n,D.length);
  const by={};
  for(const r of 'BWAO')by[r]={ov:shuffle(D.map((_,i)=>i).filter(i=>D[i].r===r&&D[i].ov)),ind:shuffle(D.map((_,i)=>i).filter(i=>D[i].r===r&&!D[i].ov))};
  const av=r=>by[r].ov.length+by[r].ind.length,q={};let tot=0;
  for(const r in SHARE){q[r]=Math.min(av(r),Math.round(n*SHARE[r]));tot+=q[r]}
  while(tot<n)for(const r of 'OBAW')if(tot<n&&q[r]<av(r)){q[r]++;tot++}
  while(tot>n)for(const r of 'WABO')if(tot>n&&q[r]>0){q[r]--;tot--}
  const out=[];
  for(const r of 'BWAO'){
    let ov=Math.min(by[r].ov.length,Math.round(q[r]*OV_SHARE)),ind=q[r]-ov;
    if(ind>by[r].ind.length){ov+=ind-by[r].ind.length;ind=by[r].ind.length}
    out.push(...shuffle(by[r].ov.slice(0,ov).concat(by[r].ind.slice(0,ind))));
  }
  return out;
}

/* ---------- Squad rules (scale with squad size) ---------- */
const ruleFor=sq=>({
  ov:Math.max(2,Math.round(sq*.32)),                                  // max overseas (25 -> 8, like the IPL)
  min:{W:sq>=18?2:1,B:Math.round(sq*.2),A:Math.round(sq*.15),O:Math.round(sq*.25)},
  max:{W:Math.max(2,Math.round(sq*.16)),B:Math.round(sq*.4),A:Math.round(sq*.4),O:Math.round(sq*.5)}
});
const cnt=t=>{const c={B:0,W:0,A:0,O:0,ov:0};t.pl.forEach(x=>{const p=D[x.i];c[p.r]++;if(p.ov)c.ov++});return c};
// can team t buy player p at amount a?
const can=(r,t,a,p)=>{
  if(t.pl.length>=r.sq)return false;
  const R=r.rule,c=cnt(t);c[p.r]++;if(p.ov)c.ov++;
  if(c.ov>R.ov||c[p.r]>R.max[p.r])return false;
  const left=r.sq-t.pl.length-1;
  const need=Object.keys(R.min).reduce((s,k)=>s+Math.max(0,R.min[k]-c[k]),0);
  if(need>left)return false;                                          // must still be able to reach every minimum
  return t.left-a>=.5*left-1e-9;                                      // keep 0.5 Cr per empty slot
};

const view=r=>({code:r.code,host:r.host,status:r.status,budget:r.budget,sq:r.sq,timer:r.timer,pool:r.order.length,order:r.order,res:r.res,rule:r.rule,bots:r.bots,end:r.end&&{votes:r.end.votes,until:r.end.until},
  teams:r.teams,idx:r.idx,cur:r.cur,log:r.log,P:Object.values(r.pl).map(p=>({id:p.id,name:p.name,team:p.team})),now:Date.now()});
const push=r=>{r.t=Date.now();const m=JSON.stringify({t:'state',R:view(r)});Object.values(r.pl).forEach(p=>p.ws&&p.ws.readyState===1&&p.ws.send(m))};
const send=(ws,o)=>ws.readyState===1&&ws.send(JSON.stringify(o));
const err=(ws,m)=>send(ws,{t:'err',m});
const cp=r=>D[r.order[r.idx]];
const mn=r=>r.cur.by?r.cur.bid+.25:cp(r).base;
const clean=n=>String(n||'').trim().slice(0,16);
const humans=r=>Object.entries(r.teams).filter(([k,t])=>!t.bot&&k!==r.host);

function placeBid(r,id,a){const c=r.cur;c.bid=a;c.by=id;c.at=Date.now();c.endsAt=Date.now()+r.timer*1000;push(r)}
function settle(r){
  const c=r.cur,p=cp(r);
  if(c.by){const t=r.teams[c.by];t.left-=c.bid;t.pl.push({i:r.order[r.idx],p:c.bid});r.res[r.idx]={b:c.by,p:c.bid};r.log.unshift(`${p.n} → ${t.team} (${t.name}) ₹${c.bid.toFixed(2)} Cr`)}
  else{r.res[r.idx]=0;r.log.unshift(`${p.n} unsold`)}
  c.phase='sold';c.next=Date.now()+4500;push(r);
}
function nextPlayer(r){
  r.idx++;r.bf={};
  const full=Object.values(r.teams).every(t=>t.pl.length>=r.sq);
  if(r.idx>=r.order.length||full){r.status='done';r.cur=null;r.end=null}
  else r.cur={phase:'bid',bid:0,by:null,at:Date.now(),endsAt:Date.now()+r.timer*1000+2500};
  push(r);
}

/* ---------- AI rivals (solo / small-room mode) ---------- */
function botValue(r,t,p,id){
  const f=r.bf[id]||(r.bf[id]=.7+Math.random()*.7),c=cnt(t),R=r.rule,unit=r.budget/r.sq;
  let v=p.base+Math.pow(p.k/100,2)*unit*1.2*f;
  if(c[p.r]<R.min[p.r])v*=1.35;else if(c[p.r]>=R.min[p.r]+2)v*=.6;     // fill gaps, avoid hoarding a role
  return Math.min(v,t.left*.35);
}
function botTick(r,n){
  const c=r.cur;if(c.phase!=='bid'||n<c.at+900)return;
  const p=cp(r);
  for(const [id,t] of Object.entries(r.teams)){
    if(!t.bot||c.by===id)continue;
    const a=mn(r),v=botValue(r,t,p,id);
    if(a>v)continue;
    const b=+(a+Math.floor((v-a)/4/.25)*.25).toFixed(2);               // jump toward its valuation so bidding wars stay short
    if(!can(r,t,b,p))continue;
    if(Math.random()<.4){placeBid(r,id,b);return}
  }
}

setInterval(()=>{
  const n=Date.now();
  for(const [k,r] of Object.entries(rooms)){
    if(n-r.t>3*3600e3){Object.keys(r.pl).forEach(id=>delete where[id]);delete rooms[k];continue}
    if(r.status!=='auction')continue;
    if(r.end&&n>r.end.until){r.end=null;r.log.unshift('End-game request timed out');push(r)}
    if(r.cur.phase==='bid'&&n>r.cur.endsAt)settle(r);
    else if(r.cur.phase==='sold'&&n>r.cur.next)nextPlayer(r);
    else if(r.cur.phase==='bid')botTick(r,n);
  }
},400);

wss.on('connection',ws=>{
  let id=null;
  send(ws,{t:'init',D});
  ws.on('message',raw=>{
    let m;try{m=JSON.parse(raw)}catch(e){return}
    if(m.t==='hi'){
      id=String(m.id||'').slice(0,40);if(!id)return;
      const r=rooms[where[id]];
      if(r&&r.pl[id]){r.pl[id].ws=ws;push(r)}else send(ws,{t:'none'});
      return;
    }
    if(!id)return;
    let r=rooms[where[id]];
    if(m.t==='create'){
      const name=clean(m.name);if(!name||r)return err(ws,'Enter a name');
      let code;do{code=Array.from({length:4},()=>'ABCDEFGHJKMNPQRSTUVWXYZ'[Math.random()*23|0]).join('')}while(rooms[code]);
      const pool=[30,50,75,100,125,150].includes(+m.pool)?+m.pool:100,sq=[11,15,18,25].includes(+m.sq)?+m.sq:15;
      r=rooms[code]={code,host:id,status:'lobby',budget:[50,75,100,120,150].includes(+m.budget)?+m.budget:100,sq,rule:ruleFor(sq),pool,bots:Math.min(9,Math.max(0,+m.bots||0)),bf:{},
        timer:Math.min(30,Math.max(5,+m.timer||10)),order:makeOrder(pool),res:{},end:null,pl:{},teams:{},idx:-1,cur:null,log:[],t:Date.now()};
      r.pl[id]={id,name,team:null,ws};where[id]=code;push(r);return;
    }
    if(m.t==='join'){
      const name=clean(m.name),q=rooms[String(m.code||'').toUpperCase()];
      if(r)return;if(!name)return err(ws,'Enter a name');if(!q)return err(ws,'Room not found');
      if(q.status!=='lobby')return err(ws,'Auction already started');
      if(Object.keys(q.pl).length>=10)return err(ws,'Room is full (max 10)');
      q.pl[id]={id,name,team:null,ws};where[id]=q.code;push(q);return;
    }
    if(!r)return;
    if(m.t==='leave'){delete where[id];if(r.status==='lobby'){delete r.pl[id];if(!Object.keys(r.pl).length)delete rooms[r.code];else{if(r.host===id)r.host=Object.keys(r.pl)[0];push(r)}}return}
    if(m.t==='pick'&&r.status==='lobby'){
      if(!TEAMS.includes(m.team)||Object.values(r.pl).some(p=>p.team===m.team&&p.id!==id))return;
      r.pl[id].team=m.team;push(r);
    }else if(m.t==='bots'&&r.status==='lobby'&&r.host===id){
      r.bots=Math.min(9,Math.max(0,+m.n||0));push(r);
    }else if(m.t==='start'&&r.status==='lobby'&&r.host===id){
      const ps=Object.values(r.pl).filter(p=>p.team);
      if(!ps.length)return err(ws,'Pick your franchise first');
      const nb=Math.min(r.bots,10-ps.length);
      if(ps.length+nb<2)return err(ws,'Add at least 1 AI rival to play solo');
      ps.forEach(p=>r.teams[p.id]={name:p.name,team:p.team,left:r.budget,pl:[]});
      shuffle(TEAMS.filter(x=>!ps.some(p=>p.team===x))).slice(0,nb).forEach(tm=>r.teams['bot-'+tm]={name:tm+' AI',team:tm,left:r.budget,pl:[],bot:true});
      // make sure the pool is big enough for every squad to fill
      r.order=makeOrder(Math.max(r.pool,Math.min(D.length,Object.keys(r.teams).length*r.sq+10)));
      r.status='auction';r.idx=0;r.bf={};r.cur={phase:'bid',bid:0,by:null,at:Date.now(),endsAt:Date.now()+r.timer*1000+3000};push(r);
    }else if(m.t==='bid'&&r.status==='auction'){
      const c=r.cur,t=r.teams[id],a=+m.a;
      if(!t||t.bot||c.phase!=='bid'||m.i!==r.idx||Date.now()>c.endsAt||c.by===id||!(a>=mn(r)-1e-9)||!can(r,t,a,cp(r)))return;
      placeBid(r,id,a);
    }else if(m.t==='endreq'&&r.status==='auction'&&r.host===id&&!r.end){
      if(!humans(r).length){r.status='done';r.cur=null;return push(r)}   // solo: end immediately
      r.end={votes:{},until:Date.now()+30000};push(r);
    }else if(m.t==='endvote'&&r.status==='auction'&&r.end&&r.teams[id]&&id!==r.host){
      if(!m.ok){r.log.unshift(`${r.teams[id].name} declined to end the game`);r.end=null;return push(r)}
      r.end.votes[id]=true;
      if(humans(r).every(([x])=>r.end.votes[x])){r.status='done';r.cur=null;r.end=null}
      push(r);
    }
  });
  ws.on('close',()=>{const r=rooms[where[id]];if(r&&r.pl[id]&&r.pl[id].ws===ws)r.pl[id].ws=null});
});
srv.listen(process.env.PORT||3000,()=>console.log('IPL Auction running on port '+(process.env.PORT||3000)));
