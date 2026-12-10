const http=require('http'),fs=require('fs'),path=require('path'),{WebSocketServer}=require('ws');
const D=require('./players'),PUB=path.join(__dirname,'public'),TEAMS=['CSK','MI','RCB','KKR','DC','SRH','RR','PBKS','GT','LSG'];
const rooms={},where={},MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css'};

const srv=http.createServer((q,s)=>{
  const f=path.join(PUB,q.url.split('?')[0]==='/'?'index.html':q.url.split('?')[0]);
  if(!f.startsWith(PUB))return s.writeHead(403).end();
  fs.readFile(f,(e,d)=>{if(e)return s.writeHead(404).end('Not found');s.writeHead(200,{'Content-Type':MIME[path.extname(f)]||'text/plain'});s.end(d)});
});
const wss=new WebSocketServer({server:srv});

const view=r=>({code:r.code,host:r.host,status:r.status,budget:r.budget,sq:r.sq,timer:r.timer,teams:r.teams,idx:r.idx,cur:r.cur,log:r.log,
  P:Object.values(r.pl).map(p=>({id:p.id,name:p.name,team:p.team})),now:Date.now()});
const push=r=>{r.t=Date.now();const m=JSON.stringify({t:'state',R:view(r)});Object.values(r.pl).forEach(p=>p.ws&&p.ws.readyState===1&&p.ws.send(m))};
const send=(ws,o)=>ws.readyState===1&&ws.send(JSON.stringify(o));
const err=(ws,m)=>send(ws,{t:'err',m});
const mn=r=>r.cur.by?r.cur.bid+.25:D[r.idx].b;
const can=(r,t,a)=>t.pl.length<r.sq&&t.left-a>=.5*(r.sq-t.pl.length-1)-1e-9;
const clean=n=>String(n||'').trim().slice(0,16);

function settle(r){
  const c=r.cur,p=D[r.idx];
  if(c.by){const t=r.teams[c.by];t.left-=c.bid;t.pl.push({i:r.idx,p:c.bid});r.log.unshift(`${p.n} → ${t.team} (${t.name}) ₹${c.bid.toFixed(2)} Cr`)}
  else r.log.unshift(`${p.n} unsold`);
  c.phase='sold';c.next=Date.now()+3000;push(r);
}
function nextPlayer(r){
  r.idx++;
  const full=Object.values(r.teams).every(t=>t.pl.length>=r.sq);
  if(r.idx>=D.length||full){r.status='done';r.cur=null}
  else r.cur={phase:'bid',bid:0,by:null,endsAt:Date.now()+r.timer*1000};
  push(r);
}
setInterval(()=>{
  const n=Date.now();
  for(const [k,r] of Object.entries(rooms)){
    if(n-r.t>3*3600e3){Object.keys(r.pl).forEach(id=>delete where[id]);delete rooms[k];continue}
    if(r.status!=='auction')continue;
    if(r.cur.phase==='bid'&&n>r.cur.endsAt)settle(r);
    else if(r.cur.phase==='sold'&&n>r.cur.next)nextPlayer(r);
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
      r=rooms[code]={code,host:id,status:'lobby',budget:[50,75,100,120,150].includes(+m.budget)?+m.budget:100,sq:+m.sq===22?22:11,
        timer:Math.min(30,Math.max(5,+m.timer||10)),pl:{},teams:{},idx:-1,cur:null,log:[],t:Date.now()};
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
    }else if(m.t==='start'&&r.status==='lobby'&&r.host===id){
      const ps=Object.values(r.pl).filter(p=>p.team);
      if(ps.length<2)return err(ws,'Need at least 2 teams');
      ps.forEach(p=>r.teams[p.id]={name:p.name,team:p.team,left:r.budget,pl:[]});
      r.status='auction';r.idx=0;r.cur={phase:'bid',bid:0,by:null,endsAt:Date.now()+r.timer*1000};push(r);
    }else if(m.t==='bid'&&r.status==='auction'){
      const c=r.cur,t=r.teams[id],a=+m.a;
      if(!t||c.phase!=='bid'||m.i!==r.idx||Date.now()>c.endsAt||c.by===id||!(a>=mn(r)-1e-9)||!can(r,t,a))return;
      c.bid=a;c.by=id;c.endsAt=Date.now()+r.timer*1000;push(r);
    }
  });
  ws.on('close',()=>{const r=rooms[where[id]];if(r&&r.pl[id]&&r.pl[id].ws===ws)r.pl[id].ws=null});
});
srv.listen(process.env.PORT||3000,()=>console.log('IPL Auction running on port '+(process.env.PORT||3000)));
