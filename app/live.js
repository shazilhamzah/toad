/* Toad, connected. Loaded with app.js; does nothing unless the phone serves the page with <html data-live>.
   It turns the server's state into the same lists the demo uses, so all motion and redrawing stay in app.js. */
/* ── Plain words ──
   Older messages came with emojis and bold labels. This takes them out for display only; the stored text stays as it is.
   Code, links and web addresses are never touched, and neither is anything that means something: arrows, check boxes, digits, signs. */
window.toadPlain=(()=>{
const E='(?:(?=\\p{Extended_Pictographic})[\\u{1F170}-\\u{1FAFF}]|\\p{Emoji_Presentation}|(?![0-9#*])\\p{Emoji}\\uFE0F|[\\u23CF\\u23F1\\u23F2\\u23F8-\\u23FA\\u2600\\u2601\\u260E\\u2639\\u263A\\u2696\\u2699\\u26A0\\u2702\\u2708\\u2709\\u270F\\u2764])(?:\\uFE0F|[\\u{1F3FB}-\\u{1F3FF}]|[\\u{E0020}-\\u{E007F}]|\\u200D\\p{Extended_Pictographic})*(?!\\uFE0E)';
const S='[ \\t\\u00a0]*',R=x=>new RegExp(x,'gu'),any=/\p{Extended_Pictographic}|\p{Emoji_Presentation}|\u20E3/u;
const run=R(`${S}(?:\\(\\s*${E}(?:\\s*${E})*\\s*\\)|${E})(?:${S}${E})*${S}`),alone=R(`(^|[\\s(|])(\\*{1,3}|_{1,2})(${S}(?:${E}${S})+)\\2`);
const code=/`[^`\n]+`|\[[^\]\n]*\]\([^)\n]*\)|https?:\/\/[^\s<>]+/g,dot='[\u{1F534}\u{1F7E0}-\u{1F7E4}\u{1F535}\u26AA\u26AB]';
// Signs drawn as emojis become the plain sign
const sign={'➡':'→','⬅':'←','⬆':'↑','⬇':'↓','➕':'+','➖':'−','➗':'÷','💲':'$','🆗':'OK','🅰':'A','🅱':'B','🆎':'AB','🅾':'O','⬜':'☐','🔲':'☐','‼':'!!','⁉':'!?','♾':'∞','🔟':'10'},signs=R(`(?:${Object.keys(sign).join('|')})\\uFE0F?`);
const marks=s=>s.replace(/(?:➖\uFE0F?){3,}/g,'---').replace(signs,x=>sign[x.replace('\uFE0F','')]).replace(/(\d\s*)✖\uFE0F(?=\s*\d)/g,'$1×').replace(/[✔✅]\uFE0F?/g,x=>x==='✔'?x:'✅').replace(/✖\uFE0F/g,'❌')
 .replace(/([↔-↙↩↪⤴⤵])\uFE0F/g,'$1\uFE0E').replace(/([©®™☑♀♂])\uFE0F/g,'$1').replace(/([🔺🔼])(?=\s*[-+−$\d])/gu,'▲').replace(/([🔻🔽])(?=\s*[-+−$\d])/gu,'▼')
 .replace(/([\p{L}\p{N}])[❗❕]\uFE0F?/gu,'$1!').replace(/([\p{L}\p{N}])[❓❔]\uFE0F?/gu,'$1?').replace(/(?:⭐\uFE0F?){2,}/g,x=>'★'.repeat(x.match(/⭐/g).length));
const tick=s=>s.replace(/✅/g,'✓').replace(/❌/g,'✗');
// One stretch of text: a line, a list item or a table cell
function bare(s){if(!any.test(s))return s;let cut0=0,cut1=0;
  s=s.replace(alone,'$1$3').replace(run,(m,i,all)=>{const p=all.slice(0,i),n=all.slice(i+m.length),b=p.replace(/[*_~\s]+$/,''),a=n.replace(/^[*_~\s]+/,''),odd=(p.match(/\*+|~~|_+/g)||[]).length%2;
    // "Backup: ✅" and "React with ✅ to confirm" need theirs
    if(/[:=→]$/.test(b)&&b.length<60&&(!a||/^[.,;)|/]/.test(a))&&R(`✅|❌|⚠|⏳|${dot}`).test(m))return tick(m);
    if(/\b(?:with|tap|press|click|hit|react|type|emoji|is)$/i.test(b)&&(!a||/^(?:[.,;:)!?]|(?:to|for|if|when|or|and|on|below|above)\b)/.test(a)))return m;
    if(!p.trim()){cut0=1;return''}if(!n.trim()){cut1=1;return''}
    if(/[([{“‘«]$|(?:^|\s)["']$/.test(p)||(odd&&/[*_~]$/.test(p))||/^(?:[.,;:!?)\]}”’»…]|["'](?:\s|$))/.test(n)||(odd&&/^[*_~]/.test(n)))return'';
    return/^\s|\s$/.test(m)||/[\p{L}\p{N}]$/u.test(p)&&/^[\p{L}\p{N}]/u.test(n)?' ':''});
  if(cut0)s=s.replace(/^[:–—·|-]+\s+/,'');if(cut1)s=s.replace(/\s+[–—·|-]+$/,'');return s}
const cell=x=>x.replace(/\S.*\S|\S/,m=>bare(m).trim()||tick(m));
function line(l){if(!any.test(l))return l;if(/^\s*\|.*\|\s*$/.test(l))return l.split('|').map(cell).join('|');
  const[,pre,rest]=l.match(/^(\s*(?:>\s?)*\s*(?:#{1,6}\s+|(?:[-*•+]|\d{1,3}[.)])\s+(?:\[[ xX]\]\s+)?)?)(.*)$/),item=/([-*•+]|\d[.)]|\])\s+$/.test(pre);
  // 1️⃣ starts a numbered line, 🔹 a list line
  let b=rest.replace(/([0-9])\uFE0F?\u20E3/g,'\u0003$1').replace(/^([*_]*)((?:\u0003\d)+)[.):]?[ \t]*(?=\S)/,(_,m,d)=>`${m}${d}. `).replace(/[#*]\uFE0F?\u20E3[ \t]*/g,'').replace(/\u0003/g,'');
  if(!item)b=b.replace(/^(?:[🔹🔸🔷🔶]|[▪▫◾◽◼◻]\uFE0F?)\s*(?=\S)/u,'- ');
  const y=bare(b);return y.trim()?pre+y:item&&rest.trim()?pre+tick(b):rest.trim()?null:l}
/* Emojis out. A message that is nothing but emojis stays. */
function clean(src){const s=String(src??'');if(!any.test(s))return s;const keep=[],k=x=>`\u0002${keep.push(x)-1}\u0002`;let on=0;
  let t=s.replace(/[\u0002\u0003]/g,'').split('\n').map(l=>/^\s*```/.test(l)?(on=!on,k(l)):on?k(l):l.replace(code,k)).join('\n');
  // Dots of different colours on lines that follow each other are the information itself
  if(R(`(?:^|\\n)[ \\t>*•-]*(${dot})[^\\n]*\\n[ \\t>*•-]*(?!\\1)${dot}`).test(t))t=t.replace(R(dot),k);
  t=marks(t);
  // Ticks next to crosses or open items tell them apart, so they stay, as plain signs
  if(/✅/.test(t)&&(/❌/.test(t)||/(?:^|\n)[\s>*•\d.-]*(?:☐|⏳|🔄|🔜|🚫)|(?:☐|⏳|🔄|🔜|🚫)[\s*]*(?:\n|$)/u.test(t)))t=tick(t);
  t=t.replace(/([^\s❌][ \t]*)❌(?=[\s*]*(?:\n|$))/g,'$1✗');
  t=t.split('\n').map(line).filter(l=>l!==null).join('\n');
  return(t.trim()?t:s).replace(/\u0002(\d+)\u0002/g,(_,n)=>keep[n]??'')}
/* Labels in bold read as normal words: a whole bold line, or bold words that end in a colon or full stop at the start of a line */
const label=l=>l.replace(/^(\s*)(\*{2,3}|__)(?=\S)([^*\n]+?)\2(:?)\s*$/,'$1$3$4').replace(/^(\s*)(\*{1,3}|_{1,2})(?=\S)([^*\n]{1,80}?)(\s*[:：.!?])\s*\2(?=\s|$)/,'$1$3$4').replace(/`[^`\n]+`|(^|[\s(])\*\*(?=\S)([^*\n]{1,80}?[:：])\s*\*\*(?=\s|$)/g,(m,a,b)=>b?a+b:m).replace(/^(\s*)(\*{2,3}|__)(?=\S)([^*\n]{1,80}?)\2(?=\s*[:：]|\s+[–—-]\s)/,'$1$3');
const title=l=>{const m=l.match(/^\s*(\*{2,3}|__)(?=\S)([^*\n]{1,60}?)\1(:?)\s*$/);return m&&!/[.!?…]$/.test(m[2])};
/* The first line in plain words, for rows and other one-line places */
const one=src=>{const l=clean(src).split('\n').find(l=>/[^\s`*_#>|-]/.test(l))||'';return l.replace(/^\s*(?:>\s?)*(?:#{1,6}\s+|[-*•]\s+)?/,'').replace(/\[([^\]]+)\]\(https?:[^)]*\)/g,'$1').replace(/(\*{1,3}|__|~~)(?=\S)(.+?)\1/g,'$2').replace(/`([^`]+)`/g,'$1').trim()};
return{clean,label,title,one}})();

