/* Toad, connected. Loaded with app.js; does nothing unless the phone serves the page with <html data-live>.
   It turns the server's state into the same lists the demo uses, so all motion and redrawing stay in app.js. */
window.toadLive=c=>{
const{$,q,qa,esc,ic,btn,sq,segs,sec,row,thumb,stepList,letter,form,jobCard,head,page,put,still,push,sheet,hide,home,go,menu,toast,refresh,hop,grow,sync,file,drawer,Toad,A,S,tasks,arts,logs,shut,task,artOf,stack}=c;
shut.done=0;
let st=null,etag='',signed=false,offline=0,timer=0,flying=null,seen=null,out=[],own=0,deciding=new Set(),gone=new Set(),starting=new Set();
const alias=new Map(),sent=new Map();

/* ── Talking to the phone ── */
async function api(path,body,ms=30000){
  let r;try{r=await fetch('/api/'+path,{method:body?'POST':'GET',cache:'no-store',credentials:'same-origin',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(ms)})}
  catch{throw Object.assign(Error('Can’t reach your Redmi.'),{net:1})}
  const d=await r.json().catch(()=>({}));
  if(r.status===401&&!/^(login|setup)$/.test(path))gate('in');
  if(!r.ok||d.ok===false)throw Object.assign(Error(d.error||'That didn’t work.'),{status:r.status,retry:+d.retry_after||0});
  return d}
const sorry=e=>{if(e.status!==401)toast(e.message)};
async function poll(){
  clearTimeout(timer);if(!signed||document.hidden)return;if(flying)return flying;
  flying=(async()=>{try{
    const r=await fetch('/api/state',{cache:'no-store',credentials:'same-origin',headers:etag?{'If-None-Match':etag}:{},signal:AbortSignal.timeout(20000)});
    if(r.status===401){gate('in');return}
    if(r.status!==304){if(!r.ok)throw 0;const d=await r.json();if(!d.ok)throw 0;if(!signed)return;etag=r.headers.get('ETag')||'';take(d)}
    if(offline){offline=0;pill()}
  }catch{if(++offline>1)pill()}finally{flying=null;
    if(signed)timer=setTimeout(poll,offline?6000:out.some(o=>!o.bad)||st?.busy?700:st?.tasks?.some(t=>/^(running|queued)$/.test(t.status))||deciding.size||st?.approvals?.some(a=>a.status==='executing')?2000:6000)}})();
  return flying}
document.addEventListener('visibilitychange',()=>{if(!document.hidden){poll();tidy()}else if(signed)fetch('/api/away',{method:'POST',body:'{}',headers:{'Content-Type':'application/json'},credentials:'same-origin',keepalive:true}).catch(()=>{})});
addEventListener('online',()=>poll());

function take(d){const old=st;
  if(old&&d.health&&!d.health.bridge){d.messages=d.messages?.length?d.messages:old.messages;d.approvals=d.approvals?.length?d.approvals:old.approvals;d.memory=d.memory?.models?.length?d.memory:old.memory}
  if(old&&d.health&&!d.health.agent&&!d.tasks?.length)d.tasks=old.tasks;
  for(const k of['messages','tasks','approvals','files','todos'])d[k]=Array.isArray(d[k])?d[k]:[];
  d.memory=d.memory||{};for(const k of['rules','reminders','skills','models'])d.memory[k]=Array.isArray(d.memory[k])?d.memory[k]:[];
  st=d;build();
  const now={need:new Set(tasks.filter(t=>t.st==='need').map(t=>t.id)),done:new Set(tasks.filter(t=>t.st==='done').map(t=>t.id)),msg:Math.max(0,...d.messages.filter(m=>m.role!=='user').map(m=>+m.id||0))};
  refresh();pill();
  if(seen){const n=[...now.need].find(i=>!seen.need.has(i)),f=[...now.done].find(i=>!seen.done.has(i)&&task(i)?.kind==='job'),away=c.tab!=='chat'||stack.length;
    if(f){hop();if(away)toast(`Done: ${task(f).title}`,'View',()=>A.task(f))}
    else if(n){if(away)toast('Toad needs you','View',()=>A.task(n))}
    else if(now.msg>seen.msg){hop();if(away)toast('Toad replied','View',()=>{home();go('chat')})}}
  seen=now}

/* ── State to lists ── */
const ms=s=>Date.parse(s)||0,day=d=>new Date(d).toDateString();
const hm=d=>new Date(d).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'});
const dayName=(d,long)=>{const n=Date.now(),x=new Date(d);return day(d)===day(n)?'Today':day(d)===day(n-864e5)?'Yesterday':day(d)===day(n+864e5)?'Tomorrow':n-d<6*864e5&&d<n?x.toLocaleDateString('en-GB',{weekday:'long'}):x.toLocaleDateString('en-GB',{weekday:long?'long':undefined,day:'numeric',month:'short',year:x.getFullYear()===new Date().getFullYear()?undefined:'numeric'})};
const low=d=>/^(Today|Yesterday|Tomorrow)$/.test(d)?d.toLowerCase():d;
const cut=(s,n)=>{s=String(s??'').trim();return s.length>n?s.slice(0,n-1).trimEnd()+'…':s};
const first=s=>cut(String(s??'').trim().split('\n')[0],110);
const fids=new Map();let fn=0;
const ext=n=>(/\.([a-z0-9]+)$/i.exec(n)||[])[1]?.toLowerCase()||'';
const nice=n=>{const s=String(n).replace(/^\d{12,14}-/,'').replace(/\.[a-z0-9]+$/i,'').replace(/[_-]+/g,' ').trim();return s?s[0].toUpperCase()+s.slice(1):String(n)};
const type=n=>({md:'Document',txt:'Document',html:'Web page',csv:'Sheet',xlsx:'Sheet',xls:'Sheet',pdf:'PDF',docx:'Word document',pptx:'Slides',json:'Data',ics:'Calendar',png:'Picture',jpg:'Picture',jpeg:'Picture',webp:'Picture',heic:'Picture'})[ext(n)]||'File';
function fileOf(f){if(!f?.name)return null;const k=f.dir+'/'+f.name;let id=fids.get(k);if(!id)fids.set(k,id=++fn);let a=artOf(id);
  if(!a){const n=nice(f.name);a={id,dir:String(f.dir||''),file:String(f.name),name:n,type:type(f.name),color:'',big:0,at:0,when:'',html:`<h1>${esc(cut(n,60))}</h1><p class="by">${esc(type(f.name))}</p><div class="ghost"><i></i><i></i><i></i><i></i></div>`};arts.push(a)}
  if(f.at){a.at=ms(f.at);a.when=`${dayName(a.at)} ${hm(a.at)}`;a.size=f.size;a.listed=1}return a}
const from={uploads:'From you',inbox:'From email',uni:'University'};
const say={send_email:['Send this email?','Send','Don’t send','Sending','Sent','Not sent'],create_batch_tasks:['Add these to your list?','Add them','Cancel','Adding','Added','Not added'],memory_update:['Save this to memory?','Save','Don’t save','Saving','Saved','Not saved']};
const words=a=>say[a.action_type]||[a.title||'Do this?','Approve','Cancel','Working on it','Done','Cancelled'];
const aState=a=>{const w=words(a),s=deciding.has(a.id)&&a.status==='pending'?'executing':a.status;return s==='executing'?w[3]:s==='approved'?w[4]:s==='failed'?'Not confirmed. Check if it happened':s==='cancelled'?w[5]:'Waiting for you'};
function build(){
  arts.forEach(a=>a.listed=0);st.files.forEach(fileOf);
  const T=[];
  for(const a of st.approvals){const busy=deciding.has(a.id)&&a.status==='pending',s=busy?'executing':a.status;
    T.push({id:'a'+a.id,kind:'ok',a,ch:'all',at:ms(a.created_at),fin:ms(a.created_at),st:s==='pending'?'need':s==='executing'?'run':s==='approved'?'done':'stop',title:a.action_type==='send_email'?`Email: ${first(a.payload?.subject)||first(a.title)}`:first(a.title)||'Confirm this',steps:[],plan:[1,1],ln:aState(a)})}
  for(const t of st.tasks){const steps=(t.steps||[]).map(s=>[String(s.note||s.tool||'Working'),s.status==='ok'?'ok':s.status==='running'?'run':'halt']),x=t.status;
    T.push({id:'g'+t.id,kind:'job',t,ch:'all',at:ms(t.created_at),fin:ms(t.updated_at)||ms(t.created_at),st:/^(waiting|paused)$/.test(x)?'need':/^(running|queued)$/.test(x)?'run':x==='done'?'done':'stop',title:first(t.goal)||'Task',steps,plan:[1,1,1],
      ln:x==='waiting'?first(t.question)||'Needs your answer':x==='paused'?`Paused${t.question?` · ${first(t.question)}`:''}`:x==='queued'?'Waiting for its turn':x==='running'?steps.at(-1)?.[0]||'Starting':x==='done'?`Finished ${low(dayName(ms(t.updated_at)))} ${hm(ms(t.updated_at))}`:x==='stopped'?'Stopped':`Didn’t finish${t.question||t.result?` · ${first(t.question||t.result)}`:''}`})}
  st.todos.forEach((t,i)=>{const d=/^\d{4}-\d\d-\d\d/.test(t.due||'')?new Date(t.due.slice(0,10)+'T00:00'):null,late=d&&d<new Date(new Date().toDateString());
    T.push({id:'d'+i,kind:'list',ch:'all',at:0,st:'todo',steps:[],title:String(t.title||''),notes:String(t.notes||''),dueAt:d?+d:9e15,due:d?esc(dayName(+d)):'',ln:first(t.notes)||(late?'Overdue':'Google Tasks')})});
  T.sort((a,b)=>a.kind==='list'&&b.kind==='list'?a.dueAt-b.dueAt:b.at-a.at);
  tasks.splice(0,tasks.length,...T);
  chat()}
const tag=/\s*\[Attachments: ([^\]]*)\]\s*$/;
function chat(){
  const L=[],M=st?.messages||[];
  // The finished call arrives as one message; until then its words stay as they were said
  if(callDone&&M.some(m=>m.kind==='notice'&&/^Call\b/.test(m.title||'')&&ms(m.at)>callDone-4000)){talkLog=[];callDone=0}
  // A message we sent is done once the server lists it
  out=out.filter(o=>!M.some(m=>m.role==='user'&&(o.id!=null?String(m.id)===String(o.id):o.bad&&m.text===o.text&&ms(m.at)>=o.at-5000)&&(alias.set(String(m.id),o.n),o.files.length&&sent.set(String(m.id),o.files.join(', ')),1)));
  for(const m of M){const t=String(m.text??''),g=t.match(tag),f=(m.files||[]).map(fileOf).filter(Boolean),n=alias.get(String(m.id))||'m'+m.id;
    L.push({n,at:ms(m.at),k:m.role==='user'?'me':m.kind==='notice'?'note':'it',title:m.title,t:t.replace(tag,''),f:m.role==='user'&&!f.length?(g?g[1]:sent.get(String(m.id))||''):'',files:f.map(a=>a.id)})}
  const t0=L[0]?.at||0;
  for(const t of tasks)if(t.kind!=='list'&&(t.st==='need'||t.at>=t0))L.push({n:'t'+t.id,at:t.kind==='job'&&t.st==='need'?t.fin:t.at,k:'task',id:t.id});
  for(const o of out)L.push({n:o.n,at:o.at,k:'me',t:o.text,f:o.files.join(', '),bad:o.bad,o:o.n});
  L.push(...talkLog);L.sort((a,b)=>a.at-b.at);
  const R=[];let p=0;for(const m of L){if(m.at&&(m.at-p>36e5||day(m.at)!==day(p)))R.push({n:'s'+m.n,k:'time',t:`${dayName(m.at,1)} ${hm(m.at)}`});if(m.at)p=m.at;R.push(m)}
  const wait=st?.busy||out.some(o=>!o.bad);c.busy=wait?'all':'';
  if(wait)R.push({n:'think',k:'think',t:'Thinking'});else if(M.length)R.push({n:'foot',k:'foot'});
  if(!R.length&&st)R.push({n:'hello',k:'note',t:'Nothing here yet. Ask me anything, or give me something to do.',files:[]});
  logs.all=R}