/* The same number as in app.js and sw.js. On a slow connection the worker can pair this file with an app.js from before an update.
   Then the saved copies go and everything is loaded again, once. */
{const SHELL=11,again=()=>{try{if(Date.now()-sessionStorage.getItem('toad-again')<3e4)return 0;sessionStorage.setItem('toad-again',Date.now())}catch{return 0}(window.caches?caches.keys().then(l=>Promise.all(l.map(k=>caches.delete(k)))):Promise.resolve()).catch(()=>{}).then(()=>location.reload());return 1};
window.toadLive=c=>{if(c.shell!==SHELL&&again())throw Error('Loading again');
const{$,q,qa,esc,ic,btn,sq,sw,segs,sec,row,thumb,stepList,letter,form,jobCard,head,page,put,still,push,sheet,hide,home,go,menu,toast,hop,grow,sync,file,drawer,Toad,A,S,tasks,arts,logs,shut,task,artOf,stack}=c;
shut.done=0;
/* Channels. The phone calls the main chat '' and a channel '3'; app.js calls the main chat 'all'. */
const K=x=>x==null||x===''?'all':String(x),wire=id=>id==='all'?'':id,chanName=id=>id==='all'?'the main chat':cut(c.chan(id)?.name,28),place=t=>t.ch!=='all'&&c.chan(t.ch)?`, in ${c.chan(t.ch).name}`:'';
// What starts on the Tasks or Make tab belongs to the main chat
const here=()=>c.tab==='chat'?c.ch:'all';
const{clean,label,title,one:one0}=window.toadPlain;
let st=null,etag='',signed=false,offline=0,timer=0,flying=null,seen=null,out=[],own=0,deciding=new Set(),gone=new Set(),starting=new Set();
const alias=new Map(),sent=new Map(),mine1=new Set(); // tasks started or put back here
/* What was worked out from a text is kept while signed in: the oldest goes first, and nothing stays after signing out */
const memos=[],memo=(f,max)=>{const M=new Map();let n=0;memos.push(()=>{M.clear();n=0});return s=>{s=String(s??'');let h=M.get(s);if(h!==undefined)return h;h=f(s);
  if(signed){M.set(s,h);n+=s.length+h.length;while(n>max||M.size>500){const[k,v]=M.entries().next().value;M.delete(k);n-=k.length+v.length}}return h}};
const one=memo(one0,2e5);
/* The frame loop may be asleep: whatever it draws from has changed */
const wake=()=>c.wake?.();
/* Something was changed on the phone: an answer that was asked for before that is out of date */
let edits=0;const bump=()=>{edits++;etag=''};

/* ── Drawing: only what changed, and not in the middle of a move ──
   refresh() draws everything at once: for what the user does, approvals, calls, errors and signing in or out.
   later() is for other news. It waits while something moves or a finger is down, at most half a second, then draws one part at a time. */
const T0=()=>performance.now(),PART={all:()=>c.refresh(),chrome:()=>c.chrome(),log:()=>c.drawLog(),tasks:()=>c.drawTasks(),make:()=>drawMake(1),screens:()=>stack.forEach(s=>s.draw()),sheet:()=>{if(c.sheetFn)c.drawSheet()}};
let todo=[],due=0,tock=0,fingers=0,touchAt=-1e4,rollAt=-1e4;
const refresh=()=>{todo=[];c.refresh()};
function later(...p){if(!c.sheetFn)p=p.filter(x=>x!=='sheet');if(p.includes('tasks')&&!c.drawTasks||p.includes('sheet')&&!c.drawSheet)p=['all'];if(!todo.length)due=T0()+500;
  const top=c.sheetFn?'sheet':stack.length?'screens':{chat:'log',tasks:'tasks',make:'make'}[c.tab];todo=[...new Set([...todo,...p])].sort((a,b)=>(b===top)-(a===top));flush()}
function flush(){clearTimeout(tock);if(!todo.length)return;if(T0()<due&&!document.hidden&&!calm()){tock=setTimeout(flush,40);return}
  const f=todo.shift();if(todo.length)tock=setTimeout(flush);PART[f]()}
/* c.moving: something is on its way. Without it, the time a move takes after a touch. */
const calm=()=>{const n=T0();return!(fingers&&n-touchAt<4e3)&&n-rollAt>200&&!(c.moving??n-touchAt<420)};
for(const e of['touchstart','touchend','touchcancel'])addEventListener(e,e=>{fingers=e.touches.length;touchAt=T0()},{passive:true,capture:true});
addEventListener('pointerdown',()=>touchAt=T0(),{passive:true,capture:true});
// A scroll counts when it starts from a touch, and for as long as it rolls on
document.addEventListener('scroll',()=>{const n=T0();if(n-touchAt<1e3||n-rollAt<200)rollAt=n},{passive:true,capture:true});

/* ── Talking to the phone ── */
async function api(path,body,ms=30000){
  let r;try{r=await fetch('/api/'+path,{method:body?'POST':'GET',cache:'no-store',credentials:'same-origin',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(ms)})}
  catch{throw Object.assign(Error('Can’t reach your Redmi.'),{net:1})}
  const d=await r.json().catch(()=>({}));
  if(r.status===401&&!/^(login|setup)$/.test(path))gate('in');
  if(!r.ok||d.ok===false)throw Object.assign(Error(d.error||'That didn’t work.'),{status:r.status,retry:+d.retry_after||0});
  return d}
const sorry=e=>{if(e.status!==401)toast(e.message)};
let quiet=0; // 1 while nobody asked for this poll: only the clock did
async function poll(bg){
  clearTimeout(timer);if(!signed||document.hidden)return;if(flying){if(!bg)quiet=0;return flying}quiet=bg?1:0;
  flying=(async()=>{try{
    for(let n=0;;n++){const v=edits,r=await fetch('/api/state',{cache:'no-store',credentials:'same-origin',headers:etag?{'If-None-Match':etag}:{},signal:AbortSignal.timeout(20000)});
    if(r.status===401){gate('in');return}if(v!==edits&&n<4)continue;
    if(r.status!==304){if(!r.ok)throw 0;const d=await r.json();if(!d.ok)throw 0;if(!signed)return;etag=r.headers.get('ETag')||'';take(d)}else if(st&&today()!==built){build();refresh()}break}
    if(mark())later('chrome');
    if(offline){offline=0;pill()}
  }catch{if(++offline>1)pill()}finally{flying=null;
    if(signed)timer=setTimeout(()=>poll(1),offline?6000:out.some(o=>!o.bad)||st?.busy?700:st?.tasks?.some(t=>/^(running|queued)$/.test(t.status))||deciding.size||st?.approvals?.some(a=>a.status==='executing')?2000:6000)}})();
  return flying}
document.addEventListener('visibilitychange',()=>{if(!document.hidden){poll();tidy();if(Date.now()-bellAt>36e5)bells()}else if(signed)fetch('/api/away',{method:'POST',body:'{}',headers:{'Content-Type':'application/json'},credentials:'same-origin',keepalive:true}).catch(()=>{})});
addEventListener('online',()=>poll());

/* News that says the same keeps the old objects, so what was made from them can be kept too */
const same=(a,b)=>{if(a===b||!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return a===b?a:b;
  if(Array.isArray(b)){const by=new Map();for(const x of a)if(x?.id!=null)by.set(x.id,x);let eq=a.length===b.length;for(let i=0;i<b.length;i++){const x=b[i];b[i]=same(x?.id!=null?by.get(x.id):a[i],x);if(b[i]!==a[i])eq=false}return eq?a:b}
  const K=Object.keys(b);let eq=K.length===Object.keys(a).length;for(const k of K){b[k]=same(a[k],b[k]);if(b[k]!==a[k]||!(k in a))eq=false}return eq?a:b};
function take(d){const old=st,bg=quiet;
  if(old&&d.health&&!d.health.bridge){d.uni=d.uni?.length?d.uni:old.uni;d.messages=d.messages?.length?d.messages:old.messages;d.approvals=d.approvals?.length?d.approvals:old.approvals;for(const k of['channels','channel_ideas','permissions'])if(!d[k]?.length)d[k]=old[k];d.memory=d.memory?.models?.length?d.memory:old.memory}
  if(old&&d.health&&!d.health.agent&&!d.tasks?.length)d.tasks=old.tasks;
  for(const k of['messages','tasks','approvals','files','todos','suggestions','uni','channels','channel_ideas','permissions'])d[k]=Array.isArray(d[k])?d[k]:[];
  d.memory=d.memory||{};for(const k of['rules','reminders','skills','models'])d.memory[k]=Array.isArray(d.memory[k])?d.memory[k]:[];
  st=d=same(old,d);const all=!old||today()!==built,news=(...k)=>all||k.some(k=>d[k]!==old[k]);
  if(news('messages','tasks','approvals','files','todos','suggestions','busy','busy_main','channels'))build();
  const now={need:new Set(tasks.filter(t=>t.st==='need').map(t=>t.id)),done:new Set(tasks.filter(t=>t.st==='done').map(t=>t.id)),msg:Math.max(0,...d.messages.filter(m=>m.role!=='user'&&(!isCall(m)||m.title==='Call, afterwards')).map(m=>+m.id||0)),job:new Set(d.tasks.map(t=>'g'+t.id)),uni:new Set(d.uni.map(u=>u.id)),list:new Set(d.todos.map(t=>t.id)),read:!!seen?.read||d.todos.length>0};
  // Whatever waits for a yes or an answer is drawn at once, and so is news that was asked for
  if(d===old&&!all);else if(all||!bg||news('approvals','health')||!seen||now.need.size!==seen.need.size||[...now.need].some(i=>!seen.need.has(i)))refresh();
  else later('chrome','screens','sheet',...news('messages','tasks','files','busy','busy_main','channels')?['log']:[],...news('tasks','suggestions','todos','todos_error','uni','channels','memory')?['tasks']:[],...news('files')?['make']:[]);
  pill();if(begin!=null)older(60);
  if(seen){const n=[...now.need].find(i=>!seen.need.has(i)),f=[...now.done].find(i=>!seen.done.has(i)&&task(i)?.kind==='job'),off=c.tab!=='chat'||stack.length,away=off||n&&task(n).ch!==c.ch;
    if(f){hop();if(off||task(f).ch!==c.ch)toast(`Done: ${task(f).title}`,'View',()=>A.task(f))}
    else if(n){if(away)toast('Toad needs you','View',()=>A.task(n))}
    else if(fresh(now)){}
    else if(now.msg>seen.msg){
      const m=d.messages.findLast(m=>m.role!=='user'&&+m.id>seen.msg&&(!isCall(m)||m.title==='Call, afterwards')&&(off||K(m.ch)!==c.ch)),w=m&&(c.chan(K(m.ch))?K(m.ch):'all');
      if(m)toast(`${m.kind==='notice'?'New message':'Toad replied'}${w===c.ch?'':` in ${chanName(w)}`}`,'View',()=>A.chan(w))}}
  seen=now}

/* A task that came from somewhere else: Discord, an email, a call, Google Tasks. Not one just started here. */
function fresh(now){if(starting.size||gone.size)return;
  const u=st.uni.filter(u=>!seen.uni.has(u.id)),g=new Set(st.uni.map(u=>u.google_id)),j=st.tasks.filter(t=>!seen.job.has('g'+t.id)&&!mine1.has('g'+t.id)&&/^(queued|running)$/.test(t.status)),l=seen.read?st.todos.filter(t=>t.id&&!seen.list.has(t.id)&&!g.has(t.id)&&!mine1.has(t.id)):[],n=u.length+j.length+l.length;
  if(!n)return;if(n>1)toast(`${n} new tasks`,'View',()=>toTasks());
  else toast(`New task: ${cut(u[0]?.title||first(j[0]?.goal)||l[0]?.title,60)}`,'View',()=>u[0]?uniOpen(u[0].id):A.task(j[0]?'g'+j[0].id:'d'+l[0].id));return 1}

/* ── Channels ── */
const toTasks=(v='All')=>{drawer(false);hide();home();c.tf.v=v;c.tf.q=null;go('tasks');c.drawTasks()};
/* The list follows the phone, newest activity first. While the side menu is in use the rows stay where they are, so none slips under a finger or a pointer. */
const inMenu=()=>c.dopen||innerWidth>=960&&($('drawer').matches(':hover')||!!q(':focus-visible',$('drawer')));
for(const e of['pointerleave','focusout'])$('drawer').addEventListener(e,()=>setTimeout(()=>{if(!signed||!st||innerWidth<960||inMenu())return;const ids=()=>c.chans.map(x=>x.id).join(),was=ids();channels();if(ids()!==was)c.chrome()}));
function channels(){const L=st.channels.map(x=>({id:String(x.id),name:String(x.name||'Channel'),about:String(x.about||''),icon:'hash'}));
  if(inMenu()){const at=new Map(c.chans.map((x,i)=>[x.id,i]));L.sort((a,b)=>(at.get(a.id)??99)-(at.get(b.id)??99))}
  c.chans.splice(1,1e3,...L);homeless();if(!c.chan(c.ch)){c.enter('all');toast('That channel was archived')}}
/* A message that failed in a channel that is archived now waits in the main chat, or nobody would see it. It goes back with the channel. */
const homeless=()=>{for(const o of out)if(o.bad){const h=o.home||o.ch;if(c.chan(h)){o.ch=h;o.home=''}else{o.home=h;o.ch='all'}}};
const busyIn=id=>out.some(o=>!o.bad&&o.ch===id)||!!st&&!!(id==='all'?st.busy_main||st.busy&&!st.channels.some(x=>x.busy):st.channels.find(x=>String(x.id)===id)?.busy);
/* Unread: the last answer seen in each chat, kept on this device. What is there the first time counts as seen. */
let read=null,settled=0;/* 1 once it is known which chat the app opens with: until then none is on screen */const lastIn=id=>{let n=0;for(const m of st?.messages||[])if(m.role!=='user'&&K(m.ch)===id&&+m.id>n)n=+m.id;return n};
function mark(){if(!signed||!st)return 0;const top=Math.max(0,...st.messages.map(m=>+m.id||0));let ch=0;
  if(!read){try{read=JSON.parse(localStorage.getItem('toad-read'))}catch{}if(!read||typeof read!=='object'||Array.isArray(read)){read={};for(const x of c.chans)read[x.id]=lastIn(x.id);ch=1}}
  // Everything was deleted, and the phone counts from the start again
  if(top)for(const k in read)if(read[k]>top){read[k]=0;ch=1}
  if(settled&&c.tab==='chat'&&!stack.length&&!document.hidden){const n=lastIn(c.ch);if(n>(read[c.ch]||0)){read[c.ch]=n;ch=1}}
  if(ch)try{localStorage.setItem('toad-read',JSON.stringify(read))}catch{}return ch}
const isNew=id=>id!==c.ch&&!!read&&lastIn(id)>(read[id]||0),unread=()=>{mark();return c.chans.some(x=>isNew(x.id))};
/* Another chat is on screen now: it opens with its own last messages */
function entered(){begin='';full=[];clearTimeout(otick);if(signed){chat();if(begin)older(600);store()}}
// So that a reload comes back to the same chat with the same half-written messages. Gone when the app closes or you sign out.
// When the phone ends the session by itself they wait in memory (kept), for signing in again.
let kept=null;const place1=()=>{const d={};for(const x of[...c.drafts.keys(),c.ch]){const t=c.draft(x).t;if(t)d[x]=t}return{ch:c.ch,d}};
function store(){try{sessionStorage.setItem('toad-place',JSON.stringify(place1()))}catch{}}
function restore(){try{const p=kept||JSON.parse(sessionStorage.getItem('toad-place'));kept=null;if(!p)return;for(const k in p.d)if(!c.draft(k).t)c.setDraft(k,{t:String(p.d[k]),a:c.draft(k).a});if(p.ch&&c.chan(p.ch))c.enter(p.ch);refresh()}catch{}}
addEventListener('pagehide',()=>{if(signed)store()});document.addEventListener('visibilitychange',()=>{if(document.hidden&&signed)store()});
function added(x){bump();if(!st.channels.some(y=>String(y.id)===String(x.id)))st.channels=[x,...st.channels];build()}
async function newChan(name,about=''){name=name.replace(/\s+/g,' ').trim();const old=c.chans.find((x,i)=>i&&x.name.toLowerCase()===name.toLowerCase());if(old){A.chan(old.id);toast('You already have this channel');return}
  const r=await api('channels',{name,about}),id=String(r.id);st.channel_ideas=st.channel_ideas.filter(x=>x.name!==name);added({id,name,about,busy:false,last_at:''});A.chan(id);poll()}
const addChan=name=>once('newchan',()=>newChan(name));
/* The form stays as it was typed until the phone has taken it */
const sendForm=(f,go)=>{const b=q('.acts button',f);if(b.disabled)return;b.disabled=true;go().catch(e=>{b.disabled=false;sorry(e)})};
const archive=id=>once('ar'+id,async()=>{const x=st.channels.find(x=>String(x.id)===id);if(!x)return;const was=c.ch===id;hide();if(was)A.chan('all');
  try{await api('channels/'+id,{archived:true})}catch(e){if(was&&c.ch==='all')A.chan(id);throw e}bump();
  st.channels=st.channels.filter(y=>String(y.id)!==id);build();refresh();poll();
  toast(`${cut(x.name,28)} archived`,'Undo',()=>once('ar'+id,async()=>{await api('channels/'+id,{archived:false});added(x);if(was)A.chan(id);refresh();poll()}),7000)});

/* ── State to lists ── */
const ms=s=>Date.parse(s)||0,day=d=>new Date(d).toDateString();
const hm=d=>{const x=new Date(d),z=n=>String(n).padStart(2,'0');return isNaN(x)?String(x):z(x.getHours())+':'+z(x.getMinutes())};
// Names of days are kept until the day or the time zone changes
let built='',E=new WeakMap(),J=new WeakMap(),days=new WeakMap();const today=()=>new Date().toDateString()+new Date().getTimezoneOffset();
const dayName=(d,long)=>{const n=Date.now(),x=new Date(d);return day(d)===day(n)?'Today':day(d)===day(n-864e5)?'Yesterday':day(d)===day(n+864e5)?'Tomorrow':n-d<6*864e5&&d<n?x.toLocaleDateString('en-GB',{weekday:'long'}):x.toLocaleDateString('en-GB',{weekday:long?'long':undefined,day:'numeric',month:'short',year:x.getFullYear()===new Date().getFullYear()?undefined:'numeric'})};
const low=d=>/^(Today|Yesterday|Tomorrow)$/.test(d)?d.toLowerCase():d;
const cut=(s,n)=>{s=String(s??'').trim();return s.length>n?s.slice(0,n-1).trimEnd()+'…':s};
const first=s=>cut(String(s??'').trim().split('\n')[0],110),lead=s=>cut(one(s),110);
const fids=new Map();let fn=0;
const ext=n=>(/\.([a-z0-9]+)$/i.exec(n)||[])[1]?.toLowerCase()||'';
const nice=n=>{const s=String(n).replace(/^\d{12,14}-/,'').replace(/\.[a-z0-9]+$/i,'').replace(/[_-]+/g,' ').trim();return s?s[0].toUpperCase()+s.slice(1):String(n)};
const type=n=>({md:'Document',txt:'Document',html:'Web page',csv:'Sheet',xlsx:'Sheet',xls:'Sheet',pdf:'PDF',docx:'Word document',pptx:'Slides',json:'Data',ics:'Calendar',png:'Picture',jpg:'Picture',jpeg:'Picture',webp:'Picture',heic:'Picture'})[ext(n)]||'File';
const ghost=n=>`<h1>${esc(cut(nice(n),60))}</h1><p class="by">${esc(type(n))}</p><div class="ghost"><i></i><i></i><i></i><i></i></div>`;
function fileOf(f){if(!f?.name)return null;const k=f.dir+'/'+f.name;let id=fids.get(k);if(!id)fids.set(k,id=++fn);let a=artOf(id);
  if(!a){const n=nice(f.name);a={id,dir:String(f.dir||''),file:String(f.name),name:n,type:type(f.name),color:'',big:0,at:0,when:'',html:ghost(f.name)};arts.push(a)}
  if(f.at){Object.assign(a,{edit:f.editable,pin:f.pinned,vers:f.versions||0,src:f.sources||[]});const at=ms(f.at);if(a.at!==at||a.dk!==built){a.at=at;a.dk=built;a.when=`${dayName(at)} ${hm(at)}`}a.size=f.size;a.listed=1}return a}
const from={uploads:'From you',inbox:'From email',uni:'University'};
const say={send_email:['Send this email?','Send','Don’t send','Sending','Sent','Not sent'],create_event:['Add this to your calendar?','Add it','Don’t add','Adding','Added','Not added'],create_batch_tasks:['Add these to your list?','Add them','Cancel','Adding','Added','Not added'],memory_update:['Save this to memory?','Save','Don’t save','Saving','Saved','Not saved'],budget_change:['Change your budget?','Yes, change it','Don’t change it','Saving','Saved','Not changed'],run_backup:['Run a backup?','Run it','Don’t run it','Starting','Started','Not started']};
// Allowed without asking, and still being checked: nothing for you to do
const alone=a=>!!a.auto&&a.status==='pending'&&a.check?.verdict==='checking'&&!deciding.has(a.id),waits=a=>a.status==='pending'&&!alone(a);
const words=a=>say[a.action_type]||[a.title||'Do this?','Approve','Cancel','Working on it','Done','Cancelled'];
const aState=a=>{const w=words(a),s=deciding.has(a.id)&&a.status==='pending'?'executing':a.status;return alone(a)?'Checking it first':s==='executing'?w[3]:s==='approved'?w[4]+(a.auto||a.check?.auto?' without asking':''):s==='failed'?'Not confirmed. Check if it happened':s==='cancelled'?w[5]:'Waiting for you'};
const job=t=>{const steps=(t.steps||[]).map(s=>[one(s.note)||String(s.tool||'Working'),s.status==='ok'?'ok':s.status==='running'?'run':'halt']),x=t.status;
    return{id:'g'+t.id,kind:'job',t,at:ms(t.created_at),fin:ms(t.updated_at)||ms(t.created_at),st:/^(waiting|paused)$/.test(x)?'need':/^(running|queued)$/.test(x)?'run':x==='done'?'done':'stop',title:first(t.goal)||'Task',steps,plan:[1,1,1],
      ln:x==='waiting'?lead(t.question)||'Needs your answer':x==='paused'?`Paused${t.question?` · ${lead(t.question)}`:''}`:x==='queued'?'Waiting for its turn':x==='running'?steps.at(-1)?.[0]||'Starting':x==='done'?`Finished ${low(dayName(ms(t.updated_at)))} ${hm(ms(t.updated_at))}`:x==='stopped'?'Stopped':`Didn’t finish${t.question||t.result?` · ${lead(t.question||t.result)}`:''}`}};
const jobOf=t=>{let j=J.get(t);if(!j)J.set(t,j=job(t));return j};
function build(){
  if(built!==today()){built=today();E=new WeakMap();J=new WeakMap();days=new WeakMap()}
  channels();arts.forEach(a=>a.listed=0);st.files.forEach(fileOf);
  // `lost`: its channel is archived. It is still in Tasks, and in the main chat while it needs you or is running.
  const T=[],at1=(t,x)=>{const id=K(x),ok=!!c.chan(id);t.ch=ok?id:'all';t.lost=!ok;return t};
  for(const a of st.approvals){const busy=deciding.has(a.id)&&a.status==='pending',s=busy?'executing':a.status;
    T.push(at1({id:'a'+a.id,kind:'ok',a,at:ms(a.created_at),fin:ms(a.created_at),st:alone(a)?'run':s==='pending'?'need':s==='executing'?'run':s==='approved'?'done':'stop',title:a.action_type==='send_email'?`Email: ${first(a.payload?.subject)||first(a.title)}`:first(a.title)||'Confirm this',steps:[],plan:[1,1],ln:aState(a)},a.ch))}
  for(const t of st.tasks)T.push(at1(jobOf(t),t.ch));
  for(const s of st.suggestions)T.push({id:'s'+s.id,kind:'sug',s,ch:'all',at:ms(s.created_at),fin:ms(s.settled_at||s.updated_at||s.created_at),st:{later:'later',settled:'done'}[s.status]||'sug',steps:[],title:one(s.title),note:clean(s.why),ln:s.status==='settled'?lead(s.settled_why)||'No longer needed':lead(s.why)||'Suggested'});
  st.todos.forEach((t,i)=>{const d=/^\d{4}-\d\d-\d\d/.test(t.due||'')?new Date(t.due.slice(0,10)+'T00:00'):null,late=d&&d<new Date(new Date().toDateString());
    T.push({id:'d'+(t.id||i),tid:t.id,kind:'list',ch:'all',at:0,st:'todo',steps:[],title:String(t.title||''),notes:String(t.notes||''),dueAt:d?+d:9e15,due:d?esc(dayName(+d)):'',ln:first(t.notes)||(late?'Overdue':'Google Tasks')})});
  T.sort((a,b)=>a.kind==='list'&&b.kind==='list'?a.dueAt-b.dueAt:b.at-a.at);
  tasks.splice(0,tasks.length,...T);
  chat()}
// Your side of a saved call is shown exactly as you said it
const held1=new Map(),lines1=new WeakMap(); // the names of the words shown during a call, for the saved ones
function callLines(m){const h=held1.get(m.id)||[],e=lines1.get(m);if(e?.h===h.length)return e.l;let i=0;
  const l=String(m.text??'').split(/\n(?=(?:You|Toad): )/).filter(x=>/^(You|Toad): /.test(x)).map(x=>({n:h[i]||`m${m.id}.${i}`,at:ms(m.at)+i++/1e3,k:x[0]==='Y'?'me':'it',t:x.replace(/^(You|Toad): /,''),files:[],keep:1}));lines1.set(m,{h:h.length,l});return l}
const isCall=m=>m.kind==='notice'&&/^Call\b/.test(m.title||''),spoken=s=>String(s).split(/\n(?=(?:You|Toad): )/).map(l=>/^You: /.test(l)?`<p>${esc(l).replace(/\n/g,'<br>')}</p>`:soft(l)).join('');
const tag=/\s*\[Attachments: ([^\]]*)\]\s*$/;
/* One message of the phone, as the chat shows it. The same message gives the same object, and msg() keeps its HTML. */
function entry(m){const id=String(m.id),f=(m.files||[]).map(fileOf).filter(Boolean).map(a=>a.id),n=alias.get(id)||'m'+m.id,key=[n,sent.get(id)||'',...f].join('|');let e=E.get(m);if(e?.key===key)return e;
  const t=String(m.text??''),g=t.match(tag);e={key,n,at:ms(m.at),k:m.role==='user'?'me':m.kind==='notice'?'note':'it',title:m.title,t:t.replace(tag,''),f:m.role==='user'&&!f.length?(g?g[1]:sent.get(id)||''):'',files:f,keep:!f.length};E.set(m,e);return e}
/* A long chat opens with its last messages. older() adds the rest above them, a few at a time.
   begin: the first message shown, '' before the first load, null once all are there. */
const FIRST=24,MORE=16;let begin='',full=[],otick=0,restY=-1,askAt=-1e4;
const mark0=i=>{while(i<full.length&&!/^m/.test(full[i].n))i++;return full[i]?.n??null};
function shownOf(){if(begin===''&&full.length)begin=full.length>FIRST*1.5&&st?.messages.length?mark0(full.length-FIRST):null;if(!begin)return full;
  let i=full.findIndex(m=>m.n===begin);if(i>0&&full[i-1].k==='time')i--;if(i>0)return full.slice(i);begin=null;return full}
const older=ms=>{clearTimeout(otick);otick=setTimeout(more1,ms)};
/* Safari does not hold the place when something is added above, so this does. Only while the chat is at rest: no finger, no rolling, nothing moving. */
function more1(){if(begin==null||!signed)return;const l=$('log'),L=l.firstElementChild,y=l.scrollTop,end=l.scrollHeight-l.clientHeight-y,rest=y===restY;restY=y;
  if(todo.length||!calm()||!rest||y<0||T0()-askAt<700||(end>=4&&end<160)){older(90);return}
  const i=full.findIndex(m=>m.n===begin),e=L.firstElementChild,was=e?.offsetTop||0;const b=i>MORE?mark0(i-MORE):null;begin=b===begin?null:b;logs[c.ch]=shownOf();c.drawLog();
  for(let x=L.firstElementChild;x&&x!==e;x=x.nextElementSibling){x.classList.remove('new');if(c.calm?.matches)x.getAnimations().forEach(a=>a.cancel())}
  if(end>=160&&e)l.scrollTop=y+e.offsetTop-was;restY=l.scrollTop;older(30)}
function chat(){
  // Only the chat on screen is put together. Another one is, when it is opened.
  const me=c.ch,L=[],all=st?.messages||[],M=all.filter(m=>K(m.ch)===me);
  // A message we sent is done once the server lists it, or once it got there and its channel is archived: then it is never listed
  out=out.filter(o=>!(o.got&&st&&!c.chan(o.ch))&&!all.some(m=>m.role==='user'&&(o.id!=null?String(m.id)===String(o.id):K(m.ch)===o.ch&&!alias.has(String(m.id))&&String(m.text??'').replace(tag,'')===o.text&&ms(m.at)>=o.at-5000)&&(alias.set(String(m.id),o.n),o.files.length&&sent.set(String(m.id),o.files.join(', ')),1)));
  // A finished call is saved as one record and shown as the messages it was. They take the place of the words shown during the call
  for(const m of M)if(!isCall(m))L.push(entry(m));else{const x=talks.find(x=>x.end&&!x.id&&ms(m.at)>x.end-4000);if(x){x.id=m.id;held1.set(m.id,x.log.map(l=>l.n))}L.push(...callLines(m))}
  talks=talks.filter(x=>!x.id);
  const t0=L[0]?.at||0;
  for(const t of tasks)if(t.kind!=='list'&&t.kind!=='sug'&&t.ch===me&&(!t.lost||t.st==='need'||t.st==='run')&&(t.st==='need'||t.at>=t0))L.push({n:'t'+t.id,at:t.kind==='job'&&t.st==='need'?t.fin:t.at,k:'task',id:t.id});
  if(me==='all')for(const x of talks)L.push(...x.log);
  // What is being sent goes last, whatever the two clocks say
  const end=Math.max(0,...L.map(m=>m.at));for(const o of out)if(o.ch===me)L.push({n:o.n,at:o.bad?o.at:Math.max(o.at,end),k:'me',t:o.text,files:o.files.map(n=>({id:0,name:nice(n),type:type(n),color:'',html:ghost(n)})),bad:o.bad,o:o.n});
  L.sort((a,b)=>a.at-b.at);
  const dayOf=m=>{let x=days.get(m);if(!x||x.at!==m.at)days.set(m,x={at:m.at,d:day(m.at)});return x};
  const R=[];let p=0,pd='';for(const m of L){const x=m.at?dayOf(m):0;if(x&&(m.at-p>36e5||x.d!==pd))R.push(x.s||={n:'s'+m.n,k:'time',t:`${dayName(m.at,1)} ${hm(m.at)}`});if(x){p=m.at;pd=x.d}R.push(m)}
  const wait=busyIn(me);c.busy=wait?me:'';
  if(wait)R.push({n:'think',k:'think',t:'Thinking',...out.some(o=>o.ch===me&&!o.bad&&!o.got)?{}:{seen:1}});else if(M.length)R.push({n:'foot',k:'foot'});
  if(!R.length&&st)R.push({n:'hello',k:'note',t:me==='all'?'Nothing here yet. Ask me anything, or give me something to do.':`This is ${c.chan(me).name}. What we talk about here stays in this channel. I still know everything about you that I know in the main chat.`,files:[]});
  full=R;logs[me]=shownOf();wake()}

/* ── Markdown: escaped first, then a small safe set of tags is added ── */
function inline(s){const keep=[],k=h=>`\u0001${keep.push(h)-1}\u0001`;
  const a=(u,t)=>k(`<a href="${u}" target="_blank" rel="noopener noreferrer">${t}</a>`);
  s=s.replace(/`([^`\n]+)`/g,(_,x)=>k(`<code>${x}</code>`))
   .replace(/\[([^\]\n]+)\]\((?:&#60;)?(https?:\/\/[^\s()]+(?:\([^\s()]*\)[^\s()]*)*?)(?:&#62;)?\)/g,(_,t,u)=>a(u,t))
   .replace(/https?:\/\/[^\s\u0001]+/g,u=>{const m=u.match(/^(.*?)((?:&#(?:60|62|34|39);|[.,;:!?)\]*_])*)$/);return m[1]?a(m[1],m[1].replace(/^https?:\/\/(www\.)?/,'').replace(/\/$/,''))+m[2]:u})
   .replace(/\*\*(?=\S)([^\n]+?)\*\*/g,'<b>$1</b>').replace(/(^|[^\w*])\*(?=[^\s*])([^*\n]+?)\*(?![\w*])/g,'$1<em>$2</em>').replace(/(^|[^\w])__?(?=[^\s_])([^_\n]+?)__?(?!\w)/g,'$1<em>$2</em>').replace(/~~([^~\n]+)~~/g,'<s>$1</s>');
  for(let i=0;i<3;i++)s=s.replace(/\u0001(\d+)\u0001/g,(_,n)=>keep[n]??'');return s}
/* soft: Toad's own words in the chat. No emojis, and headings and labels read as plain lines. Files and everything else stay as written. */
const soft=memo(s=>md(clean(s),1),15e5);
function md(src,plain){const L=esc(String(src??'').replace(/[\u0000-\u0008]/g,'').replace(/\r\n?/g,'\n')).split('\n'),H=[],P=plain?label:x=>x;let i=0;
  const item=/^(\s*)(?:([-*•])|(\d{1,3})[.)])\s+(.*)$/,stop=l=>!l.trim()||/^\s*```/.test(l)||/^#{1,6}\s/.test(l)||item.test(l)||/^\s*&#62;/.test(l)||/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)||/^\s*\|.*\|\s*$/.test(l);
  while(i<L.length){const l=L[i];let m;
    if(!l.trim()){i++;continue}
    if(/^\s*```/.test(l)){const b=[];i++;while(i<L.length&&!/^\s*```/.test(L[i]))b.push(L[i++]);i++;H.push(`<pre>${b.join('\n')}</pre>`);continue}
    if(m=l.match(/^(#{1,6})\s+(.*?)\s*#*$/)){const h=m[1].length>1?2:1;H.push(plain?`<p class="lb">${inline(label(m[2]))}</p>`:`<h${h}>${inline(m[2])}</h${h}>`);i++;continue}
    if(plain&&title(l)&&L.slice(i+1).some(x=>x.trim())){H.push(`<p class="lb">${inline(label(l).trim())}</p>`);i++;continue}
    if(/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)){H.push('<hr>');i++;continue}
    if(/^\s*\|.*\|\s*$/.test(l)&&/^\s*\|[\s:|-]+\|\s*$/.test(L[i+1]||'')){const cells=x=>x.trim().slice(1,-1).split('|').map(y=>inline(P(y.trim()))),R=[`<tr>${cells(l).map(x=>`<th>${x}</th>`).join('')}</tr>`];i+=2;while(i<L.length&&/^\s*\|.*\|\s*$/.test(L[i]))R.push(`<tr>${cells(L[i++]).map(x=>`<td>${x}</td>`).join('')}</tr>`);H.push(`<div class="tw"><table>${R.join('')}</table></div>`);continue}
    if(m=l.match(item)){const o=!m[2],b=[],start=m[3];while(i<L.length){const x=L[i].match(item);if(x&&(!x[2]===o||x[1].length>1)){b.push([Math.min(3,Math.floor(x[1].length/2)),x[4],x[3]]);i++}else if(b.length&&/^\s{2,}\S/.test(L[i])&&!x){b.at(-1)[1]+='\n'+L[i++].trim()}else break}
      H.push(`<${o?'ol':'ul'}>${b.map(x=>`<li${x[0]?` class="in${x[0]}"`:''}><span class="mk">${o&&x[2]?x[2]+'.':''}</span><span>${inline(P(x[1]).replace(/^\[( |x)\]\s/i,(_,y)=>y===' '?'☐ ':'☑ ')).replace(/\n/g,'<br>')}</span></li>`).join('')}</${o?'ol':'ul'}>`);continue}
    if(/^\s*&#62;/.test(l)){const b=[];while(i<L.length&&/^\s*&#62;/.test(L[i]))b.push(inline(P(L[i++].replace(/^\s*&#62;\s?/,''))));H.push(`<blockquote>${b.join('<br>')}</blockquote>`);continue}
    const b=[inline(P(l))];i++;while(i<L.length&&!stop(L[i])&&!(plain&&title(L[i])))b.push(inline(P(L[i++])));H.push(`<p>${b.join('<br>')}</p>`)}
  return H.join('')}

/* ── Chat pieces ── */
const chip=x=>{const a=x.name?x:artOf(x);return a?`<button class="mini p" data-a="${a.id?'art:'+a.id:'none'}">${thumb(a)}<span class="g"><span class="t one">${esc(a.name)}</span><span class="s">${esc(a.type)}</span></span>${ic('caret-right',14)}</button>`:''};
const str=v=>v==null?'':Array.isArray(v)?v.map(str).join(', '):typeof v==='object'?JSON.stringify(v,null,2):String(v);
const pre=v=>`<pre class="raw">${esc(typeof v==='string'?v:JSON.stringify(v??{},null,2))}</pre>`;
function payload(a){const p=a.payload&&typeof a.payload==='object'?a.payload:{};
  if(a.action_type==='run_backup')return'<p class="dim" style="margin-top:6px">A copy of what Toad knows, encrypted, to your Google Drive.</p>';
  if(a.action_type==='send_email'){const more=Object.entries(p).filter(([k,v])=>!['to','subject','body'].includes(k)&&str(v)!=='');
    return`<div class="letter"><dl><dt>To</dt><dd>${esc(str(p.to))||'<b>Nobody yet</b>'}</dd><dt>Subject</dt><dd>${esc(str(p.subject))||'No subject'}</dd>${more.map(([k,v])=>`<dt>${esc(k)}</dt><dd>${esc(str(v))}</dd>`).join('')}</dl><div class="txt">${esc(str(p.body))}</div></div>`}
  if(a.action_type==='create_event')return`<dl class="mem">${[['what',p.title],['from',p.start],['to',p.end],['where',p.location],['notes',p.notes]].filter(x=>str(x[1])).map(([k,v])=>`<dt>${k}</dt><dd>${esc(str(v))}</dd>`).join('')}</dl>`;
  if(a.action_type==='budget_change'&&Array.isArray(p.lines)){const L=(t,x)=>x?.length?`<p class="sm" style="margin:10px 0 0">${t}</p><ol class="plist">${x.map(l=>`<li>${esc(str(l))}</li>`).join('')}</ol>`:'';
    return`<ol class="plist">${p.lines.map(l=>`<li><b>${esc(str(l))}</b></li>`).join('')}</ol>${L('Good to know',p.notes)}${L('Balances after',p.balances)}`}
  if(a.action_type==='create_batch_tasks'&&Array.isArray(p.tasks)){const more=Object.fromEntries(Object.entries(p).filter(([k])=>k!=='tasks'));
    return`<ol class="plist">${p.tasks.map(t=>`<li><b>${esc(str(t?.title??t))}</b>${t?.due_date?`<span>Due ${esc(str(t.due_date))}</span>`:''}${t?.notes?`<span>${esc(str(t.notes))}</span>`:''}${Object.entries(t&&typeof t==='object'?t:{}).filter(([k,v])=>!['title','due_date','notes'].includes(k)&&str(v)).map(([k,v])=>`<span>${esc(k)}: ${esc(str(v))}</span>`).join('')}</li>`).join('')}</ol>${Object.keys(more).length?pre(more):''}`}
  if(a.action_type==='memory_update'){const L=[],arr=v=>Array.isArray(v)?v:v?[v]:[],rest={...p};
    for(const[k,v]of Object.entries(p.profile_updates||{}))L.push([k.replace(/_/g,' '),str(v)]);delete rest.profile_updates;
    for(const r of[...arr(p.add_rules),...arr(p.add_rule)])L.push([str(r?.kind)||'rule',str(r?.content??r)]);delete rest.add_rules;delete rest.add_rule;
    for(const r of[...arr(p.upsert_skills),...arr(p.upsert_skill)])L.push(['skill',str(r)]);delete rest.upsert_skills;delete rest.upsert_skill;
    for(const r of arr(p.add_reminders))L.push(['reminder',str(r)]);delete rest.add_reminders;
    for(const r of arr(p.delete_rule_ids)){const x=st.memory.rules.find(y=>String(y.id)===String(r));L.push(['delete',x?`#${r}: ${x.content}`:`#${r}`])}delete rest.delete_rule_ids;
    for(const[k,v]of Object.entries(p.set_settings||{}))L.push([k.replace(/_/g,' '),str(v)]);delete rest.set_settings;
    for(const k in rest)if(!arr(rest[k]).length&&!str(rest[k]))delete rest[k];
    return`<dl class="mem">${L.map(([k,v])=>`<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>${Object.keys(rest).length?pre(rest):''}`}
  return pre(a.payload)}
/* What may be done without asking. Only these three; the phone checks that again. */
const allow={create_batch_tasks:['Add tasks without asking?','When you ask for something that belongs on your list, Toad adds it to Google Tasks straight away.','list-checks'],
 create_event:['Add events without asking?','When you ask for something that belongs in your calendar, Toad adds it straight away.','calendar-blank'],
 run_backup:['Run backups without asking?','When you ask for a backup, Toad starts it straight away. It’s encrypted and goes to your Google Drive.','lock-simple']};
const perm=k=>st?.permissions.find(p=>p.action_type===k),canAllow=a=>a.can_allow===true&&Object.hasOwn(allow,a.action_type)&&!perm(a.action_type)?.on;
const allowSheet=(k,id='')=>[allow[k][0],'',`<div class="read">${allow[k][1]}</div>${okNote('shield-check','It first checks this against what you asked. If it isn’t sure, or a file or an email is part of the chat, you get a card like now.')}${okNote('chat-circle','You get a short message each time. After 10 in a day it asks again.')}${okNote('lock-simple','You can turn this off in Settings. Emails and budget changes always ask.')}${id?'<p class="foot">The one on this card is approved too.</p>':''}<div class="acts w">${btn(`allowon:${k}${id?':'+id:''}`,'Always allow','go')}${btn('hide','Not now')}</div>`];
const okBtns=a=>{if(alone(a))return`<div class="acts w">${btn('no:'+a.id,words(a)[2])}</div>`;const w=words(a),b=deciding.has(a.id);return`<div class="acts w">${btn((b?'none:':'yes:')+a.id,b?w[3]+'…':w[1],'go')}${b?'':btn('no:'+a.id,w[2])}${!b&&canAllow(a)?btn('always:'+a.id,'Always allow','quiet'):''}</div>`};
const okHead=a=>alone(a)?words(a)[3]+(a.action_type==='run_backup'?' a backup':a.action_type==='create_event'?' this to your calendar':' this to your list'):a.action_type==='create_batch_tasks'&&Array.isArray(a.payload?.tasks)?(a.payload.tasks.length===1?'Add this to your list?':`Add these ${a.payload.tasks.length} to your list?`):words(a)[0];
const okNote=(i,t,c='')=>`<p class="why ${c}">${ic(i,18)}<span>${esc(t)}</span></p>`;
const okCheck=a=>{const k=a.check||{},r=k.reason?`: ${k.reason}`:'';return(k.private?.length?okNote('lock-simple',`This mentions ${k.private.join(' and ')}. Send it only if you want them to know.`,'warn'):'')
  +({match:()=>okNote('shield-check',`Matches what you asked${r}`),mismatch:()=>okNote('shield-check',`May not be what you asked${r}`,'warn'),checking:()=>okNote('shield-check','Checking it against what you asked…'),unknown:()=>okNote('shield-check','Couldn’t be checked. Read it carefully first.','warn')}[k.verdict]?.()||'')};
const okWhy=a=>(alone(a)?okNote('lock-simple','You allow this without asking.'):'')+(a.summary?okNote('sparkle',a.summary):'')+(a.status==='pending'?okCheck(a):'');
const steerForm=(id,ph)=>`<form class="ans" data-f="steer:${id}"><div class="field"><input placeholder="${ph}" aria-label="${ph}" autocomplete="off" enterkeyhint="send"></div><button class="btn p">Send</button></form>`;
const askForm=(id,ph)=>`<form class="ans" data-f="answer:${id}"><div class="field"><input placeholder="${ph}" aria-label="${ph}" autocomplete="off" enterkeyhint="send"></div><button class="btn go p">Answer</button></form>`;
const wave=m=>m.v?ic('waveform',17):'',asked=s=>inline(esc(clean(s).split('\n').map(l=>label(l.replace(/^#{1,6}\s+/,''))).join('\n')));
const drawn=new WeakMap();
function msg(m){if(!m.keep)return msg1(m);let h=drawn.get(m);if(h===undefined){h=msg1(m);if(signed)drawn.set(m,h)}return h}
function msg1(m){switch(m.k){
  case'time':return`<p class="stamp">${esc(m.t)}</p>`;
  case'think':return`<p class="think">${esc(m.t)}</p>`;
  case'foot':return'<p class="foot">Toad is AI and can make mistakes.</p>';
  case'me':return`${m.t||m.f?`<p class="b me">${wave(m)}${m.f?`<span class="dim">${esc(m.f)}\n</span>`:''}${esc(m.t)}</p>`:''}${m.files?.length?`<div class="fs">${m.files.map(chip).join('')}</div>`:''}${m.bad?`<button class="bad p" data-a="resend:${m.o}">${ic('arrow-clockwise',14)}Not sent. Tap to try again</button>`:''}`;
  case'it':if(m.v)return`<p class="b it">${wave(m)}${esc(m.t)}</p>`;return`${m.t.trim()?`<div class="b it md">${soft(m.t)}</div>`:''}${m.files?.length?`<div class="fs">${m.files.map(chip).join('')}</div>`:''}`;
  case'note':return`<article class="card md">${m.title?`<h3>${asked(m.title)}</h3>`:''}${soft(m.t)}</article>${m.files?.length?`<div class="fs">${m.files.map(chip).join('')}</div>`:''}`;
  case'task':{const t=task(m.id);if(!t)return'';
    if(t.kind==='ok'&&(t.st==='need'||alone(t.a)||deciding.has(t.a.id)))return`<article class="card"><h3>${esc(okHead(t.a))}</h3>${payload(t.a)}${okWhy(t.a)}${okBtns(t.a)}</article>`;
    if(t.kind==='job'&&t.t.status==='waiting')return`<article class="card"><p class="sm">${esc(t.title)}</p><h3 class="qq">${asked(t.t.question||'What should I do?')}</h3>${askForm(t.t.id,'Your answer')}</article>`;
    return jobCard(t)}}
 return''}

/* ── Sending ── */
let nn=0;
/* A message belongs to the chat it was written in, from the first moment to the last retry. `from`: that chat and its files, when it may no longer be on screen. */
async function send(text,_v,again,from){const a=from?from.a:c.atts,o=again||{n:'o'+Date.now()+'-'+(++nn),ch:from?from.ch:c.ch,text,at:Date.now(),files:a.map(String),ids:a.map(a=>a.up).filter(Boolean)};
  o.bad=o.got=0;o.home='';if(!again){out.push(o);if(!from)c.atts=[]}else o.at=Date.now();own=1;chat();refresh();sync();setTimeout(()=>own=0,120);
  try{const r=await api('chat',{text:o.text,files:o.ids,...o.ch==='all'?{}:{ch:o.ch}});o.id=r.id??null;o.got=1;chat();refresh();poll()}
  catch(e){if(!out.includes(o))return;o.bad=1;homeless();chat();refresh();if(e.status===401)return;if(c.ch!==o.ch||c.tab!=='chat'||stack.length)toast(`Not sent in ${chanName(o.ch)}`,'View',()=>A.chan(o.ch));else if(!e.net)sorry(e)}}
/* `outside`: the words came from somewhere else, such as a Google Task or an earlier task. Then nothing is done without asking. */
async function start(goal,i,ch='all',outside=false){if(starting.has(goal))return;starting.add(goal);
  try{const r=await api('tasks',{goal,...ch==='all'?{}:{ch},...outside?{outside}:{}});bump();mine1.add('g'+r.id);toast(r.ahead>0?`Waiting behind ${r.ahead} other${r.ahead>1?'s':''}`:'Toad is on it','View',()=>poll().then(()=>A.task('g'+r.id)));await poll();return r}
  catch(e){if(i&&!i.value){i.value=goal;grow(i)}sorry(e)}finally{starting.delete(goal)}}
const once=async(key,f)=>{if(gone.has(key))return;gone.add(key);try{return await f()}catch(e){hide();sorry(e);poll()}finally{gone.delete(key)}};
function decide(id,action){if(deciding.has(id))return;const a=st.approvals.find(a=>a.id===id);if(!a||a.status!=='pending')return;deciding.add(id);build();refresh();
  (async()=>{try{const r=await api('approvals/'+encodeURIComponent(id),{action},60000);const x=st.approvals.find(a=>a.id===id);if(x)x.status=r.status||(action==='yes'?'executing':'cancelled');if(c.sheetFn)hide();if(r.status==='failed')toast('Not confirmed. Check if it happened first');else if(action==='yes')hop()}
   catch(e){hide();toast(e.status===409?'You already decided this one':e.message)}
   finally{deciding.delete(id);bump();if(st&&signed){build();refresh();poll()}}})()}

/* ── Sheets and screens ── */
const conv=(a,i,t,v,s='')=>`<button class="row p" data-a="${a}">${ic(i)}<span class="g"><span class="t">${t}</span>${s?`<span class="s">${s}</span>`:''}</span><span class="val">${v}${ic('caret-right',14)}</span></button>`;
/* A suggestion: why, what Toad would do, where it saw it, and the reply it wrote */
function sugSheet(t){const s=t.s,k=s.id,S=(s.steps||[]).filter(Boolean),done=t.st==='done',bare=x=>clean(x).toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  // What the task is really told to do is always here, unless the title, the steps or the reply already say it
  const job=String(s.job||'').trim(),more=job&&!` ${bare([t.title,...S,done?'':s.draft].join(' '))} `.includes(` ${bare(job)} `)?`<p class="read" style="margin-top:10px">${esc(job)}</p>`:'';
  return[t.title,done?s.settled_why||'This is no longer needed.':s.why,`${done&&s.why?sec('Why I suggested it',`<p class="read">${esc(clean(s.why))}</p>`):''}
  ${S.length||more?sec(done?'What I would have done':'What I’d do',(S.length?`<ol class="steps plan">${S.map(x=>`<li><i aria-hidden="true"></i>${esc(clean(x))}</li>`).join('')}</ol>`:'')+more):''}
  ${s.sources?.length?sec('Where I saw this',s.sources.map(sugSource).join('')):s.source?sec('Where I saw this',okNote('envelope-simple',s.source)):''}
  ${s.draft&&!done?sec('The reply I’d send',`<div class="letter"><div class="txt">${esc(s.draft)}</div></div>`):''}
  <div class="acts w">${done?btn('putback:s'+k,'Put it back','','arrow-counter-clockwise'):btn('start:s'+k,'Do it','go','play')+(t.st==='later'?'':btn('later:s'+k,'Later','','clock'))+btn('dismiss:s'+k,'No thanks')}</div>`]}
const sugSource=s=>{const at=ms(s.at),w=[s.from,at?`${dayName(at)} ${hm(at)}`:''].filter(Boolean).join(' · '),link=/^https:\/\//.test(s.url||''),b=`${ic(s.kind==='calendar'?'calendar-blank':'envelope-simple',20)}<span class="g"><span class="t">${esc(s.title||'No subject')}</span>${w?`<span class="s">${esc(w)}</span>`:''}</span>`;
  return link?`<a class="row p" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${b}${ic('caret-right',14)}</a>`:`<div class="row">${b}</div>`};
function taskSheet(id){const t=task(id);if(!t)return['Task gone','',''];
  if(t.kind==='ok'){const p=t.st==='need'||alone(t.a)||deciding.has(t.a.id);return[p?okHead(t.a):t.title,(p?t.a.title&&t.a.title!==okHead(t.a)?t.a.title:'':aState(t.a))+place(t).replace(/^, i/,x=>p&&(!t.a.title||t.a.title===okHead(t.a))?'I':x),`${payload(t.a)}${okWhy(t.a)}${p?okBtns(t.a):''}`]}
  if(t.kind==='sug')return sugSheet(t);
  const u=t.kind==='list'&&t.tid&&st.uni.find(u=>u.google_id===t.tid);if(u)return uniSheet(u.id);
  if(t.kind==='list')return[t.title,`On your Google Tasks list${t.due?`, due ${low(t.due)}`:''}`,`${t.notes?`<p class="read">${esc(t.notes)}</p>`:''}<div class="acts w">${t.tid?btn('tick:'+id,'Mark as done','','check'):''}${btn('todo:'+id,'Let Toad do it','go')}</div>`];
  const x=t.t,s=x.status,b=x.id;let h='';
  if(String(x.goal).trim()!==t.title)h+=`<p class="read">${esc(x.goal)}</p>`;
  h+=stepList(t);
  if(s==='waiting')h+=`<div class="read md">${soft(x.question)}</div>${askForm(b,'Your answer')}`;
  else if(x.question&&s!=='done')h+=`<div class="read md">${soft(x.question)}</div>`;
  if(x.result&&s!=='waiting')h+=`<div class="read md">${soft(x.result)}</div>`;
  if(x.not_checked?.length&&s!=='waiting')h+=sec('Not checked',`<ul class="nc">${x.not_checked.map(n=>`<li>${esc(clean(n))}</li>`).join('')}</ul>`);
  h+=srcRows(x.sources);
  h+=(x.files||[]).map(fileOf).filter(Boolean).map(a=>`<div style="margin:8px 0">${chip(a.id)}</div>`).join('');
  h+=`<div class="acts w">${s==='paused'?btn('resume:'+b,'Carry on','go','play'):''}${/^(running|queued|waiting|paused)$/.test(s)?btn('stop:'+b,'Stop','','stop'):''}${/^(failed|stopped)$/.test(s)?btn('again:'+b,'Start again','go','play'):''}</div>${s==='waiting'?'':steerForm(b,/^(done|failed|stopped)$/.test(s)?'Ask for a change or more':'Add something or change course')}`;
  return[t.title,({waiting:'Needs your answer',paused:'Paused',queued:'Waiting for its turn',running:'Working on it'}[s]||t.ln.split(' · ')[0])+place(t),h]}
const size=n=>n>1048576?(n/1048576).toFixed(1)+' MB':Math.max(1,Math.round((n||0)/1024))+' KB';
// Only what a task really read, never what the AI says it read.
const srcRows=l=>l?.length?`<details class="src"><summary>${l.length===1?'1 source':`${l.length} sources`}</summary>${l.map(s=>{const i=ic({web:'globe',drive:'file-text',email:'envelope-simple',calendar:'calendar-blank'}[s.kind]||'file-text',18),t=`<span class="g"><span class="t one">${esc(s.title)}</span>${s.from||s.kind==='web'?`<span class="s one">${esc(s.from||s.url.replace(/^https:\/\/(www\.)?/,''))}</span>`:''}</span>`,[dir,...n]=String(s.path||'').split('/'),a=s.path&&arts.find(a=>a.dir===dir&&a.file===n.join('/'));return a?`<button class="row p" data-a="art:${a.id}">${i}${t}</button>`:/^https:\/\//.test(s.url||'')?`<a class="row p" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${i}${t}</a>`:`<div class="row">${i}${t}</div>`}).join('')}</details>`:'';
const isPage=a=>/^html?$/.test(ext(a.file)),q2=a=>`dir=${encodeURIComponent(a.dir)}&name=${encodeURIComponent(a.file)}`;
async function load(a){if(a.loading===a.at)return;a.loading=a.at;const at=a.at;try{const r=await api((a.edit&&!isPage(a)?'preview?':'file?')+q2(a));a.err='';a.text=String(r.text??'');a.cut=r.truncated;a.isMd=r.md||/^(md|txt|)$/.test(ext(a.file));a.loadedAt=at;a.ready=1;a.body='';if(a.isMd)a.html=bodyOf(a)}catch(e){a.err=e.net?e.message:'This kind of file can’t be shown here. Download it to open it.'}finally{a.loading=0;if(signed)a.err?refresh():later('screens','make','log','sheet')}}
function openArt(id,el){const a=artOf(id);if(!a)return;if(stack.some(s=>s.name==='File'))home();call.view(a.dir+'/'+a.file);const url=`/api/file?dir=${encodeURIComponent(a.dir)}&name=${encodeURIComponent(a.file)}`;
  if(a.loadedAt!==a.at)load(a);
  push('File',el=>{if(a.ready&&a.loadedAt!==a.at)load(a);page(el,head(a.name,`<button class="glass round p" data-a="filemenu:${id}" aria-label="More">${ic('dots-three')}</button>`),(isPage(a)&&a.ready?`<iframe class="web" sandbox src="/api/page?${esc(q2(a))}&#38;v=${a.at}" title="${esc(a.name)}"></iframe>`:a.err?`<div class="paper"><h1>${esc(a.name)}</h1><p class="by">${esc(a.type)}, ${size(a.size)}</p><p>${esc(a.err)}</p></div>`:!a.ready?`<div class="paper"><h1>${esc(a.name)}</h1><p class="by">Opening</p><div class="ghost go2"><i></i><i></i><i></i><i></i></div></div>`:`<div class="paper">${bodyOf(a)}</div>${a.cut?'<p class="foot">This is only the first part. Download it to see everything.</p>':''}`)+(a.vers?`<div class="mini" style="padding:8px 8px 8px 18px;margin-top:12px"><span class="g"><span class="t">${gone.has('undo'+id)?'Undoing…':a.vers===1?'Changed once':`Changed ${a.vers} times`}</span></span>${btn('fileundo:'+id,'Undo','','arrow-counter-clockwise')}</div>`:'')+srcRows(a.src),
   `<div class="veil btm" style="height:140px"></div><form class="dock" data-f="askfile:${id}"><div class="glass box"><textarea rows="1" enterkeyhint="send" placeholder="${a.edit?'Ask, or say what to change':'Ask about this'}" aria-label="Ask about this file"></textarea><button class="go p" aria-label="Send">${ic('arrow-up',20)}</button></div></form>`)},el)}
const csv=s=>{const R=[];let r=[],v='',Q=0;for(let i=0;i<s.length;i++){const x=s[i];if(Q){if(x==='"'){if(s[i+1]==='"'){v+=x;i++}else Q=0}else v+=x}else if(x==='"')Q=1;else if(x===','){r.push(v);v=''}else if(x==='\n'){r.push(v);R.push(r);r=[];v=''}else if(x!=='\r')v+=x}if(v||r.length){r.push(v);R.push(r)}return R.slice(0,400)};
const bodyOf=a=>a.body||=body(a);
const body=a=>{const e=ext(a.file);if(a.isMd){const h=md(a.text);return/^<h1/.test(h)?h:`<h1>${esc(a.name)}</h1>${h}`}
  if(e==='csv'){const R=csv(a.text);return`<h1>${esc(a.name)}</h1><div class="tw"><table>${R.map((r,i)=>`<tr>${r.map(x=>i?`<td>${esc(x)}</td>`:`<th>${esc(x)}</th>`).join('')}</tr>`).join('')}</table></div>`}
  return`<h1>${esc(a.name)}</h1><pre>${esc(a.text)}</pre>`};

const made=[['calendar-blank','Week ahead','Classes, deadlines and free time','Look at my calendar, open tasks and recent university email, then write a one-page plan for the next 7 days and save it as a file.'],
 ['envelope-simple','What needs a reply','Email waiting on you, most urgent first','Go through my university email from the last 7 days and list what needs a reply from me, most urgent first. Save it as a file. Don’t send anything.'],
 ['graduation-cap','Revision plan','Topics spread across the days you have','Make a revision plan from my courses, calendar and deadlines, spread over the days I have, and save it as a file. Ask me if you need to know the topics.']];
const listed=()=>arts.filter(a=>a.listed).sort((a,b)=>b.at-a.at);
// Out of sight, this page is drawn a moment later, on its own
let from1=[];function drawMake(now){const g={},F=listed().sort((a,b)=>!!b.pin-!!a.pin||b.at-a.at),k=[today(),!!st,...F.flatMap(a=>[a.id,a.at,a.pin,a.html])];if(k.length===from1.length&&k.every((x,i)=>x===from1[i]))return;if(!now&&signed&&c.tab!=='make'){if(!todo.length)due=T0()+500;if(!todo.includes('make'))todo.push('make');clearTimeout(tock);tock=setTimeout(flush,50);return}from1=k;for(const a of F){const n=Date.now(),k=a.pin?'Pinned':day(a.at)===day(n)?'Changed today':day(a.at)===day(n-864e5)?'Yesterday':n-a.at<7*864e5?'This week':new Date(a.at).toLocaleDateString('en-GB',{month:'long',year:'numeric'});(g[k]=g[k]||[]).push(a)}
  put($('make'),`${sec('Start with one of these',`<div class="hs" style="margin:0 -16px;padding:0 16px">${made.map((t,i)=>`<button class="tpl p" data-a="tpl:${i}"><span>${ic(t[0],18)}${ic('plus',18)}</span><span class="t">${t[1]}</span><span class="s">${t[2]}</span></button>`).join('')}</div>`)}${Object.entries(g).map(([k,l])=>sec(k,l.map(a=>`<button class="row p" style="min-height:66px" data-a="art:${a.id}">${thumb(a)}<span class="g"><span class="t one">${esc(a.name)}</span><span class="s one">${esc(a.type)} · ${k==='Changed today'||k==='Yesterday'?hm(a.at):esc(dayName(a.at))}${from[a.dir]?` · ${from[a.dir]}`:''}</span></span></button>`).join(''))).join('')||(st?'<p class="empty">Nothing made yet. Tap the plus and describe what you want.</p>':'')}`)}
function over(el){push('Overview',s=>{const x=c.ch==='all'?null:c.chan(),n=tasks.filter(t=>(t.st==='need'||t.st==='run')&&(!x||t.ch===x.id)),a=x?[]:listed().slice(0,8),M=st?.memory,R=(M?.reminders||[]).filter(r=>!x||K(r.ch)===x.id);
  page(s,`<div class="veil"></div><header class="bar"><button class="glass round p" data-a="back" aria-label="Back">${ic('caret-left')}</button><button class="glass round p" data-a="search" aria-label="Search">${ic('magnifying-glass')}</button></header>`,
  `<h1 class="big">${x?esc(x.name):'Everything'}</h1>${x?.about?`<p class="about">${esc(x.about)}</p>`:''}<div class="pop" style="--n:1"><section class="sec q" style="margin-bottom:6px"><div class="h">Right now · ${n.length}</div>${n.map(t=>row(t,0,!!x)).join('')||`<p class="empty" style="padding:0">Nothing needs you${x?' in this channel':''}.</p>`}</section><button class="link p" data-a="alltasks">All tasks${ic('caret-right',13)}</button></div>${a.length?`<div class="pop" style="--n:3;margin-top:14px">${sec('Made',`<div class="hs" style="margin:0 -16px;padding:2px 16px">${a.map(a=>`<button class="p wide" style="flex:none;width:166px" data-a="art:${a.id}">${thumb(a)}<span class="t one">${esc(a.name)}</span><span class="s">${esc(a.type)} · ${esc(dayName(a.at))}</span></button>`).join('')}</div>`,'<button data-a="allmade" class="see">See all</button>')}</div>`:''}<div class="pop" style="--n:5;display:grid;gap:8px">${x&&R.length?sec('Reminders here',R.map(r=>remRow(r,1)).join('')):''}${(x?[]:[['routines','repeat','Scheduled',R.length||''],['memory','brain','Memory',facts().length],['rules','scales','Rules',ruleL().length]]).map(x=>`<button class="group row p" style="min-height:46px;padding:0 14px 0 16px;border-radius:23px;background:var(--card)" data-a="${x[0]}">${ic(x[1],20)}<span class="g">${x[2]}</span><span class="val">${x[3]}${ic('caret-right',14)}</span></button>`).join('')}</div>${x?`<div class="acts" style="margin-bottom:48px">${btn('renchan:'+x.id,'Rename','','pencil-simple')}${btn('archive:'+x.id,'Archive','','folder')}</div>`:''}`,
  `<div class="veil btm"></div><form class="dock" data-f="askover"><div class="glass box"><svg class="toad" viewBox="-50 -50 100 100" aria-hidden="true">${still()}</svg><textarea rows="1" enterkeyhint="send" placeholder="Message ${x?esc(x.name):'Toad'}" aria-label="Message ${x?esc(x.name):'Toad'}"></textarea><button class="go p" aria-label="Send">${ic('arrow-up',20)}</button></div></form>`)},el||$('who'),{fit:1})}
const facts=()=>(st?.memory.rules||[]).filter(r=>r.kind==='fact'),ruleL=()=>(st?.memory.rules||[]).filter(r=>r.kind!=='fact');
/* The first rows arrive one after another, the rest together. Fewer layers, however many channels there are. */
const drawerHtml=i=>{const M=st?.memory,r=(a,n,t,v)=>x=>`<button class="row p" ${x} data-a="${a}">${ic(n,23)}<span class="g"><span class="t">${t}</span></span>${v?`<span class="val num">${v}</span>`:''}</button>`;
  const chat1=(id,n,name,sub='')=>x=>{const s=out.some(o=>o.bad&&o.ch===id)?'Not sent':busyIn(id)?'Writing…':sub;return`<button class="row p" ${x} data-a="chan:${id}" ${id===c.ch?'aria-current="page"':''}>${ic(n,23)}<span class="g"><span class="t one" dir="auto">${esc(name)}</span>${s?`<span class="s">${s}</span>`:''}</span>${isNew(id)?'<span class="n" role="img" aria-label="New messages"></span>':''}</button>`};
  const L=[chat1('all','chat','Main chat','Same chat as Discord'),...c.chans.slice(1).map(x=>chat1(x.id,'hash',x.name)),r('newchan','plus','New channel'),
   ...(st?.channel_ideas||[]).slice(0,3).map((n,j)=>x=>`<div class="row idea1" ${x}><span class="g"><span class="t">${esc(n.name)}</span><span class="s">${esc(n.why||'A channel for this topic')}</span></span><button class="btn ol p" data-a="ideayes:${j}" aria-label="Create a channel for ${esc(n.name)}">Create</button><button class="round p" data-a="ideano:${j}" aria-label="Don’t suggest ${esc(n.name)}">${ic('x',16)}</button></div>`),
   x=>`<div class="cut" ${x}></div>`,r('routines','repeat','Scheduled',M?.reminders.length),r('memory','brain','Memory',facts().length),r('rules','scales','Rules',ruleL().length),r('skills','sparkle','Skills',M?.skills.filter(s=>s.enabled!==false).length),r('budget','wallet','Budget',st?.budget_waiting),r('uni','graduation-cap','University',st?.uni?.length),r('health','device-mobile','Your Redmi',st?.device?.battery!=null?st.device.battery+'%':'')];
  return`<div class="brand" data-i="0"><svg class="toad" id="mini" viewBox="-50 -50 100 100" aria-hidden="true"></svg>Toad</div><div id="dl" class="scroll">${L.slice(0,6).map(f=>f(i())).join('')}<div ${i()}>${L.slice(6).map(f=>f('')).join('')}</div></div><button class="row p" ${i()} data-a="search">${ic('magnifying-glass',23)}<span class="t">Search</span></button>`};
const setScreen=el=>{const M=st?.memory||{rules:[],reminders:[],skills:[],models:[]},h=st?.health||{},bad=['bridge','agent','discord'].filter(k=>!h[k]).length;
 page(el,head('Settings','','x'),`
 ${sec('What Toad knows',`<div class="group">${conv('memory','brain','Memory',facts().length)}${conv('rules','scales','Rules',ruleL().length)}${conv('profile','note','About you','')}</div>`)}
 ${sec('How it works',`<div class="group">${conv('model','cpu','Model',esc((M.model?.label||'').split(' — ')[0].split(' (')[0]))}${conv('routines','repeat','Scheduled',M.reminders.length||'')}${conv('skills','sparkle','Skills',M.skills.length)}${conv('quiet','moon','Quiet hours',esc((M.settings?.quiet_hours||'Off').replace('-',' to ')))}${conv('voice','waveform','Voice',voices[mine()][0])}<div class="row">${ic('pause')}<span class="g"><span class="t">Pause background work</span><span class="s">Morning brief, check-ins, event prep and repeating reminders</span></span>${sw('pause1',M.settings?.paused,'Pause background work')}</div>${saver()}</div>`)}
 ${st?.permissions?.length?sec('Allowed without asking',`<div class="group">${st.permissions.filter(p=>Object.hasOwn(allow,p.action_type)).map(permRow).join('')}${[['envelope-simple','Send an email'],['wallet','Change your budget']].map(x=>`<div class="row">${ic(x[0])}<span class="g t">${x[1]}</span><span class="val">Always asks</span></div>`).join('')}</div>`):''}
 ${sec('Tools',`<div class="group">${conv('budget','wallet','Budget',st?.budget_waiting?`${st.budget_waiting} to sort`:'')}${conv('uni','graduation-cap','University',st?.uni?.length||'')}${conv('health','device-mobile','Your Redmi',offline>1?'Can’t reach it':bad?`${bad} not answering`:st?.device?.battery!=null?`${esc(st.device.battery)}%`:'')}</div>`)}
 ${sec('Do it now',`<div class="group">${[['briefing','sparkle','Morning brief','Your day and what matters in it'],['checkin','envelope-simple','Check in','Look through new email and your calendar'],['backup','lock-simple','Back up','Encrypted, to your Google Drive']].map(x=>`<div class="row">${ic(x[1])}<span class="g"><span class="t">${x[2]}</span><span class="s">${x[3]}</span></span>${btn('run:'+x[0],gone.has('run:'+x[0])?'Starting':'Run','ol')}</div>`).join('')}</div>`)}
 ${sec('Look',segs('theme',['System','Light','Dark'],S.theme[0].toUpperCase()+S.theme.slice(1)))}
 ${sec('This app',`<div class="group">${conv('notify','bell','Notifications',bell===1?'On':'Off')}<button class="row p" data-a="signout">${ic('lock-simple')}<span class="g t">Sign out</span></button><button class="row p" data-a="erase">${ic('trash')}<span class="g t">Delete my Toad data</span></button></div>`)}`)};
/* Off is about the chat. A task you started yourself still adds these: it was asked to. */
const asks={create_batch_tasks:'Asks first in the chat. Tasks you start can add up to 10 at a time',create_event:'Asks first in the chat. Tasks you start can add an event that matches what you asked'};
const permRow=p=>{const n=+p.uses||0,at=ms(p.last_used_at),used=n?`${n===1?'Used once':`Used ${n} times`}${at?`, last ${low(dayName(at))}`:''}`:'';return`<div class="row">${ic(allow[p.action_type][2])}<span class="g"><span class="t">${esc(p.label||nice(p.action_type))}</span><span class="s">${p.on?used||'Not used yet':`${asks[p.action_type]||'Asks first'}${used?`. ${used}`:''}`}</span></span>${sw('perm1:'+p.action_type,p.on,`${p.label||nice(p.action_type)} without asking`)}</div>`};
const saver=()=>`<div class="row">${ic('cpu')}<span class="g"><span class="t">Save memory</span><span class="s">Frees about 300 MB while you use Toad. Replies start about 6 seconds later.</span></span>${sw('saver1',M().settings?.save_memory,'Save memory')}</div>`;
const confirmRow=(l,a,i,sub)=>`<div class="group" style="margin-bottom:16px">${l.map(x=>`<div class="row">${ic(i)}<span class="g"><span class="t">${esc(x.t)}</span>${x.s?`<span class="s">${esc(x.s)}</span>`:''}</span>${x.lock?`<span class="lockd" aria-label="Always on">${ic('lock-simple',18)}</span>`:`<button class="round p" style="margin-right:-12px" data-a="${a}:${x.id}" aria-label="${sub} ${esc(x.t)}">${ic('x',18)}</button>`}</div>`).join('')||'<p class="empty">Nothing here yet.</p>'}</div>`;
const labels={identity:'You',courses:'Courses',goals:'Goals',weekly_rhythm:'Your week',tools_and_projects:'Projects',topics:'Interests',update_prefs:'Updates',summary:'In short'};
const M=()=>st?.memory||{rules:[],reminders:[],skills:[],models:[],profile:{},settings:{}};
const wipe={reminders:0,backups:0};
/* ── Scheduled ──
   Times are Pakistan time on the phone, and shown in the time of the device you hold. */
const repeats={once:'Once',daily:'Every day',weekdays:'Weekdays',weekly:'Every week',monthly:'Every month'},PKT=5*36e5;
const clockOf=h=>hm(Math.floor(Date.now()/864e5)*864e5+h*36e5-PKT);
const remRow=(r,own)=>{const at=ms(r.due_at),n=own!==1&&K(r.ch)!=='all'&&c.chan(K(r.ch))?.name;return`<div class="row">${ic(r.recurrence&&r.recurrence!=='once'?'repeat':'bell',20)}<span class="g"><span class="t">${esc(r.title)}</span><span class="s">${[at?`${dayName(at)} ${hm(at)}`:r.due_pkt,r.recurrence!=='once'&&(repeats[r.recurrence]||r.recurrence),r.skill_name&&`${nice(r.skill_name)} skill`,n].filter(Boolean).map(x=>x===n?`<bdi>${esc(x)}</bdi>`:esc(x)).join(' · ')}</span></span><button class="round p" style="margin-right:-12px" data-a="unrem:${r.id}" aria-label="Cancel ${esc(r.title)}">${ic('x',18)}</button></div>`};
const own1=(i,t,s,d)=>`<div class="row">${ic(i,20)}<span class="g"><span class="t">${t}</span><span class="s">${s}. ${d}</span></span></div>`;
const scheduled=()=>{const R=[...M().reminders].sort((a,b)=>(ms(a.due_at)||9e15)-(ms(b.due_at)||9e15));
  return`${M().settings?.paused?`<div class="mini" style="padding:11px 11px 11px 16px;margin-bottom:18px"><span class="g"><span class="t">Background work is paused</span><span class="s">Toad’s own routines and repeating reminders wait. One-time reminders still arrive.</span></span>${btn('pause1','Turn on','go')}</div>`:''}
  ${sec('Your reminders',R.map(r=>remRow(r)).join('')||'<p class="empty">No reminders yet.</p>',btn('newrem','Add','ol','plus'))}
  ${sec('What Toad does on its own',own1('sparkle','Morning brief',`Every day at ${clockOf(8)}`,'Your day and what matters in it')+own1('envelope-simple','Check-ins',`Every day at ${clockOf(11)}, ${clockOf(15)} and ${clockOf(19)}`,'New email and your calendar'))}`};
const two=n=>String(n).padStart(2,'0'),skillsOn=()=>M().skills.filter(s=>s.enabled!==false);
function newRem(){const d=new Date(Date.now()+36e5);d.setMinutes(0);const L=skillsOn(),day1=`${d.getFullYear()}-${two(d.getMonth()+1)}-${two(d.getDate())}`,n=new Date(),h=`<form data-f="newrem" class="fields">${fld('title','What','','maxlength="140" placeholder="Call the bank" enterkeyhint="next"')}
  <div class="two">${fld('date','Day',day1,`type="date" min="${n.getFullYear()}-${two(n.getMonth()+1)}-${two(n.getDate())}"`)}${fld('time','Time',two(d.getHours())+':00','type="time"')}</div>
  ${picks('repeat','Repeat',Object.values(repeats),'Once')}${L.length?picks('skill','Use a skill (optional)',['None',...L.map(s=>nice(s.name))],'None'):''}
  <div class="acts w"><button class="btn go p">Add reminder</button></div></form>`;sheet(()=>['Add a reminder','',h])}
function saveRem(f){const e=f.elements,b=q('.acts button',f),title=e.title.value.trim(),at=+new Date(`${e.date.value}T${e.time.value}`),bad=(t,n)=>{toast(t);e[n].focus()};if(b.disabled)return;
  if(!title)return bad('Write what to remind you about','title');if(!at)return bad('Choose a day and a time','date');if(at<=Date.now())return bad('That time has passed. Choose a later one','time');
  const recurrence=Object.keys(repeats).find(k=>repeats[k]===e.repeat.value)||'once',skill_name=skillsOn()[(e.skill?.selectedIndex||0)-1]?.name||'';b.disabled=true;
  api('reminders',{title,when:new Date(at+PKT).toISOString().slice(0,16).replace('T',' '),recurrence,skill_name}).then(()=>{bump();hide();toast(`Reminder set for ${low(dayName(at))} ${hm(at)}`);return poll()}).catch(x=>{b.disabled=false;sorry(x)})}
const chanForm=(f,x,b)=>`<form data-f="${f}" class="fields">${fld('name','Name',x.name,'maxlength="40" enterkeyhint="next"')}${fld('about','What it’s about (optional)',x.about,'maxlength="300" placeholder="Exams in January" enterkeyhint="done"')}<div class="acts w"><button class="btn go p">${b}</button></div></form>`;
const sheets={
 erase:()=>['Delete my Toad data','This deletes your chat and channels, tasks, suggestions, memory, skills you added, what you allowed without asking and all files in Toad, for good. It keeps your budget, university tracker, settings, and everything in Google, Outlook and Discord.',`<div class="group" style="margin-bottom:16px"><div class="row"><span class="g"><span class="t">Reminders too</span></span>${sw('erase1',wipe.reminders,'Delete reminders too')}</div><div class="row"><span class="g"><span class="t">Backups on the phone too</span><span class="s">They still hold your old chats, but you need them to restore the phone. Copies in Google Drive stay.</span></span>${sw('erase2',wipe.backups,'Delete backups too')}</div></div>`+form('erase','Type DELETE to confirm','Delete everything')],
 memory:()=>['Memory','What Toad has learned about you. Remove anything that’s wrong.',confirmRow(facts().map(r=>({id:r.id,t:r.content})),'forget','brain','Delete')+form('addmem','Something to remember','Save')],
 rules:()=>['Rules','What Toad may do on its own, and when it has to ask.',confirmRow(ruleL().map(r=>({id:r.id,t:r.content,lock:r.kind==='safety'})),'forget','scales','Delete')+form('addrule','Add a rule','Save')],
 profile:()=>{const p=Object.entries(M().profile||{}).filter(([,v])=>String(v||'').trim());return['About you','To change something, tell Toad in the chat.',p.map(([k,v])=>`<div class="sec"><header><h2>${esc(labels[k]||k.replace(/_/g,' '))}</h2></header><p class="read">${esc(v)}</p></div>`).join('')||'<p class="empty">Toad doesn’t know anything about you yet.</p>']},
 newchan:()=>['New channel','A place for one topic, with its own conversation. Toad knows the same things about you in every channel.',chanForm('newchan',{name:'',about:''},'Create channel')],
 skills:()=>['Skills','Set ways of doing something, ready to use in the chat.',`<div class="group">${M().skills.map((s,i)=>`<div class="row">${ic('sparkle')}<span class="g"><span class="t">${esc(nice(s.name))}</span><span class="s">${esc(s.description||'')}</span></span>${s.enabled===false?'<span class="val">Off</span>':btn('skill:'+i,'Use','ol')}</div>`).join('')||'<p class="empty">No skills yet.</p>'}</div>`],
 model:()=>['Model','More effort takes longer. It changes for Discord too.',`<div class="group">${M().models.map(m=>`<button class="row p" data-a="model1:${esc(m.id)}">${ic('cpu')}<span class="g t">${esc(m.label)}</span>${m.id===M().model?.id?ic('check'):''}</button>`).join('')}</div>`],
 quiet:()=>{const[a,b]=(M().settings?.quiet_hours||'23:00-07:00').split('-');return['Quiet hours','Reminders and briefs wait until these are over, unless they’re urgent.',`<form data-f="quiet"><div class="two"><label>From<span class="field"><input type="time" name="a" value="${esc(a||'')}" required></span></label><label>To<span class="field"><input type="time" name="b" value="${esc(b||'')}" required></span></label></div><div class="acts w"><button class="btn go p">Save</button></div></form>`]},
 budgetentry:()=>entrySheet(),unione:()=>uniSheet(uniId),unidraft:()=>draftSheet(),
 health:()=>{const h=st?.health||{},d=st?.device||{},r=(i,t,ok)=>`<div class="row">${ic(i)}<span class="g t">${t}</span><span class="val">${offline>1?'Unknown':ok?'Running':'Not answering'}<i class="led ${ok&&offline<2?'on':''}"></i></span></div>`;return['Your Redmi',offline>1?'Can’t reach it right now. Check that Tailscale is on. This is what it last said.':'',`<div class="group"><div class="row">${ic('device-mobile')}<span class="g t">Battery</span><span class="val num">${d.battery!=null?`${esc(d.battery)}%${d.charging?', charging':''}`:'Unknown'}</span></div>${r('chats','Chat and memory',h.bridge)}${r('list-checks','Tasks',h.agent)}${r('discord-logo','Discord',h.discord)}</div>${phone()}`]},
 voice:()=>['Voice','How Toad sounds on a call. A change starts with the next call.',`<div class="group">${voices.map((v,i)=>`<button class="row p" data-a="voice1:${i}">${ic('waveform')}<span class="g t">${v[0]}</span>${i===mine()?ic('check'):''}</button>`).join('')}</div>`],
 notify:()=>['Notifications',bell===1?'Toad tells you when it replies, finishes something or needs you. Quiet hours still count.':why()||'Toad can tell you when it replies, finishes something or needs you.',`<div class="acts w">${bell===1?btn('belltest','Send a test','go')+btn('belloff','Turn off'):why()?'':btn('bellon','Turn on','go','bell')}</div>`],
 secure:()=>['Open Toad’s secure address','Calls, notifications and opening without a connection only work there. You sign in again once, then add it to your Home Screen from that page.',home2?`<div class="acts w"><a class="btn go p" href="${esc(home2)}">Open it</a></div>`:'<p class="empty">It isn’t set up yet.</p>'],
 create:()=>['Make something','Toad works on it as a task. The file turns up here when it’s done.',`<form data-f="newmake"><div class="field"><input id="mk" placeholder="Notes from my last lecture" aria-label="Describe what to make" autocomplete="off" enterkeyhint="go"></div><div class="acts w"><button class="btn go p">Make it</button></div></form>`]};
const prefill=t=>{A.chan(here());const m=$('msg');m.value=t;grow(m);sync();m.focus();m.setSelectionRange(t.length,t.length)};
const mem=(key,b,f)=>once(key,async()=>{await api('memory',b);if(f)f();bump();build();refresh();poll()});
// Ticking off a Google Task, with Undo.
const tick=id=>once(id,async()=>{const t=task(id);if(!t?.tid)return;const x=st.todos.find(d=>d.id===t.tid),put1=l=>{st.todos=l;bump();build();refresh()};
  hide();put1(st.todos.filter(d=>d!==x));hop();
  try{await api(`todos/${t.tid}/done`,{},40000)}catch(e){put1([...st.todos,x]);throw e}
  toast('Done','Undo',()=>once(id,async()=>{mine1.add(t.tid);put1([...st.todos,x]);await api(`todos/${t.tid}/undo`,{},40000)}),7000)});
// Search looks through everything on the phone, not just what is on screen.
const found={q:'',r:[],ok:0};let findT;
const find=s=>{s=s.trim();if(found.q!==s){Object.assign(found,{q:s,ok:s.length<2,r:[]});clearTimeout(findT);if(s.length>1)findT=setTimeout(async()=>{let r=[];try{r=(await api('search?q='+encodeURIComponent(s))).results}catch(e){toast(e.message)}if(found.q===s){Object.assign(found,{r,ok:1});refresh()}},250)}return found.ok?found.r:null};
const seeMsg=(id,m)=>{A.chan(id);if(c.ch!==id)return;begin=null;clearTimeout(otick);chat();c.soon(()=>{refresh();c.reveal(full.find(x=>x.n===(alias.get(m)||'m'+m)||x.n.startsWith(`m${m}.`))?.n)})};
const foundRows=()=>{const rows=(k,n)=>{const l=found.r.map((r,i)=>[r,i]).filter(([r])=>r.type===k&&!(k==='task'&&task('g'+r.id)?.title.toLowerCase().includes(found.q.toLowerCase())));return l.length?sec(n,l.map(([r,i])=>`<button class="row p" data-a="found:${i}">${ic(k==='task'?'check':r.role==='user'?'chat-circle':'chats')}<span class="g"><span class="t one">${esc(r.type==='task'?first(r.title):r.role==='user'||isCall({kind:'notice',title:r.title})?first(r.text):lead(r.text)||lead(r.title))}</span><span class="s">${k==='message'&&r.ch&&c.chan(String(r.ch))?`<bdi>${esc(cut(c.chan(String(r.ch)).name,28))}</bdi> · `:''}${dayName(ms(r.at))} ${hm(ms(r.at))}</span></span></button>`).join('')):''};return rows('message','Chats')+rows('task','Older tasks')};
// Do it, Later or No thanks. After No thanks, one tap also saves a rule for that sender.
const sug=(id,action)=>once(id,async()=>{const s=task(id)?.s;if(!s)return;const r=await api(`suggestions/${s.id}/${action}`,{});if(action==='later')s.status='later';else st.suggestions=st.suggestions.filter(x=>x.id!==s.id);
  bump();hide();build();refresh();
  if(r.id)mine1.add('g'+r.id);if(action==='start')toast('Toad is on it','View',()=>poll().then(()=>A.task('g'+r.id)));
  else if(action==='later')toast('Saved for later');
  else if(/^[^\s@]+@[^\s@]+$/.test(s.sender))toast('Dismissed','Ignore sender',()=>mem('ig',{add_rules:[{kind:'rule',content:`Don’t suggest anything about email from ${s.sender}.`}]},()=>toast('Saved to your rules')));
  else toast('Dismissed');
  poll()});
const putBack=id=>once(id,async()=>{const s=task(id)?.s;if(!s)return;await api(`suggestions/${s.id}/reopen`,{});bump();s.status='new';hide();build();refresh();toast('Back with your suggestions');poll()});
/* ── Budget ──
   The numbers come from the Budget sheet. Entries go through the same checks and workflow as the form in Discord, without any AI. */
const bud={d:null,m:'',err:'',busy:0,at:0};let ent=null,budList='spent';
const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'],months=()=>{const n=new Date(),l=[];for(let i=0;i<12;i++){const d=new Date(n.getFullYear(),n.getMonth()-i,1);l.push(`${MON[d.getMonth()]} ${d.getFullYear()}`)}return l};
const rs=n=>`${n<0?'−':''}Rs ${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
/* silent: nobody asked, so it shows nothing until the numbers are there, and a failure keeps the ones on screen */
const budOpen=()=>stack.some(s=>s.name==='Budget'),typing=()=>c.sheetFn===sheets.budgetentry;
async function budLoad(silent){const m=bud.m;bud.busy=m||'now';bud.rev=st?.budget_rev;if(budOpen()&&!silent)refresh();
  try{const d=await api('budget'+(m?'?month='+encodeURIComponent(m):''));if(bud.m!==m)return;bud.d=d;bud.at=Date.now();bud.err=d.budget?'':m?`Can’t open ${m}. Your Budget sheet may not have a page for it.`:'Your Budget sheet can’t be read right now.'}
  catch(e){if(bud.m!==m)return;bud.at=Date.now();if(!silent)bud.err=e.message}finally{if(bud.m===m){bud.busy=0;if(!silent||!typing())refresh()}}}
/* The Budget screen keeps up by itself: at once when something is saved or sorted elsewhere, and every minute for changes made in the sheet */
const budKeep=()=>{if(signed&&!document.hidden&&budOpen()&&!typing()&&!bud.busy&&(bud.rev!==st?.budget_rev||Date.now()-bud.at>6e4))budLoad(1)};setInterval(budKeep,5e3);
const kind={expense:'Expense',lending:'Lending',transfer:'Transfer'};
const money=(t,s,v,i='')=>`<div class="row">${i?ic(i):''}<span class="g"><span class="t">${esc(t)}</span>${s?`<span class="s">${esc(s)}</span>`:''}</span><span class="val num">${v}</span></div>`;
const budScreen=el=>{const d=bud.d,b=d?.budget,P=d?.pending||[],top=Math.max(1,...(b?.categories||[]).map(x=>x.spent)),L=b?.[budList]||[];
  page(el,head('Budget',`<button class="glass round p" data-a="budadd" aria-label="Add an entry">${ic('plus')}</button>`),`
  <div class="pt"><button class="btn p" data-a="budmonth">${esc(bud.m||b?.month||months()[0])}${ic('caret-down',13)}</button><button class="link p" data-a="budagain">${bud.busy?'Loading…':'Refresh'}</button></div>
  ${bud.err?`<p class="empty">${esc(bud.err)}</p>`:b?.stale?'<p class="empty">Your sheet can’t be read right now. These are the last numbers.</p>':''}
  ${P.length?sec('Needs sorting',P.map(p=>`<button class="mini p" style="padding:12px 16px;margin-bottom:8px" data-a="budopen:${esc(p.id)}"><span class="g"><span class="t">${esc(p.amount>0?rs(p.amount):'Amount not known')}${p.item?` · ${esc(cut(p.item,50))}`:''}</span><span class="s">${{open:`${esc(p.from||'From an alert')} · ${esc(dayName(p.date+'T12:00'))}`,saving:'Saving to your sheet…',unsure:'Not confirmed. Check your sheet first'}[p.state]}</span></span>${ic('caret-right',14)}</button>`).join('')):''}
  ${b?`<div class="sums"><div><span class="s">Spent</span><b class="num">${rs(b.expenses)}</b></div><div><span class="s">Earned</span><b class="num">${rs(b.income)}</b></div><div><span class="s">Kept</span><b class="num">${rs(b.saved)}</b></div></div>
  ${sec('What you have',`<div class="group">${b.accounts.map(a=>money(a.name,'',rs(a.balance))).join('')}${b.worth?money('Altogether','',rs(b.worth)):''}</div>`)}
  ${b.categories.length?sec('Where it went',`<div class="group">${[...b.categories].sort((x,y)=>y.spent-x.spent).map(x=>`<div class="row"><span class="g"><span class="cat"><span class="t">${esc(x.name)}</span><span class="val num">${rs(x.spent)}</span></span><span class="meter" style="display:block"><i style="width:${Math.max(2,Math.round(x.spent/top*100))}%"></i></span></span></div>`).join('')}</div>`):''}
  ${b.people.length?sec('Between you and others',`<div class="group">${b.people.map(x=>money(x.name,x.net>0?'Owes you':'You owe',rs(Math.abs(x.net)))).join('')}</div>`):''}
  ${sec('Latest',`${segs('budlist',['Spent','Moved','Lent'],budList[0].toUpperCase()+budList.slice(1))}<div class="group" style="margin-top:10px">${L.map(x=>money(x.title||'No name',[x.date,x.sub].filter(Boolean).join(' · '),rs(x.amount))).join('')||'<p class="empty">Nothing this month.</p>'}</div>`)}`:bud.busy?'<p class="empty">Reading your Budget sheet…</p>':''}`)};
/* The form keeps what was typed when it is drawn again: ent is what was there at the last change of its shape */
const picks=(n,l,o,v)=>`<label>${l}<span class="field"><select name="${n}" aria-label="${l}">${o.map(x=>`<option${x===v?' selected':''}>${esc(x)}</option>`).join('')}</select>${ic('caret-down',12)}</span></label>`;
const fld=(n,l,v,x='')=>`<label>${l}<span class="field"><input name="${n}" value="${esc(v??'')}" autocomplete="off" ${x}></span></label>`;
function entrySheet(){const e=ent,o=bud.d?.options;if(!e||!o)return['Add an entry','','<p class="empty">Loading…</p>'];const t=e.entry_type;
  return[e.id?'Sort this payment':'Add to your budget',e.id&&e.question?one(e.question):'',`<form data-f="entry" class="fields">${segs('enttype',Object.values(kind),kind[t])}
  <div class="two">${fld('amount','Amount in rupees',e.amount||'','inputmode="decimal" enterkeyhint="next" placeholder="0"')}${fld('date','Date',e.date,`type="date" max="${esc(bud.d.today)}"`)}</div>
  ${t==='expense'?fld('item','What for',e.item,'maxlength="120" enterkeyhint="done"')+picks('category','Category',o.categories,e.category)+picks('account','Paid from',o.accounts,e.account)
   :t==='lending'?fld('person','Who with',e.person,'maxlength="80" enterkeyhint="done"')+picks('lending_type','What happened',o.lending_types,e.lending_type)+picks('account','Account',o.accounts,e.account)
   :picks('from_account','From',o.accounts,e.from_account)+picks('to_account','To',o.accounts,e.to_account)}
  ${fld('notes','Note (optional)',e.notes,'maxlength="300" enterkeyhint="done"')}
  <div class="acts w"><button class="btn go p" ${e.busy?'disabled':''}>${e.busy?'Saving…':'Save'}</button>${e.id?btn('budskip:'+e.id,'Skip it'):''}</div></form>`]}
const entryRead=()=>{const f=q('#sbody form[data-f=entry]');if(f&&ent)for(const x of f.elements)if(x.name)ent[x.name]=x.value};
function entryOpen(p){ent=p?{...p,key:''}:{entry_type:'expense',amount:'',date:bud.d?.today||'',item:'',category:'Food & Groceries',account:'Cash',from_account:'Current Account',to_account:'Cash',person:'',lending_type:'Lent',notes:'',key:crypto.randomUUID()};sheet(sheets.budgetentry)}
async function entrySave(){if(!ent||ent.busy)return;entryRead();const e=ent,amount=Number(String(e.amount).replace(/[,\s]|rs\.?|pkr/gi,'')),bad=(t,n)=>{toast(t);q(`#sbody [name=${n}]`)?.focus()};
  if(!(amount>0)){bad('Write the amount in numbers','amount');return}if(!e.date){bad('Choose a date','date');return}
  if(e.entry_type==='expense'&&!String(e.item).trim()){bad('Write what it was for','item');return}if(e.entry_type==='lending'&&!String(e.person).trim()){bad('Write who it was with','person');return}
  if(e.entry_type==='transfer'&&e.from_account===e.to_account){bad('Choose two different accounts','to_account');return}
  e.busy=1;refresh();
  try{const{busy,key,id,...entry}=e,r=await api('budget/entry',{...(id?{pending_id:id}:{key}),entry:{...entry,amount}},60000);if(ent===e){ent=null;hide()}toast(r.saved?'Saved to your budget':'Sent. It isn’t in your sheet yet, so check in a minute');bump();poll();budLoad()}
  // Trying again is safe: the same entry has the same key, so the phone saves it once
  catch(x){e.busy=0;if(ent===e)refresh();if(x.status===409){ent=null;hide();budLoad()}sorry(x)}}

/* ── University ── */
let uniId='';const kinds1={assignment:'Assignment',quiz:'Quiz',exam:'Exam',project:'Project',announcement:'Notice'};
const time12=t=>{const[h,m]=t.split(':');return`${h%12||12}:${m} ${h<12?'AM':'PM'}`};
const uniLine=u=>[u.course,kinds1[u.type]||u.type&&u.type[0].toUpperCase()+u.type.slice(1),u.due&&`due ${low(/^\d{4}-\d\d-\d\d/.test(u.due)?dayName(u.due.slice(0,10)+'T12:00'):u.due)}${u.time?`, ${time12(u.time)}`:''}`].filter(Boolean).join(' · ');
const uniScreen=el=>{const l=[...st?.uni||[]].sort((a,b)=>(a.due||'9').localeCompare(b.due||'9'));page(el,head('University'),(l.length?l.map(u=>`<button class="mini p" style="padding:12px 16px;margin-bottom:8px" data-a="unisee:${esc(u.id)}"><span class="g"><span class="t">${esc(u.title)}</span><span class="s">${esc(uniLine(u))}</span></span>${ic('caret-right',14)}</button>`).join(''):'<p class="empty">Nothing open. New coursework from your university email shows up here.</p>')+examPart())};
/* From the newest datesheet, by email or sent to Toad */
const examPart=()=>{const x=st?.exams;return x?sec('Your exams',`<div class="group">${x.exams.map(e=>`<div class="row"><span class="g"><span class="t">${esc(e.course)}</span><span class="s">${esc([/^\d{4}-\d\d-\d\d$/.test(e.date)?dayName(e.date+'T12:00'):e.day,e.time,e.room].filter(Boolean).join(' · '))}</span></span></div>`).join('')}</div><div class="acts w">${x.asked?'':btn('examadd','Add to my tasks','go')}${x.planning?'<p class="empty">Toad is making your study plan…</p>':btn('examplan','Make a study plan')}</div>`):''};
function uniOpen(id){uniId=id;sheet(sheets.unione)}
function uniSheet(id){const u=st?.uni.find(u=>u.id===id);if(!u)return['Already handled','This one is done or dismissed.',''];uniId=id;const w=(a,i,t,s)=>`<button class="row p" data-a="uniwork:${a}" ${u.busy.includes(a)?'disabled':''}>${ic(i)}<span class="g"><span class="t">${t}</span><span class="s">${u.busy.includes(a)?'Toad is working on it':s}</span></span></button>`;
  return[u.title,uniLine(u),`${u.summary?`<div class="read md">${soft(u.summary)}</div>`:''}${u.from?okNote('envelope-simple',u.from):''}${u.files.length?okNote('file-text',u.files.join(', ')):''}
  ${u.url?`<div class="acts w"><a class="btn p" href="${esc(u.url)}" target="_blank" rel="noopener noreferrer">Open in Classroom</a></div>`:''}
  <div class="group" style="margin:14px 0">${w('kickstart','play','Get me started','A first draft or starter work, saved as a file')}${w('notes','note','Study notes','Notes with practice questions, saved as a file')}${w('subtasks','list-checks','Split into steps','Dated steps for your list. You approve them first')}</div>
  <div class="acts w">${btn('unido:done','Mark done','go')}${u.to?btn('unireply','Write a reply'):''}${btn('unido:dismiss','Dismiss')}</div>`]}
function draftSheet(){const u=st?.uni.find(u=>u.id===uniId);if(!u)return['Already handled','',''];return['Write a reply',`To ${u.to}. It’s saved as a draft in your university Gmail, not sent.`,`<form data-f="unidraft:${esc(u.id)}" class="fields">${fld('subject','Subject',u.subject,'maxlength="150"')}<label>Message<span class="field long"><textarea name="text" rows="7">${esc(u.reply)}</textarea></span></label><div class="acts w"><button class="btn go p">Save draft</button></div></form>`]}
function draftSave(f,id){const subject=f.elements.subject.value.trim(),text=f.elements.text.value.trim();if(!subject||!text){toast('Write a subject and a message');return}const b=q('.acts button',f);if(b.disabled)return;b.disabled=true;
  api(`uni/${id}/draft`,{subject,text},45000).then(r=>{hide();toast(r.done?'Saved in your Gmail drafts':'Sent. Check your Gmail drafts in a minute')}).catch(e=>{b.disabled=false;sorry(e)})}

/* ── The phone ── */
let stat=null,stating=0;
async function phoneLoad(again){if(stating)return;stating=1;if(again)refresh();try{stat={...await api('status',null,40000),at:Date.now()}}catch(e){stat={...stat,err:e.message}}stating=0;if(c.sheetFn)refresh()}
const gb=mb=>mb>=1000?`${(mb/1024).toFixed(1)} GB`:`${Math.round(mb)} MB`;
function phone(){const x=stat?.metrics,m=stat?.memory,r=(i,t,v,s='')=>`<div class="row">${ic(i)}<span class="g"><span class="t">${t}</span>${s?`<span class="s">${s}</span>`:''}</span><span class="val num">${v}</span></div>`;
  if(!stat||!m&&stating)return'<p class="empty">Checking the phone…</p>';if(!m)return`<p class="empty">${esc(stat.err||'')}</p>`;
  const used=m.total_mb-m.free_mb,known=m.parts.reduce((n,p)=>n+p.mb,0),t=x?.battery?.temperature;
  return`${stat.issues.length?`<div style="margin-top:12px">${stat.issues.map(i=>okNote('shield-check',i.message,'warn')).join('')}</div>`:''}
  ${m.total_mb?sec('Memory',`<div class="group"><div class="row"><span class="g"><span class="cat"><span class="t">In use</span><span class="val num">${gb(used)} of ${gb(m.total_mb)}</span></span><span class="meter" style="display:block"><i style="width:${Math.round(used/m.total_mb*100)}%"></i></span></span></div>${m.parts.map(p=>money(p.name,'',gb(p.mb))).join('')}${used>known?money('Android and other apps','',gb(used-known)):''}${saver()}</div>`):''}
  ${x?sec('Phone',`<div class="group">${Number.isFinite(+x.disk_use_pct)?r('stack','Storage',`${esc(x.disk_use_pct)}% full`,x.disk_avail_gb!=null?`${esc(x.disk_avail_gb)} GB free`:''):''}${t!=null&&t!==''?r('gauge','Battery temperature',`${esc(Math.round(t*10)/10)}°C`):''}${r('globe','Internet',x.internet_ok?'Working':'Not working')}${x.uptime_str?r('clock','Running for',esc(x.uptime_str)):''}</div>`):'<p class="empty">The rest can’t be checked right now.</p>'}
  <div class="acts w">${btn('phone',stating?'Checking…':'Check again','','arrow-clockwise')}</div>`}
const tools=()=>({
 budget(x,y,el){drawer(false);if(stack.some(s=>s.name==='Budget'))return;if(!bud.d||Date.now()-bud.at>6e4||bud.rev!==st?.budget_rev)budLoad();push('Budget',budScreen,el)},
 budagain(){if(!bud.busy)budLoad()},budmonth(x,y,el){menu(el,months().slice(0,8).map((m,i)=>['',m,()=>{bud.m=i?m:'';bud.d&&(bud.d.budget=null);bud.err='';budLoad()},(bud.m||months()[0])===m]))},
 budlist(v){budList=v.toLowerCase();refresh()},budadd(){if(!bud.d){toast('Still loading your budget');return}entryOpen()},
 budopen(id){const p=bud.d?.pending.find(p=>p.id===id);if(!p)return;if(p.state==='saving'){toast('Still saving');return}if(p.state==='unsure')toast('Check your sheet first. It may already be there');entryOpen(p)},
 enttype(v){entryRead();ent.entry_type=Object.keys(kind).find(k=>kind[k]===v);refresh()},
 budskip:id=>once('skip'+id,async()=>{await api(`budget/${id}/skip`,{});ent=null;hide();if(bud.d)bud.d.pending=bud.d.pending.filter(p=>p.id!==id);toast('Skipped. It isn’t in your budget');bump();poll();refresh()}),
 uni(x,y,el){drawer(false);push('University',uniScreen,el)},unisee:id=>uniOpen(id),unireply:()=>sheet(sheets.unidraft),
 unido(a){const id=uniId;once('uni'+id,async()=>{toast(a==='done'?'Marking it as done…':'Dismissing…');const r=await api(`uni/${id}/${a}`,{},45000);hide();if(r.done){const u=st.uni.find(u=>u.id===id);st.uni=st.uni.filter(u=>u.id!==id);if(a==='done'&&u?.google_id)st.todos=st.todos.filter(t=>t.id!==u.google_id)}bump();build();refresh();toast(a==='dismiss'?'Dismissed':r.done?'Done':'Sent. It can take a minute');if(a==='done')hop();poll()})},
 examadd(){const id=st?.exams?.id;if(id)once('ex'+id,async()=>{await api(`exams/${id}/add`,{},45000);st.exams={...st.exams,asked:true};refresh();toast('Say yes in the chat and they’re added');bump();poll()})},
 examplan(){const id=st?.exams?.id;if(id)once('ep'+id,async()=>{await api(`exams/${id}/plan`,{},45000);st.exams={...st.exams,planning:true};refresh();toast('On it. The plan will be in the chat');bump();poll()})},
 uniwork(a){const id=uniId,u=st.uni.find(u=>u.id===id);if(!u||u.busy.includes(a))return;once('uw'+id+a,async()=>{u.busy=[...u.busy,a];refresh();try{await api(`uni/${id}/${a}`,{},45000)}catch(e){u.busy=u.busy.filter(x=>x!==a);throw e}hide();toast(a==='subtasks'?'On it. You’ll be asked before they’re added':'On it. The file will be in Make and the chat');bump();poll()})}});
const theme0=A.theme,chan0=A.chan;
const Acts={
 chan(id){if(c.voice&&id!=='all'){drawer(false);toast('Finish the call first. It’s in the main chat');return}chan0(id)},
 chanmenu(id,x,el){menu(el,[['pencil-simple','Rename',()=>A.renchan(id)],['folder','Archive',()=>archive(id)]])},
 renchan(id){const x=c.chan(id);if(!x)return;const h=chanForm('renchan:'+id,x,'Save');sheet(()=>['Rename channel','',h])},archive:id=>archive(id),
 ideayes(i){const x=st.channel_ideas[i];if(x)addChan(x.name)},
 ideano(i){const x=st.channel_ideas[i];if(x)once('idea'+x.name,async()=>{await api('channels/dismiss',{name:x.name});bump();st.channel_ideas=st.channel_ideas.filter(y=>y!==x);c.chrome();poll()})},
 always(id){const a=st.approvals.find(a=>a.id===id);if(a&&canAllow(a))sheet(()=>allowSheet(a.action_type,id))},
 allowon:(k,id)=>once('perm'+k,async()=>{await api('permissions',{action_type:k,on:true});bump();const p=perm(k);if(p)p.on=true;hide();refresh();toast('Allowed. You can change it in Settings');if(id&&st.approvals.some(a=>a.id===id&&a.status==='pending'))decide(id,'yes');else poll()}),
 perm1(k){if(!perm(k)?.on){sheet(()=>allowSheet(k));return}once('perm'+k,async()=>{await api('permissions',{action_type:k,on:false});bump();const p=perm(k);if(p)p.on=false;refresh();toast(asks[k]?'Toad asks first again in the chat':'Toad asks first again');poll()})},
 putback:id=>putBack(id),
 note(){if(!isSecureContext){sheet(sheets.secure);return}if(call.live||noting)return;noting=1;getReady('note');document.activeElement?.blur();box().classList.add('rec');note1.start()},
 notex:()=>noteClose(),notetext:()=>noteDone(0),notesend:()=>noteDone(1),
 talk(){if(noting)return;if(!isSecureContext){sheet(sheets.secure);return}if(call.live)return;A.chan('all');go('chat');talks=[...talks.filter(x=>x.end),{log:[]}];c.stage(1);getReady('call');call.start()},
 hush(){call.end()},mute(){call.mute()},tapcall(){call.tap()},backcall(){hide();home();go('chat')},
 voice:()=>sheet(sheets.voice),voice1(i){try{localStorage.setItem('toad-voice',i)}catch{}refresh()},
 notify:()=>sheet(isSecureContext?sheets.notify:sheets.secure),bellon:()=>once('bell',ring1),belloff:()=>once('bell',async()=>{belled('off');await api('push',{on:false});const s=await(await navigator.serviceWorker.ready).pushManager.getSubscription();await s?.unsubscribe();bell=0;refresh()}),belltest:()=>once('bell',async()=>{await api('push/test',{},60000);toast('Sent. It should appear in a moment')}),
 pause1(){const on=!M().settings?.paused;mem('paused',{set_settings:{paused:on}},()=>{(M().settings||={}).paused=on;toast(on?'Paused':'Background work is on again')})},
 none(){},yes:id=>decide(id,'yes'),no:id=>decide(id,'no'),
 resend(n){const o=out.find(o=>o.n===n);if(o?.bad)send(o.text,0,o)},
 filemenu(id,x,el){const a=artOf(id);menu(el,[['arrow-down','Download',()=>{const l=document.createElement('a');l.href=`/api/file?${q2(a)}&download=1`;l.download=a.file;document.body.append(l);l.click();l.remove()}],[a.pin?'star-fill':'star',a.pin?'Unpin':'Pin to the top',()=>once('pin'+id,async()=>{a.pin=!a.pin;refresh();try{await api('files/pin',{dir:a.dir,name:a.file,on:a.pin});bump();toast(a.pin?'Pinned':'Unpinned')}catch(e){a.pin=!a.pin;refresh();throw e}})],['chat-circle','Talk about it in the chat',()=>prefill(`About the file ${a.dir}/${a.file}: `)]])},
 fileundo:id=>once('undo'+id,async()=>{const a=artOf(id);refresh();await api('files/undo',{dir:a.dir,name:a.file},70000);bump();await poll();toast('Went back one version')}).finally(refresh),
 tick:id=>tick(id),found(i){const r=found.r[i];if(!r)return;if(r.type==='task'&&task('g'+r.id))return A.task('g'+r.id);
  const w=K(r.ch),inn=r.type==='message'&&c.chan(w)?w:'';if(inn&&st.messages.some(m=>String(m.id)===String(r.id))){seeMsg(inn,String(r.id));return}
  sheet(()=>[r.type==='task'?cut(r.title,110):one(r.title)||(r.role==='user'?'You':'Toad'),`${dayName(ms(r.at),1)} ${hm(ms(r.at))}`,(r.role==='user'?`<p class="read">${esc(r.text)}</p>`:`<div class="read md">${isCall({kind:'notice',title:r.title})?spoken(r.text):soft(r.text)}</div>`)+(inn&&inn!=='all'?`<div class="acts w">${btn('chan:'+inn,`Open ${esc(cut(c.chan(inn).name,28))}`)}</div>`:'')])},
 start:id=>sug(id,'start'),later:id=>sug(id,'later'),dismiss:id=>sug(id,'dismiss'),
 stop:id=>once('t'+id,async()=>{await api(`tasks/${id}/stop`,{});bump();hide();toast('Stopped');await poll()}),
 resume:id=>once('t'+id,async()=>{await api(`tasks/${id}/resume`,{});bump();hide();toast('Toad is carrying on');await poll()}),
 again(id){const t=st.tasks.find(t=>String(t.id)===String(id));hide();if(t)start(t.goal,null,task('g'+id)?.ch,true)},
 todo(id){const t=task(id);hide();if(t)start(`${t.title}${t.notes?`\n\nNotes: ${t.notes}`:''}${t.due?`\n\nDue: ${new Date(t.dueAt).toDateString()}`:''}\n\nThis is on my Google Tasks list. Do as much of it as you can.`,null,'all',true)},
 alltasks:()=>toTasks(),allmade(){home();go('make')},
 tpl(i){start(made[i][3])},create:()=>sheet(sheets.create),
 art:(id,x,el)=>{const s=!!c.sheetFn;hide();openArt(+id,s?null:q('.thumb',el)||el)},
 routines:()=>toTasks('Scheduled'),memory:()=>{drawer(false);sheet(sheets.memory)},rules:()=>{drawer(false);sheet(sheets.rules)},skills:()=>{drawer(false);sheet(sheets.skills)},health:()=>{drawer(false);phoneLoad();sheet(sheets.health)},phone:()=>phoneLoad(1),
 saver1(){const on=!M().settings?.save_memory;mem('saver',{set_settings:{save_memory:on}},()=>{(M().settings||={}).save_memory=on;toast(on?'Saving memory':'Replies will start faster again')})},
 bellno(){try{localStorage.setItem('toad-bell-no','1')}catch{}refresh()},
 ...tools(),
 model:()=>sheet(sheets.model),quiet:()=>sheet(sheets.quiet),profile:()=>sheet(sheets.profile),
 forget(id,x,el){menu(el,[['trash','Delete this',()=>mem('r'+id,{delete_rule_ids:[+id]},()=>st.memory.rules=st.memory.rules.filter(r=>String(r.id)!==String(id)))]])},
 unrem(id,x,el){menu(el,[['trash','Cancel this reminder',()=>once('u'+id,async()=>{await api(`reminders/${id}/cancel`,{});st.memory.reminders=st.memory.reminders.filter(r=>String(r.id)!==String(id));bump();build();refresh();poll()})]])},
 newrem:()=>newRem(),newchan(){sheet(sheets.newchan)},skill(i){prefill(`Use the ${M().skills[i].name.replace(/-/g,' ')} skill: `)},
 model1:id=>mem('model',{set_settings:{model_profile:id}},()=>{const m=M().models.find(m=>m.id===id);if(m)st.memory.model=m}),
 run:w=>{if(gone.has('run:'+w))return;once('run:'+w,async()=>{refresh();const r=await api('run',{what:w});const t=r.text||r.summary;if(typeof t==='string'&&t)sheet(()=>['Your Redmi','',`<div class="read md">${soft(t)}</div>`]);else toast(w==='briefing'?'On its way. It’ll be in the chat':w==='checkin'?'Looking. Anything found shows up in Tasks':'Started. It takes a few minutes');poll()}).finally(refresh)},
 theme(t){t=t.toLowerCase();theme0(t);try{localStorage.setItem('toad-theme',t)}catch{}},
 plus(x,y,el){menu(el,[['image','Photos',()=>file('image/*')],['camera','Camera',()=>file('image/*','environment')],['paperclip','Files',()=>file('')]])},
 unatt(i){c.atts.splice(i,1);c.chrome();sync()},
 erase:()=>{wipe.reminders=wipe.backups=0;sheet(sheets.erase)},erase1:()=>{wipe.reminders^=1;refresh()},erase2:()=>{wipe.backups^=1;refresh()},
 async signout(){try{await api('logout',{})}catch(e){if(e.net){toast(e.message);return}}gate('in','',1)}};
A.theme=Acts.theme;

/* Attachments go up straight away, so sending is quick */
const b64=f=>new Promise((y,n)=>{const r=new FileReader();r.onload=()=>y(String(r.result).split(',')[1]||'');r.onerror=n;r.readAsDataURL(f)});
const uploading=()=>c.atts.some(a=>a.busy);
async function pick(files){const L=c.atts;/* the chat they were picked in, even if another one is opened meanwhile */for(const f of files){
  if(L.length>=3){toast('Three files at a time');break}
  if(f.size>15*1024*1024){toast(`${f.name} is over 15 MB`);continue}
  const a={up:null,name:f.name,busy:1,toString(){return this.busy?`${this.name}, uploading`:this.name}};L.push(a);c.chrome();sync();
  a.done=(async()=>{try{const r=await api('upload',{filename:f.name,content_base64:await b64(f)},180000);a.up=r.id;a.busy=0}
   catch(e){const i=L.indexOf(a);if(i>=0)L.splice(i,1);toast(e.status===401?'Sign in again first':`${f.name} didn’t upload`)}finally{c.chrome();sync()}})()}}

async function submit(f,i,v){askAt=T0();const[n,id]=(f.dataset.f||'').split(':');
  if(f.id==='gatef'){enter(f);return}
  if(f.id==='dock-chat'){if(!v&&!c.atts.length){i.focus();return}if(uploading()){toast('Still uploading');return}i.value='';grow(i);send(v);sync();return}
  if(n==='quiet'){const a=f.elements.a.value,b=f.elements.b.value;if(a&&b)mem('quiet',{set_settings:{quiet_hours:`${a}-${b}`}},()=>{M().settings.quiet_hours=`${a}-${b}`;hide();toast('Quiet hours saved')});return}
  if(n==='entry'){entrySave(f);return}if(n==='unidraft'){draftSave(f,id);return}
  if(n==='newrem'){saveRem(f);return}
  if(!v){i.focus();return}
  if(n==='newchan'){sendForm(f,()=>newChan(v,f.elements.about.value.trim()));return}
  if(n==='renchan'){const about=f.elements.about.value.trim(),name=v.replace(/\s+/g,' ');sendForm(f,async()=>{await api('channels/'+id,{name,about});bump();const x=st.channels.find(x=>String(x.id)===id);if(x)Object.assign(x,{name,about});hide();build();refresh();poll()});return}
  if(f.id==='dock-task'){i.value='';grow(i);start(v,i);return}
  if(n==='newmake'){hide();start(`Make this and save it as a file: ${v}`);return}
  if(n==='askover'){i.value='';A.chan(c.ch);send(v);return}
  if(n==='askfile'){const a=artOf(id);i.value='';grow(i);
    // A file made here can be changed, and only a task can do that. Its answer comes to the chat.
    if(a.edit){start(`About the file ${a.dir}/${a.file}: ${v}\n\nIf this asks for a change, change that file with edit_file.`,i,here());return}
    A.chan(here());send(`About the file ${a.dir}/${a.file}: ${v}`);return}
  if(n==='answer'||n==='steer'){const b=q('button',f);if(b.disabled)return;b.disabled=true;
    try{await api(`tasks/${id}/${n}`,{text:v});bump();i.value='';i.blur();hide();toast(n==='answer'?'Thanks. Toad is carrying on':'Toad will use that from its next step');await poll()}catch(e){b.disabled=false;hide();sorry(e)}return}
  if(n==='erase'){if(v!=='DELETE'){toast('Type DELETE in capitals to confirm');return}
    once('erase',async()=>{toast('Deleting…');await api('erase',{confirm:v,reminders:!!wipe.reminders,backups:!!wipe.backups},130000);try{localStorage.removeItem('toad-read');sessionStorage.removeItem('toad-place')}catch{}signed=false;location.reload()});return}
  if(n==='addmem'||n==='addrule'){const kind=n==='addmem'?'fact':'rule';i.value='';once(n,async()=>{await api('memory',{add_rules:[{kind,content:v}]});bump();await poll()})}}

/* ── Calls ──
   What is said shows up in the chat as it is said. The saved messages take its place after the call. */
let talks=[],vn=0,home2='';
const voices=[['Willow',1],['Reed',6],['Juniper',3],['Ash',8]],mine=()=>{let i=0;try{i=+localStorage.getItem('toad-voice')||0}catch{}return voices[i]?i:0};
const O=document.createElement('button');O.id='oncall';O.className='glass p';O.dataset.a='backcall';$('app').append(O);
const note={line:'Reconnecting…',mic:'Tap Toad to turn the microphone back on',paused:'Tap Toad to carry on'};
let shown='';
// Words are only ever added at the end of a bubble, so the ones already there hold still
// Levels come many times a second: only a real change goes on
let loud0=0,hear0=false;const loud=v=>{if(v===loud0)return;c.loud=loud0=v;wake()},hears=v=>{if(v===hear0)return;c.hear=hear0=v;wake()};
const onCall=()=>O.classList.toggle('on',!!c.voice&&signed&&(c.tab!=='chat'||stack.length>0));
{const w=new MutationObserver(onCall);for(const e of[$('p-chat'),$('base')])w.observe(e,{attributes:true,attributeFilter:['inert']});w.observe($('screens'),{childList:true})}
const words1=(k,t,r)=>{const g=talks.at(-1)?.log,l=g?.at(-1);if(!g)return;if(l&&l.k===k&&l.r===r&&r)l.t+=' '+t;else g.push({n:'v'+(++vn),at:Date.now(),k,t,r,v:1,files:[]});chat();c.drawLog()};
const call=window.toadCall({voice:()=>voices[mine()][1],on:{
 state(s,p){const v=p?(s==='join'?'join':'listen'):s;if(v+p===shown&&c.voice)return;shown=v+p;if(p||v==='mute'||v==='think'||v==='join')hears(false);if(v!=='join')c.dot=0;c.voice=v;c.capn=note[p]||'';loud(0);
  $('mutei').setAttribute('aria-label',call.muted?'Unmute':'Mute');put($('mutei'),ic(call.muted?'microphone-slash':'microphone'));O.textContent=p==='line'?'Reconnecting…':'On a call with Toad';c.chrome();onCall();wake()},
 level(v){loud(v<.04?0:Math.min(1,Math.round(v*65)/50))},
 hearing(on){hears(!!on&&!call.muted)},
 you:t=>words1('me',t),say:(r,t)=>words1('it',t,r),
 cut(r){const l=talks.at(-1)?.log.findLast(l=>l.r===r);if(l&&!/…$/.test(l.t)){l.t+=' …';chat();c.drawLog()}},
 task(){toast('Toad is on it');poll()},
 ended(w){shown='';loud(0);hears(false);if(c.voice)c.stage(0);onCall();const x=talks.at(-1),done=x?.log.some(l=>l.k==='me');if(done)x.end=Date.now();else talks=[];chat();refresh();
  if(w==='unsupported')sheet(sheets.secure);else if(w==='denied')toast('Toad needs the microphone. Allow it in your browser’s settings for this page');else if(w)toast(w);
  if(done)setTimeout(()=>{bump();poll()},1500)}}});
$('hero').addEventListener('click',()=>call.tap());

/* ── Voice messages ──
   Recorded in the message box, written down by the phone, then sent as a normal message or left to edit. */
const box=()=>q('#dock-chat .box'),bars=[];let noting=0,barN=0,barP=0;
let bar=[];const clock1=t=>{const e=q('#note .clock');if(e.textContent!==t)e.textContent=t};
const noteDraw=()=>(bar.length?bar:bar=qa('#note .bars i')).forEach((e,i,l)=>{e.style.transform=`scaleY(${Math.max(.08,bars[bars.length-l.length+i]||0)})`});
const noteClose=()=>{note1.clear();noting=0;bars.length=0;box().classList.remove('rec','busy');q('#note .clock').textContent='0:00';noteDraw()};
const note1=window.toadNote({on:{
 level(v,t){barP=Math.max(barP,v);if(++barN%2===0){bars.push(barP);barP=0;if(bars.length>60)bars.shift();noteDraw()}clock1(`${Math.floor(t/6e4)}:${String(Math.floor(t/1e3)%60).padStart(2,'0')}`)},
 stopped(){if(!noting)return;if(note1.ms<400){noteClose();return}if(note1.ms>=3e5)toast('That’s the five-minute limit. Send it or turn it into text')},
 failed(w){noteClose();if(w==='unsupported')sheet(sheets.secure);else toast(w==='denied'?'Toad needs the microphone. Allow it in your browser’s settings for this page':w)}}});
async function noteDone(now){if(noting!==1)return;if(now&&uploading()){toast('Still uploading');return}
 note1.stop();if(note1.ms<400){noteClose();return}noting=2;const to=c.ch;/* it goes where Send was pressed, even if another chat is opened while it is written down */box().classList.add('busy');q('#note .clock').textContent='Writing…';
 try{const r=await api('transcribe',{audio:await b64(note1.audio)},120000);if(noting!==2)return;const t=String(r.text||'').trim(),d=c.draft(to);noteClose();
  if(!t){toast('Toad didn’t hear any words');return}
  const all=[d.t.trim(),t].filter(Boolean).join(' ');if(now){c.setDraft(to,{t:'',a:[]});send(all,0,0,{ch:to,a:d.a})}else{c.setDraft(to,{t:all,a:d.a});if(to===c.ch)$('msg').focus()}c.chrome()}
 catch(e){if(noting!==2)return;noting=1;box().classList.remove('busy');q('#note .clock').textContent='Try again';if(e.status===401)noteClose();else toast(e.net?'No connection. Your recording is still here':e.message)}}

/* ── Notifications ── */
let bell=0; // 1 on, 0 off
const apple=/iP(hone|ad|od)/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1),installed=()=>matchMedia('(display-mode:standalone)').matches||navigator.standalone===true;
const why=()=>'PushManager'in window&&'Notification'in window?Notification.permission==='denied'?'Notifications are blocked. Allow them for Toad in your phone’s settings first.':'':apple&&!installed()?'Add Toad to your Home Screen first: tap Share, then Add to Home Screen. Open it from there and turn notifications on.':'This browser can’t show notifications.';
const key8=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),x=>x.charCodeAt());
async function ring1(){if(await Notification.requestPermission()!=='granted'){refresh();return}
  const[{key},reg]=await Promise.all([api('push'),navigator.serviceWorker.ready]);let s=await reg.pushManager.getSubscription();
  const same=s&&s.options.applicationServerKey&&String(new Uint8Array(s.options.applicationServerKey))===String(key8(key));if(s&&!same){await s.unsubscribe();s=null}
  try{s=s||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key8(key)})}catch{throw Error('Notifications couldn’t be turned on here.')}
  await api('push',{subscription:s.toJSON()});bell=1;belled('on');refresh()}
const belled=v=>{try{if(v)localStorage.setItem('toad-bell',v);return localStorage.getItem('toad-bell')}catch{return''}};
/* A device that allowed notifications is connected again by itself: after signing in, and when the phone or the browser lost the connection.
   Only turning them off in Toad stops that. Some browsers want a tap for it, so it is tried once more on the next one. */
let belling=0,bellAt=0;
async function bells(tap){if(!isSecureContext||!signed||belling)return;if(why()){bell=0;belled1=1;refresh();return}belling=1;bellAt=Date.now();
  try{const r=await api('push'),s=await(await navigator.serviceWorker.ready).pushManager.getSubscription();bell=r.on&&s?1:0;
    if(!bell&&Notification.permission==='granted'&&belled()!=='off')await ring1();belled1=1;refresh()}
  catch{belled1=1;if(!tap)addEventListener('click',()=>bells(1),{once:true});refresh()}finally{belling=0}tidy()}
let belled1=0; // 1 once it is known whether they are on
const bellCard=()=>{let no='';try{no=localStorage.getItem('toad-bell-no')}catch{}return belled1&&bell!==1&&!no&&belled()!=='off'&&isSecureContext&&('PushManager'in window||apple&&!installed())?`<div class="mini" style="padding:11px 11px 11px 16px;margin-bottom:18px"><span class="g"><span class="t">Notifications are off</span><span class="s">${why()||'Turn them on to hear about new tasks and answers.'}</span></span>${why()?'':btn('notify','Turn on','go')}${sq('bellno','Not now','x')}</div>`:''};
/* A call or a voice message is about to start: let the phone load speech. It takes a lot of memory, so not before that */
const getReady=w=>{if(isSecureContext&&signed)api('ready',{for:w}).catch(()=>{})};
function tidy(){if(!isSecureContext||!signed)return;navigator.clearAppBadge?.().catch(()=>{});navigator.serviceWorker?.ready.then(r=>r.getNotifications?.()).then(l=>l?.forEach(n=>n.close())).catch(()=>{})}
/* Opened from a notification: go straight to what it was about */
/* ch3: channel 3. A channel that isn't there any more opens the main chat, where its late answers go */
const lost1=x=>/^ch\d/.test(x)?!c.chan(x.slice(2)):/^[agd][\w-]*$/.test(x)&&!task(x);
function openTo(x){if(!signed||!x)return;hide();home();if(x==='tasks'){toTasks();return}if(/^u[\w-]{1,80}$/.test(x)){go('tasks');uniOpen(x.slice(1));return}if(/^d[\w-]{1,200}$/.test(x)){go('tasks');if(task(x))A.task(x);return}if(/^[ag][\w-]{1,64}$/.test(x)&&task(x)){A.chan(task(x).ch);A.task(x)}else A.chan(/^ch\d{1,12}$/.test(x)?x.slice(2):'all')}
function opened(){const x=new URLSearchParams(location.search).get('open');if(x){history.replaceState(null,'','/');openTo(x)}}
navigator.serviceWorker?.addEventListener('message',e=>{if(!e.data?.open)return;const x=String(e.data.open);poll().then(()=>signed&&lost1(x)?poll():0).then(()=>openTo(x))});

/* ── Sign in ── */
const G=document.createElement('section');G.id='gate';G.hidden=true;document.body.insertBefore(G,$('splash'));let gt=null,mode='',lock=0,lt=0;
/* Keep every sign-in field above the on-screen keyboard */
const vv=visualViewport,room=()=>{if(!vv||vv.scale!==1)return;const k=innerHeight-vv.height>120;G.classList.toggle('kb',vv.height<560);G.style.height=k?vv.height+'px':'';G.style.top=k?vv.offsetTop+'px':'';G.style.bottom=k?'auto':''};
vv?.addEventListener('resize',room);vv?.addEventListener('scroll',room);room();
/* The Toad above the passcode keeps its own time, and only while it is there */
let nodding=0,nodAt=0;const nod=t=>{if(!gt||G.hidden){nodding=0;return}requestAnimationFrame(nod);const n=t/1000;if(t-nodAt<30&&n>=gt.g.end)return;gt.draw('idle',n,Math.min(.1,(t-nodAt)/1000),0);nodAt=t};
function gate(m,note='',bye){
  if(m!=='down'){if(bye)kept=null;else if(signed)kept=place1();settled=0;if(call.live)call.end();noteClose();talks=[];signed=false;clearTimeout(timer);st=null;etag='';seen=null;Object.assign(bud,{d:null,err:'',m:'',at:0});ent=null;stat=null;mine1.clear();belled1=0;out=[];read=null;try{sessionStorage.removeItem('toad-place')}catch{}memos.forEach(f=>f());alias.clear();sent.clear();Object.assign(found,{q:'',r:[],ok:0});E=new WeakMap();J=new WeakMap();begin='';full=[];clearTimeout(otick);c.atts=[];tasks.length=arts.length=0;fids.clear();c.blank();c.busy='';hide();drawer(false);while(stack.length)home();document.activeElement?.blur?.();refresh();pill();onCall()}
  mode=m;const f=(n,ph,x)=>`<label class="field"><input name="${n}" placeholder="${ph}" aria-label="${ph}" ${x}></label>`;
  G.innerHTML=`<svg class="toad" viewBox="-50 -50 100 100" aria-hidden="true"></svg><h1>${{new:'Choose a passcode',in:'Enter your passcode',down:'Can’t reach your Redmi'}[m]}</h1>
   <p>${{new:'Run the setup command on your laptop to see the code.',in:'Toad is private to you.',down:'Check that Tailscale is on, and that the phone has internet.'}[m]}</p>
   <form id="gatef" novalidate><input name="username" autocomplete="username" value="toad" tabindex="-1" aria-hidden="true" class="vh" readonly>${m==='new'?f('code','Setup code','type="text" autocomplete="one-time-code" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="next"')+f('passcode','New passcode','type="password" autocomplete="new-password" minlength="6" enterkeyhint="next"')+f('again','Repeat the passcode','type="password" autocomplete="new-password" minlength="6" enterkeyhint="go"'):m==='in'?f('passcode','Passcode','type="password" autocomplete="current-password" enterkeyhint="go"'):''}
   <p class="err" role="alert">${esc(note)}</p><button class="btn go p">${{new:'Set up Toad',in:'Unlock',down:'Try again'}[m]}</button></form>`;
  gt=new Toad(q('svg',G));G.hidden=false;if(!nodding){nodding=1;requestAnimationFrame(nod)}$('root').inert=true;locked()}
function locked(s){if(s)lock=Date.now()+s*1000;clearTimeout(lt);const b=q('button',G),l=Math.ceil((lock-Date.now())/1000);if(!b)return;b.disabled=l>0&&mode==='in';if(l>0&&mode==='in'){q('.err',G).textContent=`Too many tries. Try again in ${l>90?Math.ceil(l/60)+' minutes':l+' seconds'}.`;lt=setTimeout(locked,1000)}else if(/^Too many/.test(q('.err',G)?.textContent||''))q('.err',G).textContent=''}
async function enter(f){const E=q('.err',f),b=q('button',f),v=n=>f.elements[n]?.value||'',bad=(t,n)=>{E.textContent=t;f.elements[n]?.focus()};if(b.disabled)return;
  if(mode==='down'){b.disabled=true;await hello();return}
  if(mode==='new'){if(!v('code').trim())return bad('Enter the setup code.','code');if(v('passcode').length<6)return bad('Use at least 6 characters.','passcode');if(v('again')!==v('passcode'))return bad('The passcodes don’t match.','again')}
  else if(!v('passcode'))return bad('Enter your passcode.','passcode');
  b.disabled=true;E.textContent='';
  try{await api(mode==='new'?'setup':'login',mode==='new'?{code:v('code').trim(),passcode:v('passcode')}:{passcode:v('passcode')});{const t=T0()/1000;gt.g={k:'joy',s:t,end:t+.95}}document.activeElement?.blur?.();await enterApp()}
  catch(e){b.disabled=false;if(e.status===409&&mode==='new'){gate('in','A passcode is already set. Enter it here.');return}
    if(e.status===429){if(mode==='in')locked(e.retry||60);else E.textContent=e.message;return}
    if(mode==='in'){f.elements.passcode.value='';bad(e.status===401?'That’s not it. Try again.':e.message,'passcode')}else bad(e.message,'code')}}
async function enterApp(){signed=true;offline=0;await poll();if(!signed)return;restore();bells();opened();settled=1;c.chrome();G.classList.add('off');$('root').inert=false;setTimeout(()=>{if(signed){G.hidden=true;G.innerHTML='';gt=null}G.classList.remove('off')},420)}
async function hello(){try{const r=await api('session',null,8000);home2=r.secure_url||'';if(r.signed_in)await enterApp();else gate(r.setup?'new':'in')}catch{gate('down')}}

/* A quiet note under the toad when something is unreachable; what's on screen stays */
const P=document.createElement('p');P.id='off';P.className='glass';P.setAttribute('role','status');$('app').append(P);
function pill(){const h=st?.health,t=!signed?'':offline>1?'Can’t reach your Redmi':h&&!h.bridge?'Chat isn’t answering on your Redmi':h&&!h.agent?'Tasks aren’t answering on your Redmi':'';if(t&&P.textContent!==t)P.textContent=t;if(P.classList.contains('on')!==!!t){P.classList.toggle('on',!!t);wake()}}

/* Start */
document.title='Toad';{const m=q('#dock-chat .mic');m.setAttribute('aria-label','Record a voice message');m.title='Voice message';m.dataset.a='note'}
q('#dock-chat .box').insertAdjacentHTML('beforeend',`<div id="note"><button type="button" class="p" data-a="notex" aria-label="Delete the recording">${ic('x')}</button><span class="bars" aria-hidden="true">${'<i></i>'.repeat(36)}</span><span class="clock" role="timer">0:00</span><button type="button" class="p" data-a="notetext" aria-label="Turn into text">${ic('check')}</button><button type="button" class="go p" data-a="notesend" aria-label="Send voice message">${ic('arrow-up',20)}</button></div>`);
$('dock-task').innerHTML=`<div class="glass box"><textarea id="tk" rows="1" enterkeyhint="send" placeholder="Give Toad a task…" aria-label="Give Toad a task"></textarea><button class="go p" aria-label="Start it">${ic('arrow-up',20)}</button></div>`;
document.body.append($('toast'));
$('file').onchange=e=>pick([...e.target.files]);
try{const t=localStorage.getItem('toad-theme');if(t==='light'||t==='dark'){S.theme=t;document.documentElement.dataset.theme=t}}catch{}
S.paused=0;
/* Opens without a connection. Browsers only allow this over HTTPS (or on localhost). */
if(isSecureContext)navigator.serviceWorker?.register('sw.js').catch(()=>{});
return{msg,taskSheet,setScreen,over,drawMake,openArt,send,submit,poll,sheets,A:Acts,drawer:drawerHtml,find,foundRows,own:()=>own,ready:hello(),
 tasksTop:()=>bellCard(),scheduled,entered,unread,
 todoNote:()=>st?.todos_error?'<p class="foot" style="padding-left:0">Couldn’t load your Google Tasks just now.</p>':'',
 frame(){}}};
window.toadLive.shell=SHELL}