/* ── Markdown: escaped first, then a small safe set of tags is added ── */
function inline(s){const keep=[],k=h=>`\u0001${keep.push(h)-1}\u0001`;
  const a=(u,t)=>k(`<a href="${u}" target="_blank" rel="noopener noreferrer">${t}</a>`);
  s=s.replace(/`([^`\n]+)`/g,(_,x)=>k(`<code>${x}</code>`))
   .replace(/\[([^\]\n]+)\]\((?:&#60;)?(https?:\/\/[^\s()]+(?:\([^\s()]*\)[^\s()]*)*?)(?:&#62;)?\)/g,(_,t,u)=>a(u,t))
   .replace(/https?:\/\/[^\s\u0001]+/g,u=>{const m=u.match(/^(.*?)((?:&#(?:60|62|34|39);|[.,;:!?)\]*_])*)$/);return m[1]?a(m[1],m[1].replace(/^https?:\/\/(www\.)?/,'').replace(/\/$/,''))+m[2]:u})
   .replace(/\*\*(?=\S)([^\n]+?)\*\*/g,'<b>$1</b>').replace(/(^|[^\w*])\*(?=[^\s*])([^*\n]+?)\*(?![\w*])/g,'$1<em>$2</em>').replace(/(^|[^\w])__?(?=[^\s_])([^_\n]+?)__?(?!\w)/g,'$1<em>$2</em>').replace(/~~([^~\n]+)~~/g,'<s>$1</s>');
  for(let i=0;i<3;i++)s=s.replace(/\u0001(\d+)\u0001/g,(_,n)=>keep[n]??'');return s}
function md(src){const L=esc(String(src??'').replace(/[\u0000-\u0008]/g,'').replace(/\r\n?/g,'\n')).split('\n'),H=[];let i=0;
  const item=/^(\s*)(?:([-*•])|(\d{1,3})[.)])\s+(.*)$/,stop=l=>!l.trim()||/^\s*```/.test(l)||/^#{1,6}\s/.test(l)||item.test(l)||/^\s*&#62;/.test(l)||/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)||/^\s*\|.*\|\s*$/.test(l);
  while(i<L.length){const l=L[i];let m;
    if(!l.trim()){i++;continue}
    if(/^\s*```/.test(l)){const b=[];i++;while(i<L.length&&!/^\s*```/.test(L[i]))b.push(L[i++]);i++;H.push(`<pre>${b.join('\n')}</pre>`);continue}
    if(m=l.match(/^(#{1,6})\s+(.*?)\s*#*$/)){H.push(`<h${m[1].length>1?2:1}>${inline(m[2])}</h${m[1].length>1?2:1}>`);i++;continue}
    if(/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)){H.push('<hr>');i++;continue}
    if(/^\s*\|.*\|\s*$/.test(l)&&/^\s*\|[\s:|-]+\|\s*$/.test(L[i+1]||'')){const cells=x=>x.trim().slice(1,-1).split('|').map(y=>inline(y.trim())),R=[`<tr>${cells(l).map(x=>`<th>${x}</th>`).join('')}</tr>`];i+=2;while(i<L.length&&/^\s*\|.*\|\s*$/.test(L[i]))R.push(`<tr>${cells(L[i++]).map(x=>`<td>${x}</td>`).join('')}</tr>`);H.push(`<div class="tw"><table>${R.join('')}</table></div>`);continue}
    if(m=l.match(item)){const o=!m[2],b=[],start=m[3];while(i<L.length){const x=L[i].match(item);if(x&&(!x[2]===o||x[1].length>1)){b.push([Math.min(3,Math.floor(x[1].length/2)),x[4],x[3]]);i++}else if(b.length&&/^\s{2,}\S/.test(L[i])&&!x){b.at(-1)[1]+='\n'+L[i++].trim()}else break}
      H.push(`<${o?'ol':'ul'}>${b.map(x=>`<li${x[0]?` class="in${x[0]}"`:''}><span class="mk">${o&&x[2]?x[2]+'.':''}</span><span>${inline(x[1].replace(/^\[( |x)\]\s/i,(_,y)=>y===' '?'☐ ':'☑ ')).replace(/\n/g,'<br>')}</span></li>`).join('')}</${o?'ol':'ul'}>`);continue}
    if(/^\s*&#62;/.test(l)){const b=[];while(i<L.length&&/^\s*&#62;/.test(L[i]))b.push(inline(L[i++].replace(/^\s*&#62;\s?/,'')));H.push(`<blockquote>${b.join('<br>')}</blockquote>`);continue}
    const b=[inline(l)];i++;while(i<L.length&&!stop(L[i]))b.push(inline(L[i++]));H.push(`<p>${b.join('<br>')}</p>`)}
  return H.join('')}

/* ── Chat pieces ── */
const chip=id=>{const a=artOf(id);return a?`<button class="mini p" data-a="art:${a.id}">${thumb(a)}<span class="g"><span class="t one">${esc(a.name)}</span><span class="s">${esc(a.type)}</span></span>${ic('caret-right',14)}</button>`:''};
const str=v=>v==null?'':Array.isArray(v)?v.map(str).join(', '):typeof v==='object'?JSON.stringify(v,null,2):String(v);
const pre=v=>`<pre class="raw">${esc(typeof v==='string'?v:JSON.stringify(v??{},null,2))}</pre>`;
function payload(a){const p=a.payload&&typeof a.payload==='object'?a.payload:{};
  if(a.action_type==='send_email'){const more=Object.entries(p).filter(([k,v])=>!['to','subject','body'].includes(k)&&str(v)!=='');
    return`<div class="letter"><dl><dt>To</dt><dd>${esc(str(p.to))||'<b>Nobody yet</b>'}</dd><dt>Subject</dt><dd>${esc(str(p.subject))||'No subject'}</dd>${more.map(([k,v])=>`<dt>${esc(k)}</dt><dd>${esc(str(v))}</dd>`).join('')}</dl><div class="txt">${esc(str(p.body))}</div></div>`}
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
const okBtns=a=>{const w=words(a),b=deciding.has(a.id);return`<div class="acts w">${btn((b?'none:':'yes:')+a.id,b?w[3]+'…':w[1],'go')}${b?'':btn('no:'+a.id,w[2])}</div>`};
const okHead=a=>a.action_type==='create_batch_tasks'&&Array.isArray(a.payload?.tasks)?(a.payload.tasks.length===1?'Add this to your list?':`Add these ${a.payload.tasks.length} to your list?`):words(a)[0];
const okWhy=a=>a.summary?`<p class="why">${ic('sparkle',18)}<span>${esc(a.summary)}</span></p>`:'';
const askForm=(id,ph)=>`<form class="ans" data-f="answer:${id}"><div class="field"><input placeholder="${ph}" aria-label="${ph}" autocomplete="off" enterkeyhint="send"></div><button class="btn go p">Answer</button></form>`;
function msg(m){switch(m.k){
  case'time':return`<p class="stamp">${esc(m.t)}</p>`;
  case'think':return`<p class="think">${esc(m.t)}</p>`;
  case'foot':return'<p class="foot">Toad is AI and can make mistakes.</p>';
  case'me':return`<p class="b me">${m.f?`<span class="dim">${esc(m.f)}\n</span>`:''}${esc(m.t)}</p>${m.files?.length?`<div class="fs">${m.files.map(chip).join('')}</div>`:''}${m.bad?`<button class="bad p" data-a="resend:${m.o}">${ic('arrow-clockwise',14)}Not sent. Tap to try again</button>`:''}`;
  case'it':return`${m.t.trim()?`<div class="b it md">${md(m.t)}</div>`:''}${m.files?.length?`<div class="fs">${m.files.map(chip).join('')}</div>`:''}`;
  case'note':return`<article class="card md">${m.title?`<h3>${inline(esc(m.title))}</h3>`:''}${md(m.t)}</article>${m.files?.length?`<div class="fs">${m.files.map(chip).join('')}</div>`:''}`;
  case'task':{const t=task(m.id);if(!t)return'';
    if(t.kind==='ok'&&(t.st==='need'||deciding.has(t.a.id)))return`<article class="card"><h3>${esc(okHead(t.a))}</h3>${payload(t.a)}${okWhy(t.a)}${okBtns(t.a)}</article>`;
    if(t.kind==='job'&&t.t.status==='waiting')return`<article class="card"><p class="sm">${esc(t.title)}</p><h3 class="qq">${inline(esc(t.t.question||'What should I do?'))}</h3>${askForm(t.t.id,'Your answer')}</article>`;
    return jobCard(t)}}
 return''}

/* ── Sending ── */
let nn=0;
async function send(text,_v,again){const o=again||{n:'o'+Date.now()+'-'+(++nn),text,at:Date.now(),files:c.atts.map(String),ids:c.atts.map(a=>a.up).filter(Boolean)};
  o.bad=0;if(!again){out.push(o);c.atts=[]}else o.at=Date.now();own=1;chat();refresh();sync();setTimeout(()=>own=0,120);
  try{const r=await api('chat',{text:o.text,files:o.ids});o.id=r.id??null;if(st)st.busy=true;poll()}
  catch(e){o.bad=1;chat();refresh();if(!e.net)sorry(e)}}
async function start(goal,i){if(starting.has(goal))return;starting.add(goal);
  try{const r=await api('tasks',{goal});toast(r.ahead>0?`Waiting behind ${r.ahead} other${r.ahead>1?'s':''}`:'Toad is on it','View',()=>poll().then(()=>A.task('g'+r.id)));await poll();return r}
  catch(e){if(i&&!i.value){i.value=goal;grow(i)}sorry(e)}finally{starting.delete(goal)}}
const once=async(key,f)=>{if(gone.has(key))return;gone.add(key);try{return await f()}catch(e){hide();sorry(e);poll()}finally{gone.delete(key)}};
function decide(id,action){if(deciding.has(id))return;const a=st.approvals.find(a=>a.id===id);if(!a||a.status!=='pending')return;deciding.add(id);build();refresh();
  (async()=>{try{const r=await api('approvals/'+encodeURIComponent(id),{action},60000);const x=st.approvals.find(a=>a.id===id);if(x)x.status=r.status||(action==='yes'?'executing':'cancelled');if(c.sheetFn)hide();if(r.status==='failed')toast('Not confirmed. Check if it happened first');else if(action==='yes')hop()}
   catch(e){hide();toast(e.status===409?'You already decided this one':e.message)}
   finally{deciding.delete(id);etag='';if(st&&signed){build();refresh();poll()}}})()}

/* ── Sheets and screens ── */
const conv=(a,i,t,v,s='')=>`<button class="row p" data-a="${a}">${ic(i)}<span class="g"><span class="t">${t}</span>${s?`<span class="s">${s}</span>`:''}</span><span class="val">${v}${ic('caret-right',14)}</span></button>`;
function taskSheet(id){const t=task(id);if(!t)return['Task gone','',''];
  if(t.kind==='ok'){const p=t.st==='need'||deciding.has(t.a.id);return[p?okHead(t.a):t.title,p?t.a.title&&t.a.title!==okHead(t.a)?t.a.title:'':aState(t.a),`${payload(t.a)}${okWhy(t.a)}${p?okBtns(t.a):''}`]}
  if(t.kind==='list')return[t.title,`On your Google Tasks list${t.due?`, due ${low(t.due)}`:''}`,`${t.notes?`<p class="read">${esc(t.notes)}</p>`:''}<div class="acts w">${btn('todo:'+id,'Let Toad do it','go')}</div>`];
  const x=t.t,s=x.status,b=x.id;let h='';
  if(String(x.goal).trim()!==t.title)h+=`<p class="read">${esc(x.goal)}</p>`;
  h+=stepList(t);
  if(s==='waiting')h+=`<div class="read md">${md(x.question)}</div>${askForm(b,'Your answer')}`;
  else if(x.question&&s!=='done')h+=`<div class="read md">${md(x.question)}</div>`;
  if(x.result&&s!=='waiting')h+=`<div class="read md">${md(x.result)}</div>`;
  h+=(x.files||[]).map(fileOf).filter(Boolean).map(a=>`<div style="margin:8px 0">${chip(a.id)}</div>`).join('');
  h+=`<div class="acts w">${s==='paused'?btn('resume:'+b,'Carry on','go','play'):''}${/^(running|queued|waiting|paused)$/.test(s)?btn('stop:'+b,'Stop','','stop'):''}${/^(failed|stopped)$/.test(s)?btn('again:'+b,'Start again','go','play'):''}${s==='done'||s==='failed'?btn('about:'+id,'Ask about it','','chat-circle'):''}</div>`;
  return[t.title,{waiting:'Needs your answer',paused:'Paused',queued:'Waiting for its turn',running:'Working on it'}[s]||t.ln.split(' · ')[0],h]}
const size=n=>n>1048576?(n/1048576).toFixed(1)+' MB':Math.max(1,Math.round((n||0)/1024))+' KB';
function openArt(id,el){const a=artOf(id);if(!a)return;if(stack.some(s=>s.name==='File'))home();const url=`/api/file?dir=${encodeURIComponent(a.dir)}&name=${encodeURIComponent(a.file)}`;
  const dl=`<a class="glass round p" href="${esc(url)}&#38;download=1" download="${esc(a.file)}" aria-label="Download">${ic('arrow-down',20)}</a>`;
  if(!a.text||a.loadedAt!==a.at){a.err='';a.text=a.text||'';api(url.slice(5)).then(r=>{a.text=String(r.text??'');a.cut=r.truncated;a.loadedAt=a.at;a.ready=1;if(/^(md|txt|)$/.test(ext(a.file)))a.html=body(a);refresh()},e=>{a.err=e.net?e.message:'This kind of file can’t be shown here. Download it to open it.';refresh()})}
  push('File',el=>page(el,head(a.name,dl),a.err?`<div class="paper"><h1>${esc(a.name)}</h1><p class="by">${esc(a.type)}, ${size(a.size)}</p><p>${esc(a.err)}</p></div>`:!a.ready?`<div class="paper"><h1>${esc(a.name)}</h1><p class="by">Opening</p><div class="ghost go2"><i></i><i></i><i></i><i></i></div></div>`:`<div class="paper">${body(a)}</div>${a.cut?'<p class="foot">This is only the first part. Download it to see everything.</p>':''}`,
   `<div class="veil btm" style="height:140px"></div><form class="dock" data-f="askfile:${id}"><div class="glass box"><textarea rows="1" enterkeyhint="send" placeholder="Ask about this" aria-label="Ask about this file"></textarea><button class="go p" aria-label="Send">${ic('arrow-up',20)}</button></div></form>`),el)}
const csv=s=>{const R=[];let r=[],v='',Q=0;for(let i=0;i<s.length;i++){const x=s[i];if(Q){if(x==='"'){if(s[i+1]==='"'){v+=x;i++}else Q=0}else v+=x}else if(x==='"')Q=1;else if(x===','){r.push(v);v=''}else if(x==='\n'){r.push(v);R.push(r);r=[];v=''}else if(x!=='\r')v+=x}if(v||r.length){r.push(v);R.push(r)}return R.slice(0,400)};
const body=a=>{const e=ext(a.file);if(e==='md'||e==='txt'||!e){const h=md(a.text);return/^<h1/.test(h)?h:`<h1>${esc(a.name)}</h1>${h}`}
  if(e==='csv'){const R=csv(a.text);return`<h1>${esc(a.name)}</h1><div class="tw"><table>${R.map((r,i)=>`<tr>${r.map(x=>i?`<td>${esc(x)}</td>`:`<th>${esc(x)}</th>`).join('')}</tr>`).join('')}</table></div>`}
  return`<h1>${esc(a.name)}</h1><pre>${esc(a.text)}</pre>`};

const made=[['calendar-blank','Week ahead','Classes, deadlines and free time','Look at my calendar, open tasks and recent university email, then write a one-page plan for the next 7 days and save it as a file.'],
 ['envelope-simple','What needs a reply','Email waiting on you, most urgent first','Go through my university email from the last 7 days and list what needs a reply from me, most urgent first. Save it as a file. Don’t send anything.'],
 ['graduation-cap','Revision plan','Topics spread across the days you have','Make a revision plan from my courses, calendar and deadlines, spread over the days I have, and save it as a file. Ask me if you need to know the topics.']];
const listed=()=>arts.filter(a=>a.listed).sort((a,b)=>b.at-a.at);
function drawMake(){const g={};for(const a of listed()){const n=Date.now(),k=day(a.at)===day(n)?'Today':day(a.at)===day(n-864e5)?'Yesterday':n-a.at<7*864e5?'This week':new Date(a.at).toLocaleDateString('en-GB',{month:'long',year:'numeric'});(g[k]=g[k]||[]).push(a)}
  put($('make'),`${sec('Start with one of these',`<div class="hs" style="margin:0 -16px;padding:0 16px">${made.map((t,i)=>`<button class="tpl p" data-a="tpl:${i}"><span>${ic(t[0],18)}${ic('plus',18)}</span><span class="t">${t[1]}</span><span class="s">${t[2]}</span></button>`).join('')}</div>`)}${Object.entries(g).map(([k,l])=>sec(k,l.map(a=>`<button class="row p" style="min-height:66px" data-a="art:${a.id}">${thumb(a)}<span class="g"><span class="t one">${esc(a.name)}</span><span class="s one">${esc(a.type)} · ${k==='Today'||k==='Yesterday'?hm(a.at):esc(dayName(a.at))}${from[a.dir]?` · ${from[a.dir]}`:''}</span></span></button>`).join(''))).join('')||(st?'<p class="empty">Nothing made yet. Tap the plus and describe what you want.</p>':'')}`)}
function over(el){push('Overview',s=>{const n=tasks.filter(t=>t.st==='need'||t.st==='run'),a=listed().slice(0,8),M=st?.memory;
  page(s,`<div class="veil"></div><header class="bar"><button class="glass round p" data-a="back" aria-label="Back">${ic('caret-left')}</button><button class="glass round p" data-a="search" aria-label="Search">${ic('magnifying-glass')}</button></header>`,
  `<h1 class="big">Everything</h1><div class="pop" style="--n:1"><section class="sec q" style="margin-bottom:6px"><div class="h">Right now · ${n.length}</div>${n.map(row).join('')||'<p class="empty" style="padding:0">Nothing needs you.</p>'}</section><button class="link p" data-a="alltasks">All tasks${ic('caret-right',13)}</button></div>${a.length?`<div class="pop" style="--n:3;margin-top:14px">${sec('Made',`<div class="hs" style="margin:0 -16px;padding:2px 16px">${a.map(a=>`<button class="p wide" style="flex:none;width:166px" data-a="art:${a.id}">${thumb(a)}<span class="t one">${esc(a.name)}</span><span class="s">${esc(a.type)} · ${esc(dayName(a.at))}</span></button>`).join('')}</div>`,'<button data-a="allmade" class="see">See all</button>')}</div>`:''}<div class="pop" style="--n:5;display:grid;gap:8px">${[['routines','repeat','Reminders',M?.reminders.length||0],['memory','brain','Memory',facts().length],['rules','scales','Rules',ruleL().length]].map(x=>`<button class="group row p" style="min-height:46px;padding:0 14px 0 16px;border-radius:23px;background:var(--card)" data-a="${x[0]}">${ic(x[1],20)}<span class="g">${x[2]}</span><span class="val">${x[3]}${ic('caret-right',14)}</span></button>`).join('')}</div>`,
  `<div class="veil btm"></div><form class="dock" data-f="askover"><div class="glass box"><svg class="toad" viewBox="-50 -50 100 100" aria-hidden="true">${still()}</svg><textarea rows="1" enterkeyhint="send" placeholder="Message Toad" aria-label="Message Toad"></textarea><button class="go p" aria-label="Send">${ic('arrow-up',20)}</button></div></form>`)},el||$('who'),{fit:1})}
const facts=()=>(st?.memory.rules||[]).filter(r=>r.kind==='fact'),ruleL=()=>(st?.memory.rules||[]).filter(r=>r.kind!=='fact');
const drawerHtml=i=>{const M=st?.memory,r=(a,n,t,v)=>`<button class="row p" ${i()} data-a="${a}">${ic(n,23)}<span class="g"><span class="t">${t}</span></span>${v?`<span class="val num">${v}</span>`:''}</button>`;
  return`<div class="brand" data-i="0"><svg class="toad" id="mini" viewBox="-50 -50 100 100" aria-hidden="true"></svg>Toad</div><div id="dl" class="scroll"><button class="row p" ${i()} data-a="chan:all" aria-current="page">${ic('stack',23)}<span class="g"><span class="t">Everything</span><span class="s">Same chat as Discord</span></span></button>${r('routines','repeat','Reminders',M?.reminders.length)}${r('memory','brain','Memory',facts().length)}${r('rules','scales','Rules',ruleL().length)}${r('skills','sparkle','Skills',M?.skills.filter(s=>s.enabled!==false).length)}${r('health','device-mobile','Your Redmi',st?.device?.battery!=null?st.device.battery+'%':'')}</div><button class="row p" ${i()} data-a="search">${ic('magnifying-glass',23)}<span class="t">Search</span></button>`};
const setScreen=el=>{const M=st?.memory||{rules:[],reminders:[],skills:[],models:[]},h=st?.health||{},bad=['bridge','agent','discord'].filter(k=>!h[k]).length;
 page(el,head('Settings','','x'),`
 ${sec('What Toad knows',`<div class="group">${conv('memory','brain','Memory',facts().length)}${conv('rules','scales','Rules',ruleL().length)}${conv('profile','note','About you','')}</div>`)}
 ${sec('How it works',`<div class="group">${conv('model','cpu','Model',esc((M.model?.label||'').split(' — ')[0].split(' (')[0]))}${conv('routines','repeat','Reminders',M.reminders.length)}${conv('skills','sparkle','Skills',M.skills.length)}${conv('quiet','moon','Quiet hours',esc((M.settings?.quiet_hours||'Off').replace('-',' to ')))}${conv('voice','waveform','Voice',voices[mine()][0])}</div>`)}
 ${sec('Do it now',`<div class="group">${[['briefing','sparkle','Morning brief','Your day and what matters in it'],['status','gauge','Check the phone','Memory, disk, battery and services'],['backup','lock-simple','Back up','Encrypted, to your Google Drive']].map(x=>`<div class="row">${ic(x[1])}<span class="g"><span class="t">${x[2]}</span><span class="s">${x[3]}</span></span>${btn('run:'+x[0],gone.has('run:'+x[0])?'Starting':'Run','ol')}</div>`).join('')}</div>`)}
 ${sec('Look',segs('theme',['System','Light','Dark'],S.theme[0].toUpperCase()+S.theme.slice(1)))}
 ${sec('This app',`<div class="group">${conv('notify','bell','Notifications',bell===1?'On':'Off')}${conv('health','device-mobile','Your Redmi',offline>1?'Can’t reach it':bad?`${bad} not answering`:st?.device?.battery!=null?`${esc(st.device.battery)}%`:'')}<button class="row p" data-a="signout">${ic('lock-simple')}<span class="g t">Sign out</span></button></div>`)}`)};
const confirmRow=(l,a,i,sub)=>`<div class="group" style="margin-bottom:16px">${l.map(x=>`<div class="row">${ic(i)}<span class="g"><span class="t">${esc(x.t)}</span>${x.s?`<span class="s">${esc(x.s)}</span>`:''}</span>${x.lock?`<span class="lockd" aria-label="Always on">${ic('lock-simple',18)}</span>`:`<button class="round p" style="margin-right:-12px" data-a="${a}:${x.id}" aria-label="${sub} ${esc(x.t)}">${ic('x',18)}</button>`}</div>`).join('')||'<p class="empty">Nothing here yet.</p>'}</div>`;
const labels={identity:'You',courses:'Courses',goals:'Goals',weekly_rhythm:'Your week',tools_and_projects:'Projects',topics:'Interests',update_prefs:'Updates',summary:'In short'};
const M=()=>st?.memory||{rules:[],reminders:[],skills:[],models:[],profile:{},settings:{}};
const sheets={
 memory:()=>['Memory','What Toad has learned about you. Remove anything that’s wrong.',confirmRow(facts().map(r=>({id:r.id,t:r.content})),'forget','brain','Delete')+form('addmem','Something to remember','Save')],
 rules:()=>['Rules','What Toad may do on its own, and when it has to ask.',confirmRow(ruleL().map(r=>({id:r.id,t:r.content,lock:r.kind==='safety'})),'forget','scales','Delete')+form('addrule','Add a rule','Save')],
 profile:()=>{const p=Object.entries(M().profile||{}).filter(([,v])=>String(v||'').trim());return['About you','To change something, tell Toad in the chat.',p.map(([k,v])=>`<div class="sec"><header><h2>${esc(labels[k]||k.replace(/_/g,' '))}</h2></header><p class="read">${esc(v)}</p></div>`).join('')||'<p class="empty">Toad doesn’t know anything about you yet.</p>']},
 routines:()=>['Reminders','',confirmRow(M().reminders.map(r=>({id:r.id,t:r.title,s:`${r.due_pkt||''}${r.recurrence&&r.recurrence!=='once'?` · ${{daily:'Every day',weekdays:'Weekdays',weekly:'Every week'}[r.recurrence]||r.recurrence}`:''}${r.skill_name?` · ${r.skill_name.replace(/-/g,' ')}`:''}`})),'unrem','repeat','Cancel')+`<div class="acts">${btn('newrem','Add a reminder','','plus')}</div>`],
 skills:()=>['Skills','Set ways of doing something, ready to use in the chat.',`<div class="group">${M().skills.map((s,i)=>`<div class="row">${ic('sparkle')}<span class="g"><span class="t">${esc(nice(s.name))}</span><span class="s">${esc(s.description||'')}</span></span>${s.enabled===false?'<span class="val">Off</span>':btn('skill:'+i,'Use','ol')}</div>`).join('')||'<p class="empty">No skills yet.</p>'}</div>`],
 model:()=>['Model','More effort takes longer. It changes for Discord too.',`<div class="group">${M().models.map(m=>`<button class="row p" data-a="model1:${esc(m.id)}">${ic('cpu')}<span class="g t">${esc(m.label)}</span>${m.id===M().model?.id?ic('check'):''}</button>`).join('')}</div>`],
 quiet:()=>{const[a,b]=(M().settings?.quiet_hours||'23:00-07:00').split('-');return['Quiet hours','Reminders and briefs wait until these are over, unless they’re urgent.',`<form data-f="quiet"><div class="two"><label>From<span class="field"><input type="time" name="a" value="${esc(a||'')}" required></span></label><label>To<span class="field"><input type="time" name="b" value="${esc(b||'')}" required></span></label></div><div class="acts w"><button class="btn go p">Save</button></div></form>`]},
 health:()=>{const h=st?.health||{},d=st?.device||{},r=(i,t,ok)=>`<div class="row">${ic(i)}<span class="g t">${t}</span><span class="val">${offline>1?'Unknown':ok?'Running':'Not answering'}<i class="led ${ok&&offline<2?'on':''}"></i></span></div>`;return['Your Redmi',offline>1?'Can’t reach it right now. Check that Tailscale is on. This is what it last said.':'',`<div class="group"><div class="row">${ic('device-mobile')}<span class="g t">Battery</span><span class="val num">${d.battery!=null?`${esc(d.battery)}%${d.charging?', charging':''}`:'Unknown'}</span></div>${r('chats','Chat and memory',h.bridge)}${r('list-checks','Tasks',h.agent)}${r('discord-logo','Discord',h.discord)}</div>`]},
 voice:()=>['Voice','How Toad sounds on a call. A change starts with the next call.',`<div class="group">${voices.map((v,i)=>`<button class="row p" data-a="voice1:${i}">${ic('waveform')}<span class="g t">${v[0]}</span>${i===mine()?ic('check'):''}</button>`).join('')}</div>`],
 notify:()=>['Notifications',bell===1?'Toad tells you when it replies, finishes something or needs you. Quiet hours still count.':why()||'Toad can tell you when it replies, finishes something or needs you.',`<div class="acts w">${bell===1?btn('belltest','Send a test','go')+btn('belloff','Turn off'):why()?'':btn('bellon','Turn on','go','bell')}</div>`],
 secure:()=>['Open Toad’s secure address','Calls, notifications and opening without a connection only work there. You sign in again once, then add it to your Home Screen from that page.',home2?`<div class="acts w"><a class="btn go p" href="${esc(home2)}">Open it</a></div>`:'<p class="empty">It isn’t set up yet.</p>'],
 create:()=>['Make something','Toad works on it as a task. The file turns up here when it’s done.',`<form data-f="newmake"><div class="field"><input id="mk" placeholder="Notes from my last lecture" aria-label="Describe what to make" autocomplete="off" enterkeyhint="go"></div><div class="acts w"><button class="btn go p">Make it</button></div></form>`]};
const prefill=t=>{hide();drawer(false);home();go('chat');const m=$('msg');m.value=t;grow(m);sync();m.focus();m.setSelectionRange(t.length,t.length)};
const mem=(key,b,f)=>once(key,async()=>{await api('memory',b);if(f)f();etag='';build();refresh();poll()});
const theme0=A.theme;
const Acts={
 note(){if(!isSecureContext){sheet(sheets.secure);return}if(call.live||noting)return;noting=1;document.activeElement?.blur();box().classList.add('rec');note1.start()},
 notex:()=>noteClose(),notetext:()=>noteDone(0),notesend:()=>noteDone(1),
 talk(){if(noting)return;if(!isSecureContext){sheet(sheets.secure);return}if(call.live)return;home();go('chat');talkLog=talkLog.filter(()=>!callDone);callDone=0;c.stage(1);call.start()},
 hush(){call.end()},mute(){call.mute()},tapcall(){call.tap()},backcall(){hide();home();go('chat')},
 voice:()=>sheet(sheets.voice),voice1(i){try{localStorage.setItem('toad-voice',i)}catch{}refresh()},
 notify:()=>sheet(isSecureContext?sheets.notify:sheets.secure),bellon:()=>once('bell',ring1),belloff:()=>once('bell',async()=>{await api('push',{on:false});const s=await(await navigator.serviceWorker.ready).pushManager.getSubscription();await s?.unsubscribe();bell=0;refresh()}),belltest:()=>once('bell',async()=>{await api('push/test',{},60000);toast('Sent. It should appear in a moment')}),
 none(){},yes:id=>decide(id,'yes'),no:id=>decide(id,'no'),
 resend(n){const o=out.find(o=>o.n===n);if(o?.bad)send(o.text,0,o)},
 stop:id=>once('t'+id,async()=>{await api(`tasks/${id}/stop`,{});etag='';hide();toast('Stopped');await poll()}),
 resume:id=>once('t'+id,async()=>{await api(`tasks/${id}/resume`,{});etag='';hide();toast('Toad is carrying on');await poll()}),
 again(id){const t=st.tasks.find(t=>String(t.id)===String(id));hide();if(t)start(t.goal)},
 todo(id){const t=task(id);hide();if(t)start(`${t.title}${t.notes?`\n\nNotes: ${t.notes}`:''}${t.due?`\n\nDue: ${new Date(t.dueAt).toDateString()}`:''}\n\nThis is on my Google Tasks list. Do as much of it as you can.`)},
 about(id){const t=task(id);prefill(`About “${t.title}”: `)},
 alltasks(){home();go('tasks')},allmade(){home();go('make')},
 tpl(i){start(made[i][3])},create:()=>sheet(sheets.create),
 art:(id,x,el)=>{const s=!!c.sheetFn;hide();openArt(+id,s?null:q('.thumb',el)||el)},
 routines:()=>{drawer(false);sheet(sheets.routines)},memory:()=>{drawer(false);sheet(sheets.memory)},rules:()=>{drawer(false);sheet(sheets.rules)},skills:()=>{drawer(false);sheet(sheets.skills)},health:()=>{drawer(false);sheet(sheets.health)},
 model:()=>sheet(sheets.model),quiet:()=>sheet(sheets.quiet),profile:()=>sheet(sheets.profile),
 forget(id,x,el){menu(el,[['trash','Delete this',()=>mem('r'+id,{delete_rule_ids:[+id]},()=>st.memory.rules=st.memory.rules.filter(r=>String(r.id)!==String(id)))]])},
 unrem(id,x,el){menu(el,[['trash','Cancel this reminder',()=>once('u'+id,async()=>{await api(`reminders/${id}/cancel`,{});st.memory.reminders=st.memory.reminders.filter(r=>String(r.id)!==String(id));etag='';build();refresh();poll()})]])},
 newrem:()=>prefill('Remind me to '),skill(i){prefill(`Use the ${M().skills[i].name.replace(/-/g,' ')} skill: `)},
 model1:id=>mem('model',{set_settings:{model_profile:id}},()=>{const m=M().models.find(m=>m.id===id);if(m)st.memory.model=m}),
 run:w=>{if(gone.has('run:'+w))return;once('run:'+w,async()=>{refresh();const r=await api('run',{what:w});const t=r.text||r.summary;if(typeof t==='string'&&t)sheet(()=>['Your Redmi','',`<div class="read md">${md(t)}</div>`]);else toast(w==='briefing'?'On its way. It’ll be in the chat':'Started. The result goes to Discord');poll()}).finally(refresh)},
 theme(t){t=t.toLowerCase();theme0(t);try{localStorage.setItem('toad-theme',t)}catch{}},
 plus(x,y,el){menu(el,[['image','Photos',()=>file('image/*')],['camera','Camera',()=>file('image/*','environment')],['paperclip','Files',()=>file('')]])},
 unatt(i){c.atts.splice(i,1);c.chrome();sync()},
 async signout(){try{await api('logout',{})}catch(e){if(e.net){toast(e.message);return}}gate('in')}};
A.theme=Acts.theme;

/* Attachments go up straight away, so sending is quick */
const b64=f=>new Promise((y,n)=>{const r=new FileReader();r.onload=()=>y(String(r.result).split(',')[1]||'');r.onerror=n;r.readAsDataURL(f)});
let uploads=0;
async function pick(files){for(const f of files){
  if(c.atts.length>=3){toast('Three files at a time');break}
  if(f.size>15*1024*1024){toast(`${f.name} is over 15 MB`);continue}
  const a={up:null,name:f.name,busy:1,toString(){return this.busy?`${this.name}, uploading`:this.name}};c.atts.push(a);uploads++;c.chrome();sync();
  a.done=(async()=>{try{const r=await api('upload',{filename:f.name,content_base64:await b64(f)},180000);a.up=r.id;a.busy=0}
   catch(e){const i=c.atts.indexOf(a);if(i>=0)c.atts.splice(i,1);toast(e.status===401?'Sign in again first':`${f.name} didn’t upload`)}finally{uploads--;c.chrome();sync()}})()}}

async function submit(f,i,v){const[n,id]=(f.dataset.f||'').split(':');
  if(f.id==='gatef'){enter(f);return}
  if(f.id==='dock-chat'){if(!v&&!c.atts.length){i.focus();return}if(uploads){toast('Still uploading');return}i.value='';grow(i);send(v);sync();return}
  if(n==='quiet'){const a=f.elements.a.value,b=f.elements.b.value;if(a&&b)mem('quiet',{set_settings:{quiet_hours:`${a}-${b}`}},()=>{M().settings.quiet_hours=`${a}-${b}`;hide();toast('Quiet hours saved')});return}
  if(!v){i.focus();return}
  if(f.id==='dock-task'){i.value='';grow(i);start(v,i);return}
  if(n==='newmake'){hide();start(`Make this and save it as a file: ${v}`);return}
  if(n==='askover'){i.value='';home();go('chat');send(v);return}
  if(n==='askfile'){const a=artOf(id);i.value='';home();go('chat');send(`About the file ${a.dir}/${a.file}: ${v}`);return}
  if(n==='answer'){const b=q('button',f);if(b.disabled)return;b.disabled=true;
    try{await api(`tasks/${id}/answer`,{text:v});etag='';i.value='';i.blur();hide();toast('Thanks. Toad is carrying on');await poll()}catch(e){b.disabled=false;hide();sorry(e)}return}
  if(n==='addmem'||n==='addrule'){const kind=n==='addmem'?'fact':'rule';i.value='';once(n,async()=>{await api('memory',{add_rules:[{kind,content:v}]});etag='';await poll()})}}

/* ── Calls ──
   What is said shows up in the chat as it is said. Afterwards the phone saves the call as one message. */
let talkLog=[],callDone=0,vn=0,home2='';
const voices=[['Willow',1],['Reed',6],['Juniper',3],['Ash',8]],mine=()=>{let i=0;try{i=+localStorage.getItem('toad-voice')||0}catch{}return voices[i]?i:0};
const O=document.createElement('button');O.id='oncall';O.className='glass p';O.dataset.a='backcall';$('app').append(O);
const note={line:'Reconnecting…',mic:'Tap Toad to turn the microphone back on',paused:'Tap Toad to carry on'};
let shown='';
const words1=(k,t,r)=>{const l=talkLog.at(-1);if(l&&l.k===k&&l.r===r&&r)l.t+=' '+t;else talkLog.push({n:'v'+(++vn),at:Date.now(),k,t,r,files:[]});chat();c.drawLog()};
const call=window.toadCall({voice:()=>voices[mine()][1],on:{
 state(s,p){const v=p?(s==='join'?'join':'listen'):s;if(v+p===shown&&c.voice)return;shown=v+p;if(v!=='join')c.dot=0;c.voice=v;c.capn=note[p]||'';c.loud=0;
  $('mutei').setAttribute('aria-label',call.muted?'Unmute':'Mute');put($('mutei'),ic(call.muted?'microphone-slash':'microphone'));O.textContent=p==='line'?'Reconnecting…':'On a call with Toad';refresh()},
 level(v){c.loud=v<.04?0:Math.min(1,v*1.3)},
 you:t=>words1('me',t),say:(r,t)=>words1('it',t,r),
 cut(r){const l=talkLog.findLast(l=>l.r===r);if(l&&!/…$/.test(l.t)){l.t+=' …';chat();c.drawLog()}},
 task(){toast('Toad is on it');poll()},
 ended(w){shown='';c.loud=0;if(c.voice)c.stage(0);callDone=talkLog.some(l=>l.k==='me')?Date.now():0;if(!callDone)talkLog=[];chat();refresh();
  if(w==='unsupported')sheet(sheets.secure);else if(w==='denied')toast('Toad needs the microphone. Allow it in your browser’s settings for this page');else if(w)toast(w);
  if(callDone)setTimeout(()=>{etag='';poll()},1500)}}});
$('hero').addEventListener('click',()=>call.tap());

/* ── Voice messages ──
   Recorded in the message box, written down by the phone, then sent as a normal message or left to edit. */
const box=()=>q('#dock-chat .box'),bars=[];let noting=0,barN=0,barP=0;
const noteDraw=()=>qa('#note .bars i').forEach((e,i,l)=>{e.style.transform=`scaleY(${Math.max(.08,bars[bars.length-l.length+i]||0)})`});
const noteClose=()=>{note1.clear();noting=0;bars.length=0;box().classList.remove('rec','busy');q('#note .clock').textContent='0:00';noteDraw()};
const note1=window.toadNote({on:{
 level(v,t){barP=Math.max(barP,v);if(++barN%2===0){bars.push(barP);barP=0;if(bars.length>60)bars.shift();noteDraw()}q('#note .clock').textContent=`${Math.floor(t/6e4)}:${String(Math.floor(t/1e3)%60).padStart(2,'0')}`},
 stopped(){if(!noting)return;if(note1.ms<400){noteClose();return}if(note1.ms>=3e5)toast('That’s the five-minute limit. Send it or turn it into text')},
 failed(w){noteClose();if(w==='unsupported')sheet(sheets.secure);else toast(w==='denied'?'Toad needs the microphone. Allow it in your browser’s settings for this page':w)}}});
async function noteDone(now){if(noting!==1)return;if(now&&uploads){toast('Still uploading');return}
 note1.stop();if(note1.ms<400){noteClose();return}noting=2;box().classList.add('busy');q('#note .clock').textContent='Writing…';
 try{const r=await api('transcribe',{audio:await b64(note1.audio)},120000);if(noting!==2)return;const t=String(r.text||'').trim(),i=$('msg');noteClose();
  if(!t){toast('Toad didn’t hear any words');return}
  const all=[i.value.trim(),t].filter(Boolean).join(' ');if(now){i.value='';grow(i);send(all)}else{i.value=all;grow(i);i.focus()}sync()}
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
  await api('push',{subscription:s.toJSON()});bell=1;refresh()}
/* After signing in again, a device that already allowed notifications is connected again by itself */
async function bells(){if(!isSecureContext||why())return;try{const r=await api('push');bell=r.on?1:0;if(!r.on&&Notification.permission==='granted'){const s=await(await navigator.serviceWorker.ready).pushManager.getSubscription();if(s)await ring1()}refresh()}catch{}tidy()}
/* A call may be coming: let the phone load what it needs while the app is in use */
let readied=0;const getReady=()=>{if(!isSecureContext||!signed||document.hidden||Date.now()-readied<18e4)return;readied=Date.now();api('ready',{}).catch(()=>{})};
addEventListener('pointerdown',getReady,{passive:true});
function tidy(){getReady();if(!isSecureContext||!signed)return;navigator.clearAppBadge?.().catch(()=>{});navigator.serviceWorker?.ready.then(r=>r.getNotifications?.()).then(l=>l?.forEach(n=>n.close())).catch(()=>{})}
/* Opened from a notification: go straight to what it was about */
function openTo(x){if(!signed||!x)return;hide();home();if(x==='tasks'){go('tasks');return}if(/^[ag][\w-]{1,64}$/.test(x)&&task(x)){go('chat');A.task(x)}else go('chat')}
function opened(){const x=new URLSearchParams(location.search).get('open');if(x){history.replaceState(null,'','/');openTo(x)}}
navigator.serviceWorker?.addEventListener('message',e=>{if(e.data?.open)poll().then(()=>openTo(String(e.data.open)))});

/* ── Sign in ── */
const G=document.createElement('section');G.id='gate';G.hidden=true;document.body.insertBefore(G,$('splash'));let gt=null,mode='',lock=0,lt=0;
/* Keep every sign-in field above the on-screen keyboard */
const vv=visualViewport,room=()=>{if(!vv||vv.scale!==1)return;const k=innerHeight-vv.height>120;G.classList.toggle('kb',vv.height<560);G.style.height=k?vv.height+'px':'';G.style.top=k?vv.offsetTop+'px':'';G.style.bottom=k?'auto':''};
vv?.addEventListener('resize',room);vv?.addEventListener('scroll',room);room();
function gate(m,note=''){
  if(m!=='down'){if(call.live)call.end();noteClose();talkLog=[];signed=false;clearTimeout(timer);st=null;etag='';seen=null;out=[];c.atts=[];tasks.length=arts.length=0;fids.clear();logs.all=[];c.busy='';hide();drawer(false);while(stack.length)home();document.activeElement?.blur?.();refresh();pill()}
  mode=m;const f=(n,ph,x)=>`<label class="field"><input name="${n}" placeholder="${ph}" aria-label="${ph}" ${x}></label>`;
  G.innerHTML=`<svg class="toad" viewBox="-50 -50 100 100" aria-hidden="true"></svg><h1>${{new:'Choose a passcode',in:'Enter your passcode',down:'Can’t reach your Redmi'}[m]}</h1>
   <p>${{new:'Run the setup command on your laptop to see the code.',in:'Toad is private to you.',down:'Check that Tailscale is on, and that the phone has internet.'}[m]}</p>
   <form id="gatef" novalidate><input name="username" autocomplete="username" value="toad" tabindex="-1" aria-hidden="true" class="vh" readonly>${m==='new'?f('code','Setup code','type="text" autocomplete="one-time-code" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="next"')+f('passcode','New passcode','type="password" autocomplete="new-password" minlength="6" enterkeyhint="next"')+f('again','Repeat the passcode','type="password" autocomplete="new-password" minlength="6" enterkeyhint="go"'):m==='in'?f('passcode','Passcode','type="password" autocomplete="current-password" enterkeyhint="go"'):''}
   <p class="err" role="alert">${esc(note)}</p><button class="btn go p">${{new:'Set up Toad',in:'Unlock',down:'Try again'}[m]}</button></form>`;
  gt=new Toad(q('svg',G));G.hidden=false;$('root').inert=true;locked()}
function locked(s){if(s)lock=Date.now()+s*1000;clearTimeout(lt);const b=q('button',G),l=Math.ceil((lock-Date.now())/1000);if(!b)return;b.disabled=l>0&&mode==='in';if(l>0&&mode==='in'){q('.err',G).textContent=`Too many tries. Try again in ${l>90?Math.ceil(l/60)+' minutes':l+' seconds'}.`;lt=setTimeout(locked,1000)}else if(/^Too many/.test(q('.err',G)?.textContent||''))q('.err',G).textContent=''}
async function enter(f){const E=q('.err',f),b=q('button',f),v=n=>f.elements[n]?.value||'',bad=(t,n)=>{E.textContent=t;f.elements[n]?.focus()};if(b.disabled)return;
  if(mode==='down'){b.disabled=true;await hello();return}
  if(mode==='new'){if(!v('code').trim())return bad('Enter the setup code.','code');if(v('passcode').length<6)return bad('Use at least 6 characters.','passcode');if(v('again')!==v('passcode'))return bad('The passcodes don’t match.','again')}
  else if(!v('passcode'))return bad('Enter your passcode.','passcode');
  b.disabled=true;E.textContent='';
  try{await api(mode==='new'?'setup':'login',mode==='new'?{code:v('code').trim(),passcode:v('passcode')}:{passcode:v('passcode')});gt.joy();document.activeElement?.blur?.();await enterApp()}
  catch(e){b.disabled=false;if(e.status===409&&mode==='new'){gate('in','A passcode is already set. Enter it here.');return}
    if(e.status===429){if(mode==='in')locked(e.retry||60);else E.textContent=e.message;return}
    if(mode==='in'){f.elements.passcode.value='';bad(e.status===401?'That’s not it. Try again.':e.message,'passcode')}else bad(e.message,'code')}}
async function enterApp(){signed=true;offline=0;await poll();if(!signed)return;bells();opened();G.classList.add('off');$('root').inert=false;setTimeout(()=>{if(signed){G.hidden=true;G.innerHTML='';gt=null}G.classList.remove('off')},420)}
async function hello(){try{const r=await api('session',null,8000);home2=r.secure_url||'';if(r.signed_in)await enterApp();else gate(r.setup?'new':'in')}catch{gate('down')}}

/* A quiet note under the toad when something is unreachable; what's on screen stays */
const P=document.createElement('p');P.id='off';P.className='glass';P.setAttribute('role','status');$('app').append(P);
function pill(){const h=st?.health,t=!signed?'':offline>1?'Can’t reach your Redmi':h&&!h.bridge?'Chat isn’t answering on your Redmi':h&&!h.agent?'Tasks aren’t answering on your Redmi':'';if(t)P.textContent=t;P.classList.toggle('on',!!t)}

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
return{msg,taskSheet,setScreen,over,drawMake,openArt,send,submit,poll,sheets,A:Acts,drawer:drawerHtml,own:()=>own,ready:hello(),
 todoNote:()=>st?.todos_error?'<p class="foot" style="padding-left:0">Couldn’t load your Google Tasks just now.</p>':'',
 frame(n,dt){O.classList.toggle('on',!!c.voice&&signed&&(c.tab!=='chat'||stack.length>0));if(gt&&!G.hidden)gt.draw('idle',n,dt,0)}}};
