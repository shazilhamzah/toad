/* Toad. On its own this is a demo on the sample data below. Served by the phone (<html data-live>), live.js swaps in the real agent. */
{
const LIVE='live' in document.documentElement.dataset;let Live=null;
const $=i=>document.getElementById(i),q=(s,e=document)=>e.querySelector(s),qa=(s,e=document)=>[...e.querySelectorAll(s)];
const esc=s=>String(s).replace(/[&<>"']/g,c=>`&#${c.charCodeAt()};`);
const ic=(n,s=22)=>LINE[n]?`<svg class="ln" width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true">${LINE[n]}</svg>`:`<svg width="${s}" height="${s}" viewBox="0 0 256 256" aria-hidden="true"><path d="${ICONS[n]||''}"/></svg>`;
const LINE={menu:'<path d="M4 6.5h16M4 12h16M4 17.5h8.5"/>',blocks:'<path d="M10.2 9.6H5.4a1.9 1.9 0 0 0-1.9 1.9v7.1a1.9 1.9 0 0 0 1.9 1.9h7.3a1.9 1.9 0 0 0 1.9-1.9v-2.2a1.4 1.4 0 0 0-1.4-1.4H3.5M10.2 9.6v10.9"/><rect x="13.6" y="3.4" width="7" height="7" rx="1.9"/>',waveform:'<path d="M3.2 12v.01M7.6 9.6v4.8M12 4.4v15.2M16.4 9.6v4.8M20.8 12v.01" stroke-width="1.8"/>',
 chat:'<path d="M12 3.9a8.1 8.1 0 0 1 0 16.2H4.7l1.4-2.6A8.1 8.1 0 0 1 12 3.9z"/>','chat-fill':'<path class="f" d="M12 3.9a8.1 8.1 0 0 1 0 16.2H4.7l1.4-2.6A8.1 8.1 0 0 1 12 3.9z"/>',tasks:'<path d="M3.6 7.3l2 2 3.7-4.8M13 7.2h7.4M13 17h7.4"/><circle cx="6.2" cy="17" r="2.5"/>','tasks-fill':'<path d="M3.6 7.3l2 2 3.7-4.8M13 7.2h7.4M13 17h7.4" stroke-width="2.3"/><circle class="f" cx="6.2" cy="17" r="2.7"/>',
 make:'<rect x="3.3" y="7.6" width="9.6" height="12.6" rx="2" transform="rotate(-6 8 14)"/><path d="M11 5.6l.2-1a2 2 0 0 1 2.3-1.6l5.3.9a2 2 0 0 1 1.6 2.3l-1.6 9.2a2 2 0 0 1-2.3 1.6l-1.6-.3"/>','make-fill':'<rect class="f" x="3.3" y="7.6" width="9.6" height="12.6" rx="2" transform="rotate(-6 8 14)"/><path class="f" d="M11 5.6l.2-1a2 2 0 0 1 2.3-1.6l5.3.9a2 2 0 0 1 1.6 2.3l-1.6 9.2a2 2 0 0 1-2.3 1.6l-1.6-.3L14.4 7.4a2 2 0 0 0-2.2-1.8z"/>',
 laptop:'<rect x="5.2" y="5" width="13.6" height="10.4" rx="1.9"/><path d="M3.2 15.4h17.6v1.7a2 2 0 0 1-2 2H5.2a2 2 0 0 1-2-2z"/>',plus:'<path d="M12 4.2v15.6M4.2 12h15.6"/>',x:'<path d="M5.4 5.4l13.2 13.2M18.6 5.4L5.4 18.6"/>',microphone:'<rect x="8.4" y="3.2" width="7.2" height="11.6" rx="3.6"/><path d="M4.9 11.6a7.1 7.1 0 0 0 14.2 0M12 18.7v2.6"/>',filter:'<path d="M3.8 6.6h16.4M7 12h10M10.2 17.4h3.6"/>',shuffle:'<path d="M3.5 7.2h2.8c5 0 6 9.6 11 9.6h3M3.5 16.8h2.8c1.6 0 2.8-1 3.8-2.3M13.6 9.4c1-1.300 2.100-2.200 3.700-2.200h3M18 4.700l2.500 2.500L18 9.700M18 14.300l2.500 2.500L18 19.300"/>',
 'arrow-clockwise':'<path d="M19.600 12a7.600 7.600 0 1 1-2.300-5.400l2.300 2.200M19.600 4.600v4.200h-4.200"/>',code:'<path d="M8.300 7.500L3.800 12l4.500 4.500M15.700 7.500l4.500 4.500-4.500 4.500M13.600 5l-3.200 14"/>',lightbulb:'<path d="M9.500 17.200v-1.500c0-.9-.5-1.600-1.200-2.200a6 6 0 1 1 7.400 0c-.7.6-1.200 1.300-1.200 2.200v1.500zM10 20.500h4"/>','arrow-down':'<path d="M12 4.500v15M5.500 13l6.500 6.500 6.500-6.500"/>','caret-down':'<path d="M5 8.700l7 7 7-7" stroke-width="2"/>','caret-right':'<path d="M8.700 5l7 7-7 7" stroke-width="2"/>','caret-left':'<path d="M15 4.800L7.800 12l7.200 7.200"/>'};
const calm=matchMedia('(prefers-reduced-motion:reduce)'),clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,v));
const clock=()=>new Date().toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'});
let uid=100;const nid=()=>++uid;

/* ───────── Sample data ───────── */
const chans=[
 {id:'all',name:'Everything',sub:'Your main channel',icon:'stack'},
 {id:'fin',name:'Finals',sub:'Exams and revision',icon:'graduation-cap',unread:1},
 {id:'fyp',name:'Final year project',sub:'Demo on Thursday',icon:'flask'},
 {id:'gym',name:'Gym',sub:'Three days a week',icon:'barbell'}];
const projects=[['Compiler Construction','12 chats'],['Final year project','8 chats'],['Portfolio site','3 chats']];
const mailText='Dear Dr. Farah,\n\nCould I have until Friday to submit lab report 4? I have two finals before then and want to finish the analysis properly.\n\nThank you,\nSam';
const tasks=[
 {id:1,st:'need',kind:'mail',title:'Ask for a lab report extension',note:'Email is ready to review',ch:'all',star:1,to:'farah.iqbal@example.edu',subj:'Extension for lab report 4',text:mailText,why:'You said on Monday that Friday would work better. The policy allows one extension.',steps:[['Read the submission policy','ok'],['Wrote the email','ok']]},
 {id:2,st:'need',kind:'ask',title:'Build my finals timetable',note:'Which section are you in?',ch:'fin',ask:'Which section are you in?',opts:['BCS-7A','BCS-7B','BCS-7C'],steps:[['Found the datesheet email','ok'],['Read the attached PDF','ok']],plan:['Picking out your exams','Checking for clashes','Writing your timetable'],answer:'Your timetable is ready. Five exams, no clashes.',make:'finals'},
 {id:3,st:'run',kind:'job',title:'Find everything due this week',ch:'all',steps:[['Checked your open tasks','ok'],['Looking through your calendar','run']],plan:['Searching university email','Reading 3 emails','Sorting by deadline'],answer:'Three things are due this week. The lab report tomorrow at 18:00, OS assignment 3 on Thursday, and your project proposal on Friday.'},
 {id:4,st:'todo',kind:'todo',title:'Print the lab report',note:'Library printer closes at 20:00',due:'18:00',ch:'all',star:1},
 {id:5,st:'todo',kind:'todo',title:'Register for next semester',note:'Opens Friday morning',due:'Fri',ch:'all'},
 {id:6,st:'sug',kind:'job',title:'Prepare a page for the project demo',note:'From an email about Thursday’s demo',ch:'fyp',steps:[],plan:['Reading the demo email','Gathering your project notes','Writing the slides'],answer:'I made four slides for the demo. The last one lists questions they might ask.',make:'demo'},
 {id:7,st:'later',kind:'todo',title:'Renew library card',note:'Expires in January',ch:'all'},
 {id:8,st:'done',kind:'job',title:'Plan tomorrow',when:'Yesterday',ch:'all',steps:[['Checked your calendar','ok'],['Saved a note','ok']],answer:'Tomorrow is clear until 14:00, so the morning is good for printing the lab report.'}];
const T={
 finals:()=>({name:'Finals timetable',type:'Document',html:`<h1>Finals timetable</h1><p class="by">BCS-7, five exams, no clashes</p><table><tr><th>Exam</th><th>When</th></tr>${[['Operating Systems','Mon 4 Jan, 09:00'],['Compiler Construction','Wed 6 Jan, 09:00'],['Software Engineering','Fri 8 Jan, 14:00'],['Numerical Computing','Mon 11 Jan, 09:00'],['Technical Writing','Wed 13 Jan, 14:00']].map(r=>`<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join('')}</table><h2>Where the time is tight</h2><p>Compiler Construction comes two days after Operating Systems. Start revising it this weekend.</p>`}),
 demo:()=>({name:'Project demo',type:'Slides',html:`<div class="slide"><h1>An agent that lives on an old phone</h1></div><div class="slide"><h1>What it does before you wake up</h1></div><p>Four slides, about six minutes. The last one lists questions they might ask.</p>`}),
 page:n=>({name:n,type:'Web page',html:`<h1>${esc(n)}</h1><p class="by">Updated today at ${clock()}</p><div class="bars">${[['Mon',45],['Tue',80],['Wed',60],['Thu',100],['Fri',35]].map((b,i)=>`<div class="${i===3?'y':''}"><i style="height:${b[1]}%"></i>${b[0]}</div>`).join('')}</div><h2>Thursday is the busy one</h2><p>OS assignment 3 and the project demo land on the same day.</p>`}),
 doc:n=>({name:n,type:'Document',html:`<h1>${esc(n)}</h1><p class="by">Draft, written today at ${clock()}</p><p>This is where the finished document would be, written from your notes, email and calendar.</p><h2>What to check</h2><p>Dates and names came from your email. Everything else is a first draft.</p>`}),
 sheet:n=>({name:n,type:'Sheet',html:`<h1>${esc(n)}</h1><table><tr><th>Subject</th><th>Hours</th></tr>${[['Operating Systems','6.5'],['Compiler Construction','4.0'],['Final year project','9.0'],['Numerical Computing','2.5']].map(r=>`<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join('')}</table>`})};
const art=(o,x)=>({id:nid(),n:uid,undo:[],color:'',big:0,...o,...x});
const arts=[
 art(T.page('Due this week'),{when:'Opened today',ch:'all'}),
 art(T.doc('Compiler Construction notes'),{when:'Opened 2 days ago',ch:'fin',html:`<h1>Compiler Construction</h1><p class="by">Notes from six lectures</p><h2>Lexing</h2><p>Turns characters into tokens. A finite automaton is enough because tokens never nest.</p><h2>Parsing</h2><p>Turns tokens into a tree. The exam favours removing left recursion, then building the LL(1) table.</p><h2>Asked most often</h2><p>First and follow sets, three-address code, and why a grammar is ambiguous.</p>`}),
 art(T.sheet('Study hours'),{when:'Opened last week',ch:'fin'}),
 art(T.doc('OS assignment 3 outline'),{when:'Opened last week',ch:'all'})];
arts.forEach((a,i)=>a.n=90-i);
const templates=[['list-checks','Daily to-do','What’s left today, refreshed every morning','page'],['envelope-simple','Email triage','What needs a reply, most urgent first','page'],['graduation-cap','Revision plan','Topics spread across the days you have','doc'],['calendar-blank','Week ahead','Classes, deadlines and free time','page'],['table','Expense sheet','What you spent, by category','sheet']];
const plugins=[
 {id:'gm',n:'Gmail',i:'envelope-simple',c:'#c8483c',k:'Email',on:1,d:'Read and draft personal email',r:0,w:1},{id:'ol',n:'Outlook',i:'envelope-simple',c:'#2f6fb5',k:'Email',on:1,d:'University email and calendar',r:0,w:1},
 {id:'gc',n:'Google Calendar',i:'calendar-blank',c:'#4079c9',k:'Study',on:1,d:'See and add events',r:0,w:1},{id:'gt',n:'Google Tasks',i:'list-checks',c:'#5b7fb8',k:'Study',on:1,d:'Keep your list in sync',r:0,w:0},
 {id:'cr',n:'Classroom',i:'graduation-cap',c:'#3b8a57',k:'Study',on:1,d:'Assignments and announcements',r:0,w:2},{id:'dc',n:'Discord',i:'discord-logo',c:'#5a63d6',k:'Email',on:1,d:'Talk to Toad from your server',r:0,w:0},
 {id:'no',n:'Notion',i:'note',c:'#55534d',k:'Files',on:0,d:'Search and write pages',r:0,w:1},{id:'dr',n:'Google Drive',i:'folder',c:'#b98a1c',k:'Files',on:0,d:'Find and read your files',r:0,w:1},{id:'gh',n:'GitHub',i:'cpu',c:'#3f3f46',k:'Build',on:0,d:'Follow issues and pull requests',r:0,w:1},
 {id:'sl',n:'Slack',i:'chats',c:'#7b3f7d',k:'Email',on:0,d:'Read and send messages',r:0,w:1},{id:'fg',n:'Figma',i:'palette',c:'#b5533c',k:'Build',on:0,d:'Look at designs and leave comments',r:0,w:1},{id:'sh',n:'Google Sheets',i:'table',c:'#2f7d4b',k:'Files',on:0,d:'Read and update spreadsheets',r:0,w:1}];
const skills=[['graduation-cap','Study notes','Turns slides into revision notes'],['file-text','Assignment kickstart','Outlines a brief and where the marks are'],['calendar-blank','Week planner','Fits work around your classes']];
const routines=[{id:1,n:'Clear out newsletters',w:'Every Sunday at 20:00',on:1},{id:2,n:'Check Classroom for new work',w:'Every day at 17:00',on:1},{id:3,n:'Summarise study hours',w:'Every Friday at 15:00',on:0}];
const memory=[{id:1,t:'You prefer mornings for deep work'},{id:2,t:'Dr. Farah Iqbal teaches Operating Systems lab'},{id:3,t:'You usually print at the library, not at home'},{id:4,t:'Replies to professors should be short and formal'}];
const rules=[{id:1,t:'Always ask before emailing a professor'},{id:2,t:'Newsletters can be archived without asking'}];
const S={brief:1,briefAt:'08:00',check:1,every:'3 hours',paused:0,quiet:1,model:'Neon',effort:'High',nNeed:1,nDone:1,nBrief:1,chats:1,voice:'Willow',theme:'system'};
const machines=[{n:'Redmi',s:'Toad runs here. 62% and charging',i:'device-mobile',on:1},{n:'Laptop',s:'Last seen 40 minutes ago',i:'laptop',on:0}];
const sessions=[{t:'Fix the calendar reminder bug',s:'Waiting for a reply',u:1},{t:'Tidy up the backup script',s:'Finished 2 hours ago'},{t:'Add tests for approvals',s:'Finished yesterday'}];
const logs={
 all:[{k:'time',t:'Today 08:00'},{k:'brief'},{k:'time',t:'Today 09:30'},{k:'tip'},{k:'time',t:'Today 13:10'},{k:'it',t:'I wrote the extension request. Have a look before it goes out.'},{k:'mail',id:1}],
 fin:[{k:'time',t:'Today 12:40'},{k:'it',t:'I found the datesheet and read it. One thing I can’t tell from the PDF.'},{k:'ask',id:2}],
 fyp:[{k:'time',t:'Yesterday 17:20'},{k:'it',t:'Your supervisor confirmed the demo for Thursday at 11:00.'},{k:'sug',id:6}],
 gym:[{k:'time',t:'Monday 19:05'},{k:'me',t:'Bench 60 kg, 3 sets of 8'},{k:'it',t:'Saved. That’s 2.5 kg up on last week.'}]};
if(LIVE){[tasks,arts,projects,templates,plugins,skills,routines,memory,rules,machines,sessions].forEach(a=>a.length=0);chans.length=1;for(const l in logs)delete logs[l];logs.all=[]}
for(const l in logs)logs[l].forEach(m=>m.n=nid());
let ch='all',tab='chat',sheetFn=null,busy='',voice='',make={type:'All types',sort:'Recent',view:'list',kind:'Web page'},tf={q:null,f:'All tasks'},shut={later:1,done:1},atts=[],tip='',browser=0;
const task=id=>tasks.find(t=>t.id==id),artOf=id=>arts.find(a=>a.id==id),chan=(id=ch)=>chans.find(c=>c.id===id);
const by=(s,c)=>tasks.filter(t=>t.st===s&&(!c||c==='all'||t.ch===c));

/* ───────── Toad ───────── */
class Toad{
  constructor(svg){this.svg=svg;svg.innerHTML='<path class="bd"/><circle class="bm"/><circle class="bm"/><ellipse class="th"/><ellipse class="ey"/><ellipse class="ey"/><rect class="pu"/><rect class="pu"/><path class="mo"/>';
    this.bd=q('.bd',svg);this.bm=qa('.bm',svg);this.th=q('.th',svg);this.ey=qa('.ey',svg);this.pu=qa('.pu',svg);this.mo=q('.mo',svg);this.v=null;this.g={k:'',s:0,end:0};this.next=1.6;this.blink=2;this.ph=0}
  target(s,t,L){
    const still=calm.matches,b=still?0:Math.sin(t*1.9);
    const o={rx:30,ry:23+b*.7,x:0,y:3-b*.4,bump:10,eye:1,px:0,py:0,mw:20,mc:5.5,amp:.5,my:6,mo:1,sw:4.4,th:0,wob:.012};
    if(s==='dot')return{...o,rx:13,ry:13+b,y:0,bump:0,eye:0,mw:0,mc:0,amp:0,my:0,mo:0,sw:3,wob:.07};
    if(s==='listen'||s==='speak'||s==='mute'){const m=s==='mute';return{...o,rx:25,ry:22,y:0,bump:7.6,eye:m?.12:1,py:m?0:-1.2,px:m?0:Math.sin(t*.9)*1.4,mw:47,mc:0,my:4,amp:m?0:.7+L*(s==='speak'?11:8),sw:3.4,th:s==='speak'?L*5:0,wob:.01+L*.02}}
    if(s==='sleep')return{...o,rx:33,ry:15.5+b*1.2,y:11-b*.6,bump:8,eye:0,mc:2,mw:15,amp:0,my:3};
    if(s==='think')return{...o,px:still?0:Math.sin(t*2.6)*3,py:-3.2,mc:1,amp:still?0:2.6,mw:21,y:3+Math.abs(b)*-1};
    if(s==='work'&&!still){const h=Math.abs(Math.sin(t*4.2)),sq=Math.pow(1-h,3);return{...o,y:4-9*h+sq*3,ry:23.5-sq*4+h*1.5,rx:30+sq*3.5-h*1.5,mc:4.5,py:1.5}}
    if(!still){
      if(t>this.next){const k=['look','look','hop','croak','croak'][Math.floor(Math.random()*5)];this.g={k,s:t,end:t+{look:1.5,hop:.6,croak:1.5}[k],d:Math.random()<.5?-1:1};this.next=this.g.end+1.6+Math.random()*3.5}
      if(t<this.g.end){const p=(t-this.g.s)/(this.g.end-this.g.s),u=Math.sin(Math.PI*p),k=this.g.k;
        if(k==='look'){o.px=3.6*this.g.d*Math.min(1,u*3);o.x=1.4*this.g.d*Math.min(1,u*3)}
        if(k==='croak'){const c=Math.abs(Math.sin(Math.PI*2*p));o.th=10*c;o.ry+=1.5*c;o.mc=4}
        if(k==='hop'||k==='joy'){const n=k==='joy'?2:1,h=Math.abs(Math.sin(Math.PI*n*p)),sq=Math.pow(1-h,4);o.y-=(k==='joy'?17:11)*h;o.ry+=h*2-sq*4;o.rx+=sq*3-h*2;if(k==='joy'){o.mc=8;o.mw=22}}}
      if(t>this.blink){if(t>this.blink+.13)this.blink=t+1.8+Math.random()*3.6;o.eye=.06}}
    return o}
  joy(){this.g={k:'joy',s:now,end:now+.95};this.next=now+3}
  croak(){this.g={k:'croak',s:now,end:now+1.3,d:1};this.next=now+4}
  draw(s,t,dt,L=0){const o=this.target(s,t,L);if(!this.v)this.v={...o};const v=this.v,k=1-Math.exp(-dt*17);for(const p in o)v[p]+=(o[p]-v[p])*(p==='eye'?1-Math.exp(-dt*42):p==='amp'?1-Math.exp(-dt*28):k);
    this.ph+=dt*(s==='think'?7:s==='speak'?11:s==='listen'?8:2.2);const f=n=>n.toFixed(2);
    let d='';const P=[];for(let i=0;i<20;i++){const a=i/20*6.2832,w=1+v.wob*(Math.sin(a*3+t*1.3)+.6*Math.sin(a*2-t*1.7)),c=Math.cos(a),n=Math.sin(a);P.push([v.x+Math.sign(c)*Math.pow(Math.abs(c),.94)*v.rx*w,v.y+Math.sign(n)*Math.pow(Math.abs(n),.94)*v.ry*w])}
    const mid=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2];let m=mid(P[19],P[0]);d=`M${f(m[0])} ${f(m[1])}`;for(let i=0;i<20;i++){m=mid(P[i],P[(i+1)%20]);d+=`Q${f(P[i][0])} ${f(P[i][1])} ${f(m[0])} ${f(m[1])}`}this.bd.setAttribute('d',d+'Z');
    const ex=v.rx*.54,ey=v.y-v.ry*.82;[-1,1].forEach((n,i)=>{const x=v.x+n*ex,b=this.bm[i],e=this.ey[i],p=this.pu[i],r=v.bump*.66;b.setAttribute('cx',f(x));b.setAttribute('cy',f(ey));b.setAttribute('r',f(Math.max(0,v.bump)));
      e.setAttribute('cx',f(x));e.setAttribute('cy',f(ey));e.setAttribute('rx',f(r));e.setAttribute('ry',f(Math.max(v.bump>3?.9:0,r*v.eye)));
      const pw=r*1.12,ph=r*.82*v.eye;p.setAttribute('x',f(x+v.px-pw/2));p.setAttribute('y',f(ey+v.py*.6-ph/2));p.setAttribute('width',f(pw));p.setAttribute('height',f(Math.max(0,ph)));p.setAttribute('rx',f(ph/2));p.style.opacity=v.eye>.3?1:0});
    const th=this.th;th.setAttribute('cx',f(v.x));th.setAttribute('cy',f(v.y+v.ry*.62));th.setAttribute('rx',f(v.th*1.5));th.setAttribute('ry',f(v.th));
    const N=24;let l='';const Q=[];for(let i=0;i<=N;i++){const u=i/N*2-1,en=1-u*u;Q.push([v.x+u*v.mw,v.y+v.my-v.mc*u*u+v.mc*.35+v.amp*en*(Math.sin(u*(v.mw>30?9:6)+this.ph)+.35*Math.sin(u*17-this.ph*1.4))])}
    l=`M${f(Q[0][0])} ${f(Q[0][1])}`;for(let i=1;i<N;i++){const e=mid(Q[i],Q[i+1]);l+=`Q${f(Q[i][0])} ${f(Q[i][1])} ${f(e[0])} ${f(e[1])}`}
    this.mo.setAttribute('d',l);this.mo.setAttribute('stroke-width',f(v.sw));this.mo.style.opacity=clamp(v.mo)}
}

/* ───────── Springs: real time, start from where things are ───────── */
const live=new Set();
const spring=(x,r,z,fn,eps)=>{const s={x,v:0,to:x,r,z,fn,eps,end:null,go(to,v,end){s.to=to;if(v!=null)s.v=v;s.end=end||null;if(calm.matches){s.x=to;s.v=0;fn(to);end&&end();return}live.add(s)},set(x){live.delete(s);s.x=s.to=x;s.v=0;fn(x)}};return s};
const step=dt=>{for(const s of live){const w=6.283/s.r,n=Math.ceil(dt/.004),h=dt/n;for(let i=0;i<n;i++){s.v+=(-w*w*(s.x-s.to)-2*s.z*w*s.v)*h;s.x+=s.v*h}
  if(Math.abs(s.x-s.to)<(s.eps||.15)&&Math.abs(s.v)<(s.eps?.02:6)){s.x=s.to;s.v=0;live.delete(s);s.fn(s.x);const e=s.end;s.end=null;e&&e()}else s.fn(s.x)}};
const track=()=>{let h=[];return{add(v,t){h.push([v,t]);h=h.slice(-5)},v(){const a=h[0],b=h.at(-1);return b&&b[1]>a[1]?(b[0]-a[0])/(b[1]-a[1])*1000:0}}};

const safe=document.createElement('div');safe.style.cssText='position:fixed;top:0;height:env(safe-area-inset-top,0px)';document.body.append(safe);

/* ───────── Rendering: touch only what changed ───────── */
const last=new WeakMap();
function put(el,html){if(!el||last.get(el)===html)return;last.set(el,html);const ty=LIVE&&typing(el);
  const f=el.contains(document.activeElement)&&document.activeElement.dataset.a,was={};qa('[data-k]',el).forEach(e=>was[e.dataset.k]=e.style.cssText);
  el.innerHTML=html;qa('[data-k]',el).forEach(e=>{const n=e.style.cssText,o=was[e.dataset.k];if(o&&o!==n){e.style.cssText=o;e.getBoundingClientRect();e.style.cssText=n}});
  if(f)qa('[data-a]',el).find(e=>e.dataset.a===f)?.focus({preventScroll:true});ty&&ty()}
const typing=el=>{const a=document.activeElement;if(!el.contains(a)||!a.matches('input,textarea'))return;const f=a.closest('form')?.dataset.f,i=qa('input,textarea',a.form||el).indexOf(a),v=a.value,p=a.type==='text'||a.tagName==='TEXTAREA'?a.selectionStart:null;return()=>{const n=a.id?$(a.id):f&&qa('input,textarea',qa('form',el).find(x=>x.dataset.f===f)||document.createElement('i'))[i];if(!n)return;n.value=v;n.focus({preventScroll:true});if(p!=null)n.setSelectionRange(p,p)}};
const btn=(a,l,c='',i='')=>`<button type="button" class="btn p ${c}" data-a="${a}">${i?ic(i,18):''}${l}</button>`;
const sq=(a,l,i)=>`<button type="button" class="btn sq p" data-a="${a}" aria-label="${l}">${ic(i,20)}</button>`;
const sw=(a,on,l)=>`<button class="sw" role="switch" aria-checked="${!!on}" aria-label="${esc(l)}" data-a="${a}"></button>`;
const segs=(a,o,v)=>`<div class="segs">${o.map(x=>`<button class="p" data-a="${a}:${x}" aria-pressed="${x===v}">${x}</button>`).join('')}</div>`;
const sec=(h,b,more='')=>`<section class="sec"><header><h2>${h}</h2>${more}</header>${b}</section>`;
const paper=a=>`<div class="paper" style="--c:${a.color}">${a.html.replace('<h1',`<h1 style="${a.color?`color:${a.color};`:''}${a.big?`font-size:${2+a.big*.5}rem`:''}"`)}</div>`;
const thumb=a=>`<div class="thumb" aria-hidden="true">${paper(a)}</div>`;

const word={need:'Needs you',run:'Working',todo:'Not started',sug:'Suggested',later:'Saved for later',done:'Resolved',stop:'Stopped'};
const line=t=>t.ln!=null?t.ln:t.st==='run'?t.steps.at(-1)?.[0]||'Starting':t.st==='done'?`${t.out||'Resolved'}${t.when?` · ${t.when}`:''}`:t.st==='stop'?'Stopped':t.st==='sending'?'Sending':t.st==='todo'?`Not started${t.note?` · ${t.note}`:''}`:t.note||word[t.st];
function ring(t){
  const n=(t.steps?.length||0)+(t.plan?.length||0),d=(t.steps||[]).filter(s=>s[1]==='ok').length;
  if(t.st==='done')return ic('check-circle-fill').replace('<svg','<svg class="ok"');
  if(t.st==='run')return`<svg viewBox="0 0 24 24"><circle class="bg" cx="12" cy="12" r="9"/><circle class="pr" data-k="r${t.id}" cx="12" cy="12" r="9" pathLength="100" stroke-dasharray="100" style="stroke-dashoffset:${Math.round(100-100*(d+.35)/Math.max(1,n))}"/></svg>`;
  if(t.st==='need'||t.st==='sending')return'<svg viewBox="0 0 24 24"><circle class="solid" cx="12" cy="12" r="5"/></svg>';
  return'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" stroke-dasharray="1.2 3.5" stroke-linecap="round"/></svg>'}
const row=t=>`<div class="row tk ${t.st==='done'?'gone':''}">${!LIVE&&['todo','later','done','stop'].includes(t.st)?`<button class="ring p" data-a="tick:${t.id}" aria-label="${t.st==='done'?'Reopen':'Resolve'} ${esc(t.title)}">${ring(t)}</button>`:`<span class="ring ${t.st==='need'?'need':''}">${ring(t)}</span>`}<button class="g p" data-a="task:${t.id}"><span class="t" style="font-weight:400">${esc(t.title)}</span><span class="s fade">${esc(line(t))}</span></button>${t.due&&t.st!=='done'?`<time class="when num">${t.due}</time>`:''}</div>`;

/* ── Chat ── */
const jobCard=t=>`<button class="mini p" data-a="task:${t.id}" style="padding:12px 16px 12px 18px"><span class="ring ${t.st==='need'?'need':''}" style="margin-left:-12px">${ring(t)}</span><span class="g"><span class="t">${esc(t.title)}</span><span class="s one">${esc(line(t))}</span></span>${ic('caret-right',14)}</button>`;
function msg(m){if(Live)return Live.msg(m);const t=m.id&&task(m.id);
 switch(m.k){
  case'time':return`<p class="stamp">${m.t}</p>`;
  case'chose':return`<p class="stamp ch">You chose <b>${esc(m.t)}</b></p>`;
  case'me':return`<p class="b me">${m.v?ic('waveform',17):''}${m.f?`<span class="dim">${esc(m.f)}\n</span>`:''}${esc(m.t)}</p>`;
  case'it':return`${m.re?`<button class="re" data-a="task:${m.re}">${ic('chat',12)}${esc(task(m.re)?.title||'Task')}</button>`:''}<p class="b it">${m.v?ic('waveform',17):''}${esc(m.t)}</p>`;
  case'think':return`<p class="think">${esc(m.t)}</p>`;
  case'job':return jobCard(t);
  case'art':{const a=artOf(m.id2);return a?`<button class="mini p" data-a="art:${a.id}">${thumb(a)}<span class="g"><span class="t">${esc(a.name)}</span><span class="s">${a.type}</span></span>${ic('caret-right',14)}</button>`:'<p class="foot">This file was deleted.</p>'}
  case'brief':return`<article class="card brief"><svg class="doodle" viewBox="0 0 52 46" aria-hidden="true"><path d="M8 4.500L30 3l1.500 30-22 1.500z"/><path d="M13 11l12-.8M13.300 16.500l13-.8M13.600 22l8-.5"/>${[[0,0],[1.6,-1],[-1,1.300]].map(p=>`<g transform="translate(${p[0]} ${p[1]})"><circle cx="34" cy="26" r="8.500"/><path d="M40 32.500l8.500 8.500M30 24.500q1.500-3.500 5-3.500"/></g>`).join('')}</svg><h3>Hey, Sam!</h3><p>You’ve got a light day, so I hope it gives you some breathing room. Your only meeting is at 14:00.</p><ul><li><button class="lk" data-a="task:4">${ic('chat',15)}Print the lab report today</button><p>It’s due at 18:00. I suggest printing it before your meeting, while the library is quiet.</p></li><li><button class="lk" data-a="task:1">${ic('chat',15)}Ask for an extension</button><p>I’ve drafted the email to Dr. Farah for you.</p></li></ul></article>`;
  case'tip':{const I=['list-checks','blocks','pencil-simple','clock','calendar-blank','file-text','folder'];return`<article class="card"><p class="sm">Tool of the day</p><h3>Keep topics organized in channels</h3><div class="trail" aria-hidden="true">${I.map((x,i)=>`<i class="${i===6?'n':''}">${ic(x,i===6?18:14)}</i><u class="${i===6?'f':''}"></u>`).join('')}<i class="f"></i></div><p>You’ve mentioned the portfolio site five times this week. A channel would keep its notes and tasks in one place.</p>${tip?'':`<div class="acts">${btn('tipyes','Create channel','go')}${btn('tipno','Not now')}</div>`}</article>`}
  case'sug':return t.st!=='sug'?jobCard(t):`<article class="card"><p class="sm">Suggested task</p><h3>${esc(t.title)}</h3><p class="dim">${esc(t.note)}. I’d gather your notes and write four short slides.</p><div class="acts">${btn('start:'+t.id,'Do it','go')}${btn('later:'+t.id,'Save for later')}${sq('dismiss:'+t.id,'Dismiss','x')}</div></article>`;
  case'mail':return t.st!=='need'?jobCard(t):`<article class="card"><h3>Send this email?</h3>${letter(t)}<p class="why">${ic('sparkle',18)}<span>${esc(t.why)}</span></p><div class="acts w">${btn('send:'+t.id,'Send','go')}${btn('nosend:'+t.id,'Don’t send')}${sq('mailmenu:'+t.id,'More options','dots-three')}</div></article>`;
  case'ask':return t.st!=='need'?jobCard(t):`<article class="card"><h3>${esc(t.ask)}</h3><p class="dim sm">For your finals timetable. You can also type an answer.</p><div class="acts">${t.opts.map(o=>btn(`pick:${t.id}:${o}`,o)).join('')}</div></article>`;
  case'rout':{const r=routines.find(r=>r.id===m.id2);return r?`<div class="mini" style="padding:12px 16px">${ic('repeat')}<span class="g"><span class="t">${esc(r.n)}</span><span class="s">${esc(r.w)}</span></span>${sw('rout:'+r.id,r.on,r.n)}</div>`:'<p class="foot">Routine deleted.</p>'}
  case'mem':return memory.some(x=>x.id===m.id2)?`<div class="mini" style="padding:8px 8px 8px 16px">${ic('brain')}<span class="g"><span class="t">Saved to memory</span><span class="s one">${esc(m.t)}</span></span>${btn('forget:'+m.id2,'Undo')}</div>`:'<p class="foot">Removed from memory.</p>';
  case'foot':return'<p class="foot">Toad is AI and can make mistakes.</p>'}
 return''}
const letter=t=>`<div class="letter"><dl><dt>To</dt><dd>${esc(t.to)}</dd><dt>Subject</dt><dd>${esc(t.subj)}</dd></dl><div class="txt" ${t.edit?`contenteditable="true" role="textbox" aria-label="Email text" data-edit="${t.id}"`:''}>${esc(t.text)}</div></div>${t.edit?`<div class="acts">${btn('edited:'+t.id,'Save changes')}</div>`:''}`;
const nodes=new Map();let shown='';
function drawLog(){const log=$('log'),col=log.firstElementChild,list=logs[ch],fresh=shown!==ch;if(fresh){col.innerHTML='';nodes.clear();shown=ch}
  const low=fresh||log.scrollHeight-log.scrollTop-log.clientHeight<140;let add=0;
  const keep=new Set(list.map(m=>m.n));for(const[n,e]of nodes)if(!keep.has(n)){e.remove();nodes.delete(n)}
  list.forEach((m,i)=>{let e=nodes.get(m.n);if(!e){e=document.createElement('div');e.className='m'+(fresh?'':' new');nodes.set(m.n,e);add=1}if(col.children[i]!==e)col.insertBefore(e,col.children[i]||null);e.classList.toggle('near',m.k==='it'&&list[i-1]?.k==='it'&&!m.re);if(!(q('[contenteditable]',e)===document.activeElement&&document.activeElement!==document.body))put(e,msg(m))});
  if(low||(add&&(!LIVE||Live?.own())))requestAnimationFrame(()=>{byHand=0;fold(0);log.scrollTo({top:1e6,behavior:fresh||calm.matches?'auto':'smooth'})})}
const say=(m,c=ch)=>{m.n=nid();logs[c]=logs[c].filter(x=>x.k!=='foot'&&x.k!=='think');logs[c].push(m);if(m.k==='it')logs[c].push({k:'foot',n:nid()});if(m.k==='it'&&(c!==ch||tab!=='chat')&&c!==ch)chan(c).unread=1;return m};

/* ── Tasks ── */
let pulling=0;/* redrawing under a finger would lose the touch */
function drawTasks(){if(pulling)return;
  const f=t=>(tf.f==='All tasks'||(tf.f==='Important'?t.star:chan(t.ch).name===tf.f))&&(!tf.q||(t.title+line(t)).toLowerCase().includes(tf.q.toLowerCase()));
  const open=t=>t.star&&!['done','stop','later','sug'].includes(t.st);
  const g=LIVE?[['need','Needs you'],['run','Working on'],['todo','On your list'],['done','Finished']]:[['star','Important',open],['need','Needs you'],['run','Working on'],['todo','To do'],['sug','Suggested'],['later','Saved for later'],['done','Resolved']];
  const body=g.map(([s,h,w])=>{const l=tasks.filter(t=>(w?w(t):!open(t)&&(t.st===s||(s==='run'&&t.st==='sending')||(s==='done'&&t.st==='stop')))&&f(t)).sort((a,b)=>s==='done'?(b.fin||0)-(a.fin||0):0);if(!l.length)return'';const c=shut[s]&&!tf.q;
    return`<section class="sec q"><button class="h" data-a="fold:${s}" aria-expanded="${!c}">${h} · <span class="num" style="margin-left:-3px">${l.length}</span>${ic('caret-down',13)}</button>${c?'':s==='sug'?l.map(t=>`<div class="mini" style="padding:11px 11px 11px 16px;margin-bottom:8px"><button class="g p" data-a="task:${t.id}"><span class="t">${esc(t.title)}</span><span class="s one">${esc(t.note)}</span></button>${btn('start:'+t.id,'Do it','go')}${sq('dismiss:'+t.id,'Dismiss','x')}</div>`).join(''):l.map(row).join('')}</section>`}).join('');
  put($('tasks'),`<div class="tt"><h2>${esc(tf.f)}</h2><button data-a="tsearch" aria-label="Search tasks" aria-pressed="${tf.q!=null}">${ic('magnifying-glass',20)}</button>${LIVE?'':`<button data-a="tfilter" aria-label="Filter">${ic('filter',20)}</button>`}</div>${tf.q!=null?`<div class="field" style="margin:4px 0 14px">${ic('magnifying-glass',20)}<input id="tq" value="${esc(tf.q)}" placeholder="Search tasks" aria-label="Search tasks"></div>`:''}<div id="tl">${body||'<p class="empty">Nothing here. Add a task below and Toad starts on it right away.</p>'}${Live?.todoNote()||''}</div>`);pr.fn(pr.x)}

/* ── Make ── */
const list=()=>arts.filter(a=>make.type==='All types'||a.type===make.type).sort((a,b)=>make.sort==='Name'?a.name.localeCompare(b.name):b.n-a.n);
const kinds={'Web page':'globe','Document':'file-text','Slides':'presentation','Sheet':'table'};
const pics={'Web page':['<rect x="32" y="1" width="44" height="64" rx="6" pathLength="1"/><path pathLength="1" d="M39 10h16"/><path pathLength="1" d="M39 17h30M39 22h24"/><rect x="39" y="30" width="16" height="6" rx="3" pathLength="1"/><rect x="39" y="42" width="30" height="16" rx="3" pathLength="1"/>','<rect x="32" y="1" width="44" height="64" rx="6"/><path class="k" d="M39 10h16"/><path d="M39 17h28M39 22h22"/><rect class="a" x="39" y="30" width="16" height="6" rx="3"/><rect class="a" x="39" y="42" width="30" height="16" rx="3"/>'],
 Document:['<rect x="32" y="1" width="44" height="64" rx="6" pathLength="1"/><path pathLength="1" d="M39 11h20"/><path pathLength="1" d="M39 20h30M39 26h30M39 32h22"/><path pathLength="1" d="M39 42h14M39 49h30M39 55h26"/>','<rect x="32" y="1" width="44" height="64" rx="6"/><path class="k" d="M39 11h20"/><path d="M39 20h30M39 26h30M39 32h22M39 49h30M39 55h26"/><path class="k" d="M39 42h14"/>'],
 Slides:['<rect x="8" y="3" width="92" height="58" rx="6" pathLength="1"/><path pathLength="1" d="M18 16h32"/><path pathLength="1" d="M18 27h28M18 34h20"/><rect x="60" y="24" width="30" height="27" rx="3" pathLength="1"/>','<rect x="8" y="3" width="92" height="58" rx="6"/><path class="k" d="M18 16h32"/><path d="M18 27h28M18 34h20"/><rect class="a" x="60" y="24" width="30" height="27" rx="3"/>'],
 Sheet:['<rect x="12" y="3" width="84" height="58" rx="6" pathLength="1"/><path pathLength="1" d="M12 17h84"/><path pathLength="1" d="M12 31h84M12 46h84"/><path pathLength="1" d="M40 3v58M68 3v58"/>','<rect x="12" y="3" width="84" height="58" rx="6"/><path class="k" d="M19 10h12M47 10h12M75 10h12"/><path d="M19 24h14M47 24h10M75 24h8M19 38h10M47 38h12M19 53h12M75 53h10"/><rect class="a" x="69" y="32" width="26" height="13" rx="0"/>']};
const asks={'Web page':['A booking page for my bike shop','A page of everything due this week'],Document:['Notes from the last six lectures','A cover letter for an internship'],Slides:['A pitch deck for the bakery','Five slides on my final project'],Sheet:['What I spent this month','Study hours by subject']};
let idea={i:0,n:0,t:0,off:0,wait:0};
function ideaTick(){if(LIVE||tab!=='make'||idea.off||document.hidden||stack.length)return;const e=q('.idea');if(!e)return;const ks=Object.keys(kinds),k=ks[idea.i%4],txt=asks[k][Math.floor(idea.i/4)%2];
  if(e.dataset.k!==k){e.dataset.k=k;e.classList.remove('done');q('.pic',e).innerHTML=`<g class="wire">${pics[k][0]}</g><g class="full">${pics[k][1]}</g>`;q('.say b',e).innerHTML=ic(kinds[k],12)+k;e.dataset.t=txt}
  if(calm.matches){if(!e.classList.contains('done')){q('.say span',e).textContent=txt;e.classList.add('done')}return}
  if(idea.n<txt.length){idea.n++;q('.say span',e).textContent=txt.slice(0,idea.n);const p=idea.n/txt.length;qa('.wire>*',e).forEach((x,i,a)=>x.style.setProperty('--d',1-clamp(p*1.25*a.length-i*.8)));if(idea.n===txt.length)idea.wait=46}
  else if(idea.wait===40)e.classList.add('done');
  if(idea.wait&&!--idea.wait&&!calm.matches){idea.i++;idea.n=0;e.dataset.k=''}}
setInterval(ideaTick,56);
function drawMake(){const l=list();if(!$('mlist'))$('make').innerHTML='<div class="wrapi"></div><div id="mlist"></div>';
  put(q('.wrapi',$('make')),idea.off?'':`<button class="idea p" data-a="useidea" aria-label="Make this"><svg class="pic" viewBox="0 0 108 66" aria-hidden="true"></svg><span class="say"><b></b><span></span><i>${ic('arrow-up',10)}</i></span></button><button class="p" data-a="noidea" aria-label="Hide ideas">${ic('x',18)}</button>`);
  put($('mlist'),`${sec('Templates',`<div class="hs" style="margin:0 -16px;padding:0 16px">${templates.map((t,i)=>`<button class="tpl p" data-a="tpl:${i}"><span>${ic('lightbulb',18)}${ic('plus',18)}</span><span class="t">${t[1]}</span><span class="s">${t[2]}</span></button>`).join('')}</div>`)}
  <div class="tools"><button data-a="msort">${make.sort}${ic('caret-down',13)}</button><button data-a="mtype">${make.type}${ic('caret-down',13)}</button><button data-a="mview" aria-label="${make.view==='list'?'Show as grid':'Show as list'}">${ic(make.view==='list'?'squares-four':'rows',21)}</button></div>
  ${!l.length?'<p class="empty">Nothing of this type yet.</p>':make.view==='list'?l.map(a=>`<div class="row" style="min-height:66px"><button class="g p" style="display:flex;gap:12px;align-items:center" data-a="art:${a.id}">${thumb(a)}<span class="g" style="flex:1"><span class="t one">${esc(a.name)}</span><span class="s one">${a.type} · ${a.when}</span></span></button><button class="dots p" data-a="artmenu:${a.id}" aria-label="More for ${esc(a.name)}">${ic('dots-three')}</button></div>`).join(''):`<div class="grid">${l.map(a=>`<div><button class="p" data-a="art:${a.id}">${thumb(a)}<span class="t one">${esc(a.name)}</span><span class="s">${a.type}</span></button><button class="btn sq p" data-a="artmenu:${a.id}" aria-label="More for ${esc(a.name)}">${ic('dots-three')}</button></div>`).join('')}</div>`}`)}

/* ── Chrome ── */
function chrome(){
  put($('top'),`<button class="glass round p" id="menu-b" data-a="drawer" aria-label="Channels">${ic('menu')}</button><button id="who" class="glass p" data-a="over" aria-label="About ${esc(chan().name)}"></button><h2 id="title"></h2><div id="pair" class="glass">${LIVE?'':`<button class="p" data-a="plugins" aria-label="Plugins">${ic('blocks',24)}</button>`}<button class="p" data-a="settings" aria-label="Settings"><span class="me-dot">S</span></button></div>`);
  put($('tabs'),`<nav id="seg" class="glass" aria-label="Main"><i id="lens"></i>${[['chat','chat','Chat'],['tasks','tasks','Tasks'],['make','make','Make']].map(([v,i,l])=>`<button data-a="tab:${v}" aria-label="${l}">${ic(i,25)}${ic(i+'-fill',25)}${v==='tasks'&&by('need').length?'<em></em>':''}</button>`).join('')}</nav>${LIVE?'':`<button class="glass round p" id="lap" data-a="machines" aria-label="Sessions">${ic('laptop',25)}</button>`}`);
  qa('#seg button').forEach(b=>b.dataset.a==='tab:'+tab?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current'));bottom();
  if(tab!=='chat')$('title').textContent=tab==='tasks'?'Tasks':'Make';$('title').style.opacity=tab==='chat'?0:1;$('who').classList.toggle('off',tab!=='chat');
  let n=0;const i=()=>`data-i="${++n}"`;
  put($('drawer'),Live?Live.drawer(i):`<div class="brand" data-i="0"><svg class="toad" id="mini" viewBox="-50 -50 100 100" aria-hidden="true"></svg>Toad</div><div id="dl" class="scroll">${chans.map(c=>`<button class="row p" ${i()} data-a="chan:${c.id}" ${c.id===ch?'aria-current="page"':''}>${ic(c.icon,23)}<span class="g"><span class="t one">${esc(c.name)}</span>${c.id==='all'?`<span class="s">${c.sub}</span>`:''}</span>${c.unread?'<span class="n" aria-label="Unread"></span>':''}</button>`).join('')}<div class="lab" ${i()}><button class="row p" data-a="projfold" aria-expanded="${!shut.proj}">${ic('folder-open',23).replace('<svg','<svg style="transform:none"')}<span class="t">Projects</span>${ic('caret-down',13)}</button><button class="p" data-a="newproj" aria-label="New project">${ic('plus',20)}</button></div>${shut.proj?'':projects.slice(0,2).map(p=>`<button class="row sub p" ${i()} data-a="proj:${esc(p[0])}"><span class="t one">${esc(p[0])}</span></button>`).join('')+`<button class="row sub p" ${i()} data-a="projects"><span class="t">All projects</span>${ic('caret-right',13)}</button>`}<button class="row p" ${i()} data-a="newchan">${ic('plus',23)}<span class="t">New channel</span></button></div><button class="row p" ${i()} data-a="search">${ic('magnifying-glass',23)}<span class="t">Search</span></button>`);dx.fn(dx.x);
  if(!mini||mini.svg!==$('mini'))mini=new Toad($('mini'));
  $('msg').placeholder=cs.to?'Message':ph();
  put($('att'),atts.map((a,i)=>`<button type="button" data-a="unatt:${i}" aria-label="Remove ${esc(a)}"><span>${esc(a)}</span>${ic('x',14)}</button>`).join(''));$('att').hidden=!atts.length;
  $('p-chat').classList.toggle('voice',!!voice);$('hero').classList.toggle('talk',!!voice);const c=voice?capn||{join:'Connecting…',mute:'Muted',think:'Thinking…'}[voice]:'';if(c)$('cap').textContent=c;$('cap').classList.toggle('on',!!c);
}
let mini=null;
function refresh(){chrome();drawLog();drawTasks();drawMake();stack.forEach(s=>s.draw());if(sheetFn)drawSheet()}

/* ───────── Moving between places ─────────
   Every move uses one critically damped spring (0.39 s response), so it can be caught and turned around at any point. */
/* Sizes are read once and on resize, never in the middle of a move */
let AW=0,AH=0,ST=0,TW=0;const measure=()=>{AW=$('app').clientWidth;AH=$('app').clientHeight;TW=$('tabs').clientWidth;ST=safe.offsetHeight};
const R=.388,mix=(a,b,p)=>a+(b-a)*p;
const order=['chat','tasks','make'];
const px=spring(0,R,1,x=>{order.forEach((n,i)=>{const p=$('p-'+n),d=i-x;p.style.transform=`translateX(${d*100}%)`;p.style.visibility=Math.abs(d)<.999?'visible':'hidden'});bottom()},.0006);
function go(t,v){const s=q('.scroll',$('p-'+t)),i=order.indexOf(t);
  if(t===tab&&px.to===i&&Math.abs(px.x-i)<.01){if(cs.to>.5){fold(0);return}byHand=0;s.scrollTo({top:t==='chat'?1e6:0,behavior:calm.matches?'auto':'smooth'});return}
  if(voice&&t!=='chat'&&!LIVE)talk(false);tab=t;px.go(i,v);if(t!=='chat')fold(0);order.forEach(n=>$('p-'+n).inert=n!==t);chrome()}

/* The bottom: scrolling back through the chat folds the tab bar into a circle and drops the composer beside it */
const cs=spring(0,R,1,()=>bottom(),.0006);
function fold(n){if(cs.to===n||(n&&(voice||tab!=='chat')))return;cs.go(n);const m=$('msg');if(m)m.placeholder=n?'Message':ph()}
const ph=()=>ch==='all'?'Message Toad':`Message ${chan().name}`;
function bottom(){const s=$('seg');if(!s)return;const c=cs.x,x=px.x,F=TW+(LIVE?6:-65),w=mix(F,48,c),h=mix(60,48,c),third=(F-8)/3;
  s.style.cssText=`width:${w}px;height:${h}px;border-radius:${h/2}px;transform:translateY(${6*c}px)`;
  const l=$('lens');l.style.width=mix(third,44,c)+'px';l.style.transform=`translateX(${x*third*(1-c)}px)`;l.style.opacity=clamp(1-c*1.5);
  qa('button',s).forEach((b,i)=>{b.style.cssText=`width:${third}px;transform:translateX(${mix(4+i*third,i?4+i*third*.5:24-third/2,c)}px);opacity:${i?clamp(1-c*2.4):1};pointer-events:${i&&c>.5?'none':'auto'};--f:${clamp(1-Math.abs(i-x)*1.5)*(1-c)}`});
  const L=$('lap');if(L)L.style.cssText=`opacity:${clamp(1-c*2)};transform:translateY(${c*22}px) scale(${1-c*.3});${c>.5?'pointer-events:none':''}`;
  const D=$('dock-chat');D.style.transform=c?`translateY(${70*c}px)`:'';D.style.left=16+58*c+'px'}
let byHand=0,lastY=0,way=0;
$('log').addEventListener('touchstart',()=>byHand=1,{passive:true});$('log').addEventListener('wheel',()=>byHand=1,{passive:true});
$('log').addEventListener('scroll',()=>{const l=$('log'),y=l.scrollTop,d=y-lastY,end=l.scrollHeight-l.clientHeight-y;lastY=y;$('down').classList.toggle('on',end>160);if(!byHand)return;
  if(end<30){way=0;fold(0);return}way=Math.sign(d)===Math.sign(way)?way+d:d;if(way<-14)fold(1);else if(way>30)fold(0)},{passive:true});

/* Channels: the app slides aside, dims and shrinks a little; rows arrive one after another */
const wide=()=>innerWidth>=960,DW=()=>wide()?0:Math.min(innerWidth*.83,358);
const dx=spring(0,R,1,x=>{const w=DW(),p=w?clamp(x/w,0,1.1):0,a=$('app').style;a.transform=x?`translateX(${x}px) scale(${1-.043*p})`:'';const rr=p>.004?'48px':'';if(a.borderRadius!==rr)a.borderRadius=rr;$('shade').style.opacity=p*.55;
  $('drawer').style.transform=wide()?'':`translateX(${(p-1)*42}px)`;$('drawer').style.visibility=wide()||p>.002?'visible':'hidden';
  qa('#drawer [data-i]').forEach(e=>{const i=+e.dataset.i,o=wide()?1:i?clamp((p-.5-i*.045)*5):clamp(p*2.4);e.style.opacity=o;e.style.transform=o<1&&i?`translateY(${(1-o)*6}px)`:''})});
let dopen=false;function drawer(o,v){dopen=o&&!wide();dx.go(dopen?DW():0,v);$('shade').style.pointerEvents=dopen?'auto':'none';$('drawer').inert=!dopen&&!wide();$('base').inert=dopen||!!stack.length}

/* Screens grow out of whatever you tapped, and shrink back into it */
const stack=[];let ov=null;
const rect=e=>{const r=e.getBoundingClientRect(),a=$('app').getBoundingClientRect(),k=AW/a.width||1;return{x:(r.left-a.left)*k,y:(r.top-a.top)*k,w:r.width*k,h:r.height*k}};
function zoom(s,p){const cz=s.cz,W=AW,H=AH,r=s.src?.r||{x:W/2-40,y:H-140,w:80,h:52},c=clamp(p,0,1.02),x=mix(r.x,0,c),y=mix(r.y,0,c),w=mix(r.w,W,c),h=mix(r.h,H,c);
  const k=c>.9?1-Math.pow((c-.9)/.1,2):1,rad=Math.max(0,mix(Math.min(r.w,r.h)/2,54,clamp(c*3))*k);
  if(p>.9995){cz.style.cssText='';$('dim').style.opacity=s.n?0:.5}
  else if(s.fit)cz.style.cssText=`clip-path:inset(${y}px ${W-x-w}px ${H-y-h}px ${x}px round ${rad}px)`;
  else{const z=w/W;cz.style.cssText=`transform:translate(${x}px,${y}px) scale(${z});clip-path:inset(0 0 ${Math.max(0,H-h/z)}px 0 round ${rad/z}px)`}
  if(!s.n)$('dim').style.opacity=.5*c;
  const o=s.open?clamp(s.fit?p*1.6:p*5):clamp(p*1.9-.1);qa(':scope>.h,:scope>.scroll',cz).forEach(e=>e.style.opacity=o);cz.style.opacity=clamp(p*7);
  const f=q(':scope>.f',s.el);if(f){f.style.opacity=clamp(p*4);const d=q('.dock',f);if(d&&s.fit!=null)d.style.transform=`translateY(${(1-c)*-72}px)`}}
function slide(s,p){const u=s.under;s.el.style.transform=`translateX(${(1-p)*100}%)`;if(u){u.style.transform=p>.001?`translateX(${-28*p}%)`:'';u.style.filter=p>.001&&p<.999?`brightness(${1-.4*p})`:''}}
function push(name,draw,from,o={}){if(stack.some(s=>s.name===name))return;const el=document.createElement('section');el.className='screen';el.setAttribute('aria-label',name);el.innerHTML='<div class="cz"><div class="h"></div><div class="scroll"><div class="col"></div></div></div><div class="f"></div>';$('screens').append(el);
  const at=from?.closest?.('[data-a]'),s={name,el,cz:el.firstElementChild,n:stack.length,open:1,fit:o.fit?1:null,back:document.activeElement,src:from?{a:at?.dataset.a,t:from!==at,r:rect(from)}:null,under:o.slide?stack.at(-1)?.el:null,draw:()=>draw(el)};
  s.p=spring(0,R,1,p=>o.slide?slide(s,p):zoom(s,p),.0006);s.slide=o.slide;if(o.fit)ov=s;stack.push(s);s.draw();s.p.set(0);s.p.go(1);
  fold(0);$('base').inert=true;if(stack[1])stack.at(-2).el.inert=true;if(!o.keep)q('button',el)?.focus({preventScroll:true})}
function shut1(s,v){s.open=0;s.el.inert=true;s.el.style.pointerEvents='none';if(s.fit)s.fit=0;
  if(s.src?.a){const e=qa(`[data-a="${CSS.escape(s.src.a)}"]`,$('app')).filter(e=>!s.el.contains(e)&&e.offsetParent&&!e.closest('[inert].screen')).pop();if(e){const r=rect(s.src.t&&q('.thumb,.me-dot',e)||e);if(r.w&&r.x>-20&&r.x<AW)s.src.r=r}}
  s.p.go(0,v,()=>{s.el.remove();if(ov===s)ov=null;if(!stack.length)$('dim').style.opacity=0})}
function back(v){const s=stack.pop();if(!s)return;const n=stack.at(-1);if(n)n.el.inert=false;else $('base').inert=false;shut1(s,typeof v==='number'?v:undefined);if(s.back?.isConnected)s.back.focus({preventScroll:true})}
function home(){while(stack.length>1){const s=stack.shift();live.delete(s.p);if(s.under)s.under.style.transform='';s.el.remove();if(ov===s)ov=null}if(stack[0]){const s=stack[0];s.n=0;if(s.slide){s.slide=0;s.el.style.transform='';s.p.fn=p=>zoom(s,p)}back()}}
const head=(t,r='',x='caret-left',c='')=>`<div class="veil"></div><header class="bar"><button class="glass round p" data-a="back" aria-label="${x==='x'?'Close':'Back'}">${ic(x)}</button><h2 class="${c}">${esc(t)}</h2>${r||'<span></span>'}</header>`;
const page=(el,h,b,f='')=>{put(q('.h',el),h);put(q('.col',el),b);if(!q('.f :focus',el))put(q('.f',el),f)};

/* Sheets rise while everything behind steps back */
let H=1,sback=null;const sy=spring(0,R,1,y=>{const k=clamp(1-y/H);$('sheet').style.transform=`translateY(${y}px)`;$('scrim').style.opacity=k;$('scrim').style.visibility=k>.002?'visible':'hidden';const r=$('root').style;if(!wide()){const d=k*clamp(H/innerHeight*1.4,.4,1);r.transform=k>.002?`translateY(${d*14}px) scale(${1-.075*d})`:'';const rr=k>.002?'48px':'';if(r.borderRadius!==rr)r.borderRadius=rr}});
function drawSheet(){const[t,p,b,o={}]=sheetFn();put($('grip'),`<button class="glass round p" data-a="hide" aria-label="Close">${ic('x')}</button><h2 id="st">${esc(t)}</h2>${o.r||'<span></span>'}${p?`<p>${esc(p)}</p>`:''}`);put($('sbody'),b);$('sheet').classList.toggle('tall',!!o.tall)}
function sheet(fn){const was=sheetFn;if(!was)sback=document.activeElement;sheetFn=fn;last.delete($('sbody'));drawSheet();const s=$('sheet');s.style.visibility='visible';s.inert=false;const moving=live.has(sy);H=s.offsetHeight;if(!was&&!moving)sy.set(H);sy.go(0);$('root').inert=true;$('scrim').style.pointerEvents='auto';$('sbody').scrollTop=0;s.focus({preventScroll:true})}
function hide(v){if(!sheetFn)return;sheetFn=null;$('root').inert=false;$('sheet').inert=true;$('scrim').style.pointerEvents='none';sy.go(H+20,v??0,()=>{if(!sheetFn)$('sheet').style.visibility='hidden'});if(sback?.isConnected)sback.focus({preventScroll:true})}
{let g=null,k;const b=$('grip');b.onpointerdown=e=>{if(e.target.closest('button'))return;b.setPointerCapture(e.pointerId);live.delete(sy);g=e.clientY-sy.x;k=track();k.add(e.clientY,e.timeStamp)};
 b.onpointermove=e=>{if(g==null)return;let y=e.clientY-g;if(y<0)y=y*165/(300-.55*y);sy.set(y);k.add(e.clientY,e.timeStamp)};
 b.onpointerup=b.onpointercancel=()=>{if(g==null)return;g=null;const v=k.v();sy.x+v*.14>H*.4?hide(v):sy.go(0,v)}}
$('scrim').onclick=()=>hide();

/* Menu, toast */
let mfns=[],mfrom=null;
function menu(el,items){const m=$('menu'),r=el.getBoundingClientRect();mfrom=el;mfns=items.map(i=>i[2]);m.innerHTML=items.map((i,n)=>`<button role="menuitem" data-m="${n}">${i[0]?ic(i[0],20):''}<span>${esc(i[1])}</span>${i[3]?ic('check',18):''}</button>`).join('');const w=m.offsetWidth,h=m.offsetHeight,x=clamp(r.left+w>innerWidth-12?r.right-w:r.left,12,innerWidth-w-12),up=r.bottom+h+12>innerHeight,y=up?Math.max(12,r.top-h-8):r.bottom+8;m.style.left=x+'px';m.style.top=y+'px';m.style.transformOrigin=`${r.left+r.width/2-x}px ${up?h+8+r.height/2:-8-r.height/2}px`;m.classList.add('on');$('sheet').inert=true;q('button',m).focus({preventScroll:true})}
function unmenu(){if(!$('menu').classList.contains('on'))return;$('menu').classList.remove('on');$('sheet').inert=!sheetFn;mfrom?.isConnected&&mfrom.focus({preventScroll:true})}
let tt;function toast(m,a,fn,ms=4200){const e=$('toast'),b=e.lastElementChild;e.firstElementChild.textContent=m;b.hidden=!a;b.textContent=a||'';b.onclick=ev=>{ev.stopPropagation();e.classList.remove('on');fn()};e.classList.add('on');clearTimeout(tt);tt=setTimeout(()=>e.classList.remove('on'),ms)}

/* Swipes follow the finger: right for channels or to go back, along the tab bar to change tab. A click fired by the swipe itself is ignored. */
let swiped=-1e3;addEventListener('click',e=>{if(performance.now()-swiped<60){e.stopPropagation();e.preventDefault()}},true);
{let g=null;const A=$('app');
 A.addEventListener('pointerdown',e=>{if(e.pointerType==='mouse'||e.target.closest('.hs,textarea,input,[contenteditable],#seg'))return;g={x:e.clientX,y:e.clientY,on:0,base:dx.x,k:track(),s:stack.at(-1)}});
 A.addEventListener('pointermove',e=>{if(!g)return;const X=e.clientX-g.x,Y=e.clientY-g.y;if(!g.on){if(Math.abs(Y)>10&&Math.abs(Y)>Math.abs(X)){g=null;return}if(Math.abs(X)<10||(!dopen&&X<0)||(wide()&&!g.s))return;g.on=1;g.x=e.clientX;try{A.setPointerCapture(e.pointerId)}catch{}if(g.s?.fit)g.s.fit=0}
  const d=e.clientX-g.x;g.k.add(e.clientX,e.timeStamp);if(g.s)g.s.p.set(clamp(1-Math.max(0,d)/(A.clientWidth*(g.s.slide?1:1.5))));else{let x=g.base+d;const w=DW();if(x>w)x=w+(x-w)*.2;dx.set(Math.max(0,x))}});
 const up=()=>{if(!g)return;const o=g;g=null;if(!o.on)return;swiped=performance.now();const v=o.k.v();if(o.s){const W=A.clientWidth*(o.s.slide?1:1.5);if(stack.at(-1)!==o.s)return;1-o.s.p.x+v*.15/W>(o.s.slide?.4:.22)?back(-v/W):(o.s.fit===0&&(o.s.fit=1),o.s.p.go(1,-v/W))}else drawer(dx.x+v*.15>DW()*.5,v)};
 A.addEventListener('pointerup',up);A.addEventListener('pointercancel',up)}
{let g=null;const T=$('tabs');T.addEventListener('pointerdown',e=>{if(cs.x>.3||!e.target.closest('#seg'))return;g={x:e.clientX,b:px.x,k:track(),on:0}});
 T.addEventListener('pointermove',e=>{if(!g)return;const w=($('seg').clientWidth-8)/3,d=e.clientX-g.x;if(!g.on){if(Math.abs(d)<8)return;g.on=1;try{T.setPointerCapture(e.pointerId)}catch{}}g.k.add(e.clientX,e.timeStamp);px.set(clamp(g.b+d/w,0,2))});
 const up=()=>{if(!g)return;const o=g;g=null;if(!o.on)return;swiped=performance.now();const w=($('seg').clientWidth-8)/3,v=o.k.v()/w;go(order[Math.round(clamp(px.x+v*.12,0,2))],v)};T.addEventListener('pointerup',up);T.addEventListener('pointercancel',up)}
/* Pull down on Tasks and Toad peeks out */
const pr=spring(0,R,1,y=>{const l=$('tl');if(l)l.style.transform=y>.3?`translateY(${y}px)`:'';$('ptr').style.opacity=clamp((y-26)/36);$('ptr').style.transform=`scale(${clamp(.5+y/140,.5,1)})`});
{const s=q('.scroll',$('p-tasks'));let g=null;s.addEventListener('touchstart',e=>{g=s.scrollTop<=0?{y:e.touches[0].clientY,x:e.touches[0].clientX,on:0}:null},{passive:true});
 s.addEventListener('touchmove',e=>{if(!g)return;const d=e.touches[0].clientY-g.y;if(!g.on){if(d<-4||Math.abs(e.touches[0].clientX-g.x)>Math.abs(d)+4){g=null;return}if(d<8)return;g.on=pulling=1;g.y=e.touches[0].clientY}e.cancelable&&e.preventDefault();const y=Math.max(0,e.touches[0].clientY-g.y);pr.set(y*300*.55/(300+.55*y)*1.3)},{passive:false});
 const up=()=>{if(!g?.on)return;g=null;pulling=0;drawTasks();if(pr.x>72){pr.go(70);ptoad.croak();Live?.poll();setTimeout(()=>{pr.go(0);refresh()},950)}else pr.go(0)};s.addEventListener('touchend',up);s.addEventListener('touchcancel',up)}

/* ───────── Toad at work (scripted) ───────── */
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const finish=(t,s='done',out)=>{t.st=s;t.when=clock();t.fin=Date.now();t.out=out};
const hop=()=>{duo.joy();mini?.joy()};
function begin(t,c=t.ch){t.st='run';t.kind=t.kind==='todo'?'job':t.kind;t.steps=t.steps||[];t.plan=t.plan?.length?t.plan:['Reading what I know','Doing the work','Checking it over'];t.answer=t.answer||'That’s done. I’ve kept a note of what I changed.';t.steps.push([t.plan.shift(),'run']);if(!logs[c].some(m=>m.id===t.id&&m.k!=='foot'))say({k:'job',id:t.id},c)}
setInterval(()=>{if(LIVE||S.paused)return;const r=by('run');if(!r.length)return;for(const t of r){t.steps.at(-1)[1]='ok';if(t.plan.length)t.steps.push([t.plan.shift(),'run']);else{finish(t);
   say({k:'it',t:t.answer,re:t.id},t.ch);if(t.make){const a=art(T[t.make](t.mname||t.title),{when:'Made just now',ch:t.ch});arts.push(a);t.art=a.id;const f=logs[t.ch].pop();logs[t.ch].push({k:'art',id2:a.id,n:nid()},f)}
   hop();if(!voice&&(tab!=='chat'||t.ch!==ch||stack.length))toast(`Done: ${t.title}`,'View',()=>{if(t.art)openArt(t.art);else sheet(()=>taskSheet(t.id))})}}refresh()},2700);

function answer(text,c=ch,v){
  const s=text.toLowerCase(),out=(t,...more)=>{say({k:'it',t,v},c);const f=logs[c].pop();more.forEach(m=>{m.n=nid();logs[c].push(m)});logs[c].push(f);return t};
  const need=by('need').find(t=>t.kind==='ask'&&t.ch===c);
  if(need){const o=need.opts.find(o=>s.includes(o.toLowerCase())||s.length<14&&new RegExp(`\\b${o.at(-1).toLowerCase()}\\b`).test(s));if(o){pick(need,o,c);return'Thanks. I’ll finish the timetable now.'}}
  if(/remember|keep in mind/.test(s)){const m={id:nid(),t:text.replace(/^(please\s+)?(remember|keep in mind)( that)?\s*/i,'').replace(/^./,x=>x.toUpperCase())};memory.push(m);return out('Got it.',{k:'mem',id2:m.id,t:m.t})}
  if(/\b(every|daily|weekly|each)\b/.test(s)){const w=text.match(/\b(every|each)\b.*$/i)?.[0]||'Every day at 09:00',r={id:nid(),n:text.replace(w,'').replace(/[,.\s]+$/,'')||'New routine',w:w[0].toUpperCase()+w.slice(1),on:1};r.n=r.n[0].toUpperCase()+r.n.slice(1);routines.push(r);return out('I’ll do that on repeat. You can switch it off any time.',{k:'rout',id2:r.id})}
  if(/\b(on my list|my tasks|to do|to-do)\b|what.*tasks/.test(s)){const n=by('todo').filter(t=>t.star),w=by('need');return out(`${w.length?`${w.length===1?'One thing is':'Two things are'} waiting for you. `:''}Next on your list is ${n[0]?`“${n[0].title}”, due at ${n[0].due}`:'registering for next semester, on Friday'}.`)}
  if(/\b(move|push|reschedule)\b/.test(s)){const t=task(4);t.due='20:00';return out('Moved. Printing the lab report is now at 20:00.')}
  if(/\b(make|build|create|design|draft|write)\b/.test(s)&&!/email/.test(s)){const n=text.replace(/^.*?\b(make|build|create|design|draft|write)\b\s*(me\s*)?(an?\s*|the\s*|my\s*)?/i,'').replace(/[.?!]+$/,'')||'New page',N=n[0].toUpperCase()+n.slice(1),k=/slide|deck|present/.test(s)?'demo':/sheet|table|budget/.test(s)?'sheet':/doc|essay|report|notes|plan/.test(s)?'doc':'page';makeIt(N,k,c);return out('On it. It’ll be in Make when it’s ready.',{k:'job',id:uid0})}
  if(/email|reply to/.test(s)){const t={id:nid(),st:'need',kind:'mail',title:'Send an email',note:'Email is ready to review',ch:c,to:'hamza@example.com',subj:'Quick question',text:'Hi Hamza,\n\nAre you free to go over the project before Thursday?\n\nSam',why:'Hamza is in your project group and usually replies within an hour.',steps:[['Wrote the email','ok']]};tasks.push(t);return out('Here’s a draft. It won’t go out until you send it.',{k:'mail',id:t.id})}
  if(/urgent|summar|find|look|check|search|prepare|plan|due|book|sort/.test(s)||text.length>70){const t=add(text,c);return out('I’ll get on that. You can close the app, and I’ll message you when it’s done.',{k:'job',id:t.id})}
  if(/^(hi|hey|hello|salam|thanks|thank you)\b/.test(s))return out('Hey. What’s on your mind?');
  return out('I only know a few things in this prototype. Try “What’s on my list?”, “Remember I’m vegetarian”, or “Make a study plan”.')}
let uid0=0;
const add=(title,c=ch)=>{const t={id:nid(),st:'todo',kind:'job',title:title.replace(/[.?!]+$/,''),ch:c,steps:[],plan:['Checking your open tasks','Looking through your calendar','Searching university email','Putting it together'],answer:'Here’s what I found. The lab report is due tomorrow at 18:00 and OS assignment 3 on Thursday. Nothing else is close.'};tasks.push(t);t.st='run';t.steps.push([t.plan.shift(),'run']);return t};
function makeIt(name,k,c='all'){const t={id:nid(),st:'run',kind:'job',title:`Make ${name[0].toLowerCase()+name.slice(1)}`,mname:name,make:k,ch:c,steps:[['Reading your notes','run']],plan:['Laying it out','Checking the details'],answer:`${name} is ready.`};tasks.push(t);uid0=t.id;return t}
async function send(text,v){const c=ch,f=atts.join(', ');atts=[];if(!logs[c].some(m=>m.k==='time'&&m.t.startsWith('Now')))say({k:'time',t:`Now ${clock()}`},c);say({k:'me',t:text,v,f},c);busy=c;say({k:'think',t:/due|week|calendar|list/i.test(text)?'Looking through your calendar':'Thinking'},c);refresh();await pause(v?900:1300);busy='';const a=answer(text,c,v);refresh();return a}
function pick(t,o,c=ch){t.steps.push([`You answered ${o}`,'ok']);t.note='';say({k:'chose',t:o},t.ch);t.st='run';t.steps.push([t.plan.shift(),'run'])}

/* Voice: Toad comes down to talk */
/* The voice screen's way in and out, shared by the demo and real calls */
function stage(on){const D=$('dock-chat');if(on){fold(0);voice='join';loud=0;dot=1;capn='';hy.set(D.offsetTop+(cs.x>.5?96:26));hs.set(.3);refresh()}else{voice='';capn='';loud=0;dot=1;refresh();setTimeout(()=>{if(!voice)dot=0;placed=''},640)}}
let lv=0,capn='';const lines=['What’s on my list today?','Move the lab report to later tonight','Make a study plan for finals'];let vi=0,vrun=0;
async function talk(on){const id=++vrun;if(!on){if(voice)stage(0);return}
  const ok=()=>id===vrun;stage(1);await pause(1150);if(!ok())return;dot=0;voice='listen';refresh();
  while(ok()){await pause(1500);while(ok()&&voice==='mute')await pause(200);if(!ok())return;if(vi>=lines.length){loud=0;return}
    loud=1;await pause(1900);loud=0;await pause(500);while(ok()&&voice==='mute')await pause(200);if(!ok())return;
    voice='think';const a=await send(lines[vi++],1);if(!ok())return;voice='speak';loud=1;refresh();await pause(Math.min(6500,900+a.length*48));if(!ok())return;loud=0;voice='listen';refresh()}}
let loud=0,dot=0;

/* ───────── Screens and sheets ───────── */
function over(from){push('Overview',el=>{const c=chan(),n=tasks.filter(t=>['need','todo','run'].includes(t.st)&&(t.star||t.st==='need')&&(ch==='all'||t.ch===ch)),a=arts.filter(x=>ch==='all'||x.ch===ch).sort((a,b)=>b.n-a.n),on=plugins.filter(p=>p.on);
  page(el,`<div class="veil"></div><header class="bar"><button class="glass round p" data-a="back" aria-label="Back">${ic('caret-left')}</button><button class="glass round p" data-a="search" aria-label="Search">${ic('magnifying-glass')}</button></header>`,
  `<h1 class="big">${esc(c.name)}</h1><div class="pop" style="--n:1"><section class="sec q" style="margin-bottom:6px"><div class="h">Important · ${n.length}${ic('caret-down',13)}</div>${n.map(row).join('')||'<p class="empty" style="padding:0">Nothing urgent here.</p>'}</section><button class="link p" data-a="alltasks">All tasks${ic('caret-right',13)}</button></div>${a.length?`<div class="pop" style="--n:3;margin-top:14px">${sec('Artifacts',`<div class="hs" style="margin:0 -16px;padding:2px 16px">${a.map(a=>`<button class="p wide" style="flex:none;width:166px" data-a="art:${a.id}">${thumb(a)}<span class="t one">${esc(a.name)}</span><span class="s">${a.type} · ${a.when.replace('Opened ','')}</span></button>`).join('')}</div>`,`<button data-a="allmade" class="see">See all ${a.length}</button>`)}</div>`:''}<div class="pop" style="--n:5;display:grid;gap:8px">${[['plugins','blocks','Plugins',`<span style="display:flex;gap:4px">${on.slice(0,4).map(p=>tile(p,'xs')).join('')}</span>`],['routines','repeat','Routines',routines.filter(r=>r.on).length],['memory','brain','Memory',memory.length]].map(x=>`<button class="group row p" style="min-height:46px;padding:0 14px 0 16px;border-radius:23px;background:var(--card)" data-a="${x[0]}">${ic(x[1],20)}<span class="g">${x[2]}</span><span class="val">${x[3]}${ic('caret-right',14)}</span></button>`).join('')}</div>${ch==='all'?'':`<div class="acts">${btn('delchan','Delete channel','','trash')}</div>`}`,
  `<div class="veil btm"></div><form class="dock" data-f="askover"><div class="glass box"><svg class="toad" viewBox="-50 -50 100 100" aria-hidden="true">${still()}</svg><textarea rows="1" placeholder="Ask about ${esc(c.name)}" aria-label="Ask about ${esc(c.name)}"></textarea><button type="button" class="go p" data-a="askmic" aria-label="Say it">${ic('microphone',20)}</button></div></form>`)},from||$('who'),{fit:1})}
const still=()=>'<ellipse class="bd" cx="0" cy="5" rx="32" ry="25"/><circle class="bm" cx="-17" cy="-15" r="11"/><circle class="bm" cx="17" cy="-15" r="11"/><circle class="ey" cx="-17" cy="-15" r="7"/><circle class="ey" cx="17" cy="-15" r="7"/><rect class="pu" x="-21" y="-18" width="8" height="6" rx="3"/><rect class="pu" x="13" y="-18" width="8" height="6" rx="3"/><path class="mo" stroke-width="5" d="M-21 8Q0 18 21 8"/>';
const tile=(p,c='')=>`<span class="tile ${c}" style="background:${p.c}">${ic(p.i,20)}</span>`;
let pf='All',pq='',pready=0,mqoff=0,mqs=1;
const pluginScreen=el=>{const cats=['All','Connected','Email','Files','Study','Build'],on=plugins.filter(p=>p.on),L=plugins.filter(p=>(pf==='All'||(pf==='Connected'?p.on:p.k===pf))&&(!pq||(p.n+p.d).toLowerCase().includes(pq.toLowerCase())));
  const chips=r=>{const l=plugins.map((p,i)=>[p,(i*7*mqs+r*5)%plugins.length]).sort((a,b)=>a[1]-b[1]).map(x=>x[0]).slice(r*2,r*2+8);const h=l.map(p=>pready?`<button class="chip p" data-a="plugin:${p.id}" tabindex="-1">${tile(p,'xs')}${p.n}</button>`:`<span class="chip" style="width:${110+(p.n.length*7)%60}px"><span class="tile xs" style="background:var(--raise)"></span></span>`).join('');return`<div style="--d:${[74,92,82][r]}s">${h}${h}</div>`};
  page(el,head('Plugins',`<button class="glass pill p" data-a="yours" aria-label="${on.length} connected">${on.slice(0,3).map(p=>tile(p,'xs')).join('')}<span class="num">${on.length}</span><span class="lbl">connected</span></button>`,'x','on'),
  `<div class="pt"><h1>Plugins</h1><div class="ctl"><button class="p" data-a="mqstop" aria-label="${mqoff?'Play':'Pause'}">${ic(mqoff?'play':'pause',18)}</button><button class="p" data-a="mqmix" aria-label="Shuffle">${ic('shuffle',18)}</button></div></div><div class="mq ${mqoff?'off':''}" aria-hidden="true">${[0,1,2].map(chips).join('')}</div><div class="tabsx hs">${(pready?cats:['All']).map(c=>`<button class="p" data-a="pcat:${c}" aria-pressed="${c===pf}">${c}</button>`).join('')}</div>
  <section class="sec"><header><h2 style="font-size:.9375rem">${pq?'Results':pf==='All'?'Start here':pf}</h2></header>${!pready?Array.from({length:6},(_,i)=>`<div class="row pl"><span class="tile" style="background:light-dark(#fff,#f5f4ee)"></span><span class="g"><span class="sk" style="display:block;width:${38-i%3*8}%"></span><span class="sk" style="display:block;width:${58-i%2*14}%;height:9px;margin-top:9px;opacity:.6"></span></span></div>`).join(''):L.map((p,i)=>`<div class="row pl pop" style="--n:${Math.min(i,8)*.5-.8}">${tile(p)}<button class="g p" data-a="plugin:${p.id}"><span class="t">${p.n}</span><span class="s">${p.d}</span></button>${p.on?`<span class="s">Connected</span>`:btn('connect:'+p.id,'Connect','ol')}</div>`).join('')||'<p class="empty">No plugins match.</p>'}</section>
  ${pready&&pf==='All'&&!pq?`<p class="s" style="margin:-8px 0 22px">Connecting a service lets Toad use it for you. Anything it sends still asks you first.</p>${sec('Skills',skills.map((s,i)=>`<div class="row pl"><span class="tile">${ic(s[0],20)}</span><span class="g"><span class="t">${s[1]}</span><span class="s">${s[2]}</span></span>${btn('skill:'+i,'Use','ol')}</div>`).join(''))}`:''}`,
  `<div class="veil btm"></div><div class="dock"><label class="glass box" style="align-items:center;color:var(--dim)">${ic('magnifying-glass',20).replace('<svg','<svg style="margin-left:8px"')}<input id="pq" style="flex:1;height:44px;margin-left:10px;color:var(--ink)" placeholder="Search plugins" aria-label="Search plugins"></label></div>`)};
const yourScreen=el=>page(el,head('Your plugins'),`${sec('Connected',`<div class="group">${plugins.filter(p=>p.on).map(p=>`<button class="row p" data-a="plugin:${p.id}">${tile(p,'xs')}<span class="g">${p.n}</span>${ic('caret-right',14)}</button>`).join('')}</div>`)}<p class="s" style="margin:-10px 20px 24px">Connecting a service lets Toad use it for you.</p>${sec('On this device',`<div class="group">${[['calendar-blank','Calendar','#c8483c'],['list-checks','Reminders','#5b7fb8']].map(x=>`<div class="row"><span class="tile xs" style="background:${x[2]}">${ic(x[0],14)}</span><span class="g">${x[1]}</span><span class="val">Read and write</span></div>`).join('')}</div>`)}`);
let sready=0;
const sessScreen=el=>{const g=b=>`<div class="group" style="margin-bottom:8px">${b}</div>`,r=(a,i,t,s,x='')=>`<button class="row p" style="min-height:58px" data-a="${a}">${ic(i,20)}<span class="g"><span class="t" style="font-weight:400">${t}</span>${s?`<span class="s">${s}</span>`:''}</span>${x}${s?ic('caret-right',14):''}</button>`;
  page(el,head('Sessions',`<button class="glass round p" data-a="sreload" aria-label="Refresh">${ic('arrow-clockwise',20)}</button>`,'x'),`${g(r('newsess','plus','New session',''))}${!sready?`<svg class="wait" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">${Array.from({length:8},(_,i)=>`<path opacity="${.15+i*.11}" d="M12 3v4" transform="rotate(${i*45} 12 12)"/>`).join('')}</svg>`:`<div class="pop" style="--n:0;margin-top:22px">${sec('Computers',g(machines.map((m,i)=>r('machine:'+i,m.i,m.n,m.s)).join('')))}${sec('Toad’s browser',g(r('browser','cursor-click','University portal',browser===2?'Signed in, carrying on':'Waiting for you to sign in')))}${sec('Recent',g(sessions.map((s,i)=>r('session:'+i,'code',esc(s.t),s.s,s.u?'<span style="width:8px;height:8px;border-radius:50%;background:var(--coral)"></span>':'')).join('')))}</div>`}`)};
let setScreen=el=>{const l=(a,i,t,v)=>`<button class="row p" data-a="${a}">${ic(i)}<span class="g t">${t}</span><span class="val">${v}${ic('caret-right',14)}</span></button>`,s=(k,i,t,d)=>`<div class="row">${ic(i)}<span class="g"><span class="t">${t}</span>${d?`<span class="s">${d}</span>`:''}</span>${sw('set:'+k,S[k],t)}</div>`;
 page(el,head('Settings','','x'),`
 ${sec('Without being asked',`<div class="group">${s('brief','sparkle','Morning brief','Your day and what matters in it')}${S.brief?l('briefat','clock','Brief time',S.briefAt):''}${s('check','bell','Check-ins','Only if something needs you')}${S.check?l('every','clock','How often',S.every):''}${l('routines','repeat','Routines',routines.filter(r=>r.on).length)}${s('paused','pause','Pause everything','Stops briefs, check-ins and routines')}</div>`)}
 ${sec('What Toad knows',`<div class="group">${l('memory','brain','Memory',memory.length)}${l('rules','scales','Rules',rules.length)}${s('chats','chats','Search past chats','Lets Toad look back at old conversations')}</div>`)}
 ${sec('How it works',`<div class="group">${l('model','cpu','Model and effort',`${S.model}, ${S.effort.toLowerCase()}`)}${l('voice','waveform','Voice',S.voice)}${l('usage','gauge','Usage','')}</div>`)}
 ${sec('Notify me when',`<div class="group">${s('nNeed','bell','Something needs me')}${s('nDone','check','A task is done')}${s('nBrief','sparkle','The brief is ready')}${s('quiet','moon','Quiet at night','23:00 to 07:00')}</div>`)}
 ${sec('Look',`<div class="segs">${['System','Light','Dark'].map(x=>`<button class="p" data-a="theme:${x.toLowerCase()}" aria-pressed="${S.theme===x.toLowerCase()}">${x}</button>`).join('')}</div>`)}
 ${sec('Your data',`<div class="group">${l('wipe','trash','Delete everything Toad knows','')}</div>`)}<p class="foot">Prototype with sample data. Nothing here reaches your real agent.</p>`)};
let sq0='';function searchScreen(el){const s=sq0.trim().toLowerCase(),hit=x=>s&&x.toLowerCase().includes(s),t=tasks.filter(t=>hit(t.title)),a=arts.filter(a=>hit(a.name)),m=Object.entries(logs).flatMap(([c,l])=>l.filter(m=>(m.k==='me'||m.k==='it'||m.k==='note')&&hit(m.t)).map(m=>[c,m]));
  if(!q('#sq',el)){q('.h',el).innerHTML=`<div class="veil"></div><header class="bar" style="gap:8px"><button class="glass round p" data-a="back" aria-label="Back">${ic('caret-left')}</button><div class="glass field" style="flex:1;height:48px">${ic('magnifying-glass')}<input id="sq" placeholder="Search everything" aria-label="Search everything"></div></header>`;q('#sq',el).value=sq0;q('#sq',el).focus({preventScroll:true})}
  put(q('.col',el),!s?'<p class="empty">Search your chats, tasks and everything Toad has made.</p>':(m.length?sec('Chats',m.map(([c,m])=>`<button class="row p" data-a="jump:${c}">${ic(m.k==='me'?'chat-circle':'chats')}<span class="g"><span class="t one">${esc(m.t)}</span><span class="s">${esc(chan(c).name)}</span></span></button>`).join('')):'')+(t.length?sec('Tasks',t.map(row).join('')):'')+(a.length?sec('Made',a.map(a=>`<button class="row p" data-a="art:${a.id}">${thumb(a)}<span class="g t">${esc(a.name)}</span></button>`).join('')):'')||`<p class="empty">Nothing found for “${esc(sq0)}”.</p>`)}
function openArt(id,from){if(stack.some(s=>s.name==='File'))home();push('File',el=>{const a=artOf(id);if(!a)return;page(el,head(a.name,`<button class="glass round p" data-a="artmenu:${id}" aria-label="More">${ic('dots-three')}</button>`),`${paper(a)}${a.said?`<div class="mini" style="padding:8px 8px 8px 18px;margin-top:12px"><span class="g"><span class="t">${esc(a.said)}</span></span>${btn('artundo:'+id,'Undo','','arrow-counter-clockwise')}</div>`:''}`,
  `<div class="veil btm" style="height:140px"></div><form class="dock" data-f="edit:${id}"><div class="glass box"><textarea rows="1" placeholder="Ask for a change" aria-label="Ask for a change"></textarea><button type="button" data-a="editvoice:${id}" aria-label="Say a change">${ic('microphone')}</button><button class="go" aria-label="Change it">${ic('arrow-up',20)}</button></div></form>`)},from)}
function edit(id,text){const a=artOf(id),s=text.toLowerCase(),was={html:a.html,color:a.color,big:a.big,name:a.name};const C={red:'#b3372f',blue:'#2a67b7',green:'#2c7a4b',pink:'#c4416a',purple:'#6d4bb0',black:'#23242a',orange:'#b85a1a'},c=Object.keys(C).find(k=>s.includes(k));
  if(/^undo/.test(s)){unedit(id);return}
  if(c){a.color=C[c];a.said=`Made the title ${c}`}else if(/big|larger/.test(s)){a.big=Math.min(2,a.big+1);a.said='Made the title bigger'}else if(/small/.test(s)){a.big=Math.max(-1,a.big-1);a.said='Made the title smaller'}
  else if(/short|remove|cut|delete/.test(s)){const i=a.html.lastIndexOf('<h2');if(i>0){a.html=a.html.slice(0,i);a.said='Removed the last section'}else a.said='There’s nothing left to cut'}
  else{a.html+=`<h2>Added</h2><p>${esc(text)}</p>`;a.said='Added a section'}a.undo.push(was);hop();refresh();const sc=q('.scroll',stack.at(-1).el);if(a.html.length>was.html.length)sc.scrollTo({top:1e6,behavior:'smooth'})}
function unedit(id){const a=artOf(id),w=a.undo.pop();if(w)Object.assign(a,w);a.said=a.undo.length?'Went back one change':'';refresh()}

const stepList=t=>t.steps?.length?`<ol class="steps">${t.steps.map(s=>`<li class="${s[1]}">${s[1]==='run'?'<span class="spin"></span>':ic(s[1]==='ok'?'check':'stop',20)}${esc(s[0])}</li>`).join('')}</ol>`:'';
function taskSheet(id){const t=task(id);if(!t)return['Task deleted','',''];const more=sq('taskmenu:'+id,'More options','dots-three');
  let b=stepList(t);
  if(t.st==='need'&&t.kind==='mail')b+=`${letter(t).replace('class="letter"','class="letter" style="background:var(--card);margin:0"')}<p class="why">${ic('sparkle',18)}<span>${esc(t.why)}</span></p><div class="acts w">${btn('send:'+id,'Send','go')}${btn('nosend:'+id,'Don’t send')}${sq('mailmenu:'+id,'More options','dots-three')}</div>`;
  else if(t.st==='need')b+=`<div class="acts" style="margin-top:0">${t.opts.map(o=>btn(`pick:${id}:${o}`,o)).join('')}</div>`;
  else{if(t.st==='done'&&t.answer&&t.kind!=='mail')b+=`<p class="read">${esc(t.answer)}</p>`;if(t.kind==='mail'&&t.st!=='need')b+=`<p class="read">${esc(t.text)}</p>`;const a=t.art&&artOf(t.art);if(a)b+=`<button class="mini p" style="margin:8px 0" data-a="art:${a.id}">${thumb(a)}<span class="g"><span class="t">${esc(a.name)}</span><span class="s">${a.type}</span></span></button>`;
   b+=`<div class="acts w">${t.st==='run'?btn('stop:'+id,'Stop','','stop')+btn('about:'+id,'Add a note','','chat-circle'):t.st==='done'?btn('reopen:'+id,'Reopen','','arrow-counter-clockwise'):t.st==='stop'?btn('start:'+id,'Start again','go','play'):t.st==='sending'?'':t.kind==='todo'?btn('tick:'+id,'Resolve','go','check')+btn('start:'+id,'Let Toad do it'):btn('start:'+id,'Do it','go','play')+(t.st==='sug'?btn('dismiss:'+id,'Dismiss'):'')}${more}</div>`}
  return[t.kind==='ask'&&t.st==='need'?t.ask:t.kind==='mail'&&t.st==='need'?'Send this email?':t.title,`${t.st==='need'?'Needs you':t.st==='sending'?'Sending':t.st==='done'?line(t):word[t.st]}${t.due&&t.st!=='done'?`, due ${t.due}`:''}, in ${chan(t.ch).name}`,b]}
const form=(f,ph,b,v='')=>`<form data-f="${f}"><div class="field"><input placeholder="${ph}" aria-label="${ph}" value="${esc(v)}" autocomplete="off"></div><div class="acts w"><button class="btn go p">${b}</button></div></form>`;
const removable=(l,a,i)=>`<div class="group" style="margin-bottom:16px">${l.map(x=>`<div class="row">${ic(i)}<span class="g">${esc(x.t)}</span><button class="round p" style="margin-right:-12px" data-a="${a}:${x.id}" aria-label="Delete ${esc(x.t)}">${ic('x',18)}</button></div>`).join('')||'<p class="empty">Nothing saved.</p>'}</div>`;
const sheets={
 projects:()=>['All projects','',`<div class="field" style="margin-bottom:22px">${ic('magnifying-glass',20)}<input placeholder="Search projects" aria-label="Search projects" id="prq"></div><p class="h" style="padding:0 14px">Your projects</p><div class="group" id="prl">${projects.map(p=>`<button class="row p" data-a="proj:${esc(p[0])}">${ic('folder')}<span class="g"><span class="t">${esc(p[0])}</span><span class="s">${p[1]}</span></span>${ic('caret-right',14)}</button>`).join('')}</div>`,{tall:1,r:`<button class="glass round p" data-a="newproj" aria-label="New project">${ic('plus')}</button>`}],
 newchan:()=>['New channel','A separate place for one topic. Toad remembers the same things in every channel.',form('newchan','Channel name','Create channel')],
 newproj:()=>['New project','Keep chats and files for one piece of work together.',form('newproj','Project name','Create project')],
 create:()=>['Make something','',`<form data-f="newmake" style="margin-bottom:18px"><div class="field"><input id="mk" placeholder="Describe it" aria-label="Describe what to make" value="${esc(make.text||'')}" autocomplete="off"></div><div class="acts w"><button class="btn go p">Make ${{'Web page':'web page',Document:'document',Slides:'slides',Sheet:'sheet'}[make.kind]}</button></div></form><div class="group">${Object.entries(kinds).map(([k,i])=>`<button class="row p" data-a="newkind:${k}"><span class="tile">${ic(i)}</span><span class="g"><span class="t">${k}</span><span class="s">${{'Web page':'Dashboards, trackers, small tools','Document':'Notes, reports, letters','Slides':'Talks and demos','Sheet':'Tables and sums'}[k]}</span></span>${make.kind===k?ic('check',18):''}</button>`).join('')}</div>`],
 routines:()=>['Routines','Work Toad repeats on its own. Ask in chat to add one.',`<div class="group">${routines.map(r=>`<div class="row">${ic('repeat')}<span class="g"><span class="t">${esc(r.n)}</span><span class="s">${esc(r.w)}</span></span>${sw('rout:'+r.id,r.on&&!S.paused,r.n)}</div>`).join('')}</div>${S.paused?'<p class="foot">Everything is paused in Settings.</p>':''}<div class="acts">${btn('newrout','Add a routine','','plus')}</div>`],
 memory:()=>['Memory','What Toad has learned about you. Remove anything that’s wrong.',removable(memory,'forget','brain')+form('addmem','Something to remember','Save')],
 rules:()=>['Rules','What Toad may do on its own, and when it has to ask.',removable(rules,'unrule','scales')+form('addrule','Add a rule','Save')],
 model:()=>['Model and effort','More effort takes longer and uses more of your limit.',sec('Model',segs('setv:model',['Neon','Pro','Flash'],S.model))+sec('Effort',segs('setv:effort',['Low','Medium','High'],S.effort))],
 voice:()=>['Voice','How Toad sounds when you talk to it.',`<div class="group">${['Willow','Reed','Juniper','Ash'].map(v=>`<button class="row p" data-a="setv:voice:${v}">${ic('waveform')}<span class="g t">${v}</span>${S.voice===v?ic('check'):''}</button>`).join('')}</div>`],
 usage:()=>['Usage','Shared with everything else on your plan.',[['This session','Resets in 3 hours',34],['This week','Resets on Monday',58]].map(u=>`<div style="margin-bottom:20px"><div class="val" style="justify-content:space-between"><span class="t" style="color:var(--ink)">${u[0]}</span><span class="num">${u[2]}%</span></div><div class="meter"><i style="width:${u[2]}%"></i></div><p class="s" style="margin-top:6px">${u[1]}</p></div>`).join('')+'<p class="read sm">Briefs and check-ins only count towards the weekly limit. If you reach it, they pause until it resets.</p>'],
 briefat:()=>['Brief time','When your morning brief should be ready.',segs('setv:briefAt',['06:30','07:00','08:00','09:00'],S.briefAt)],
 every:()=>['How often to check in','Toad only messages you if something needs you.',segs('setv:every',['1 hour','3 hours','6 hours'],S.every)],
 wipe:()=>['Delete everything Toad knows?','This clears its memory, rules and routines. Your email and calendar aren’t touched. It can’t be undone.',`<div class="acts w">${btn('hide','Keep it')}${btn('wiped','Delete','go','trash')}</div>`],
 browser:()=>['University portal',browser===1?'You’re in control. Toad can’t see what you type.':browser===2?'Toad is carrying on from here.':'Toad needs you to sign in. It never sees your password.',`<div class="view"><div class="url">${ic('lock-simple',14)}portal.example.edu</div><div class="pg">${browser===2?'<b>Course registration</b><span>Opens Friday at 09:00</span><i></i><i></i>':'<b>Sign in</b><i></i><i></i><i style="background:#23242a;border:0;width:50%"></i>'}</div></div><div class="acts w">${browser===1?btn('handback','Hand back to Toad','go'):browser===2?btn('hide','Done','go'):btn('takeover','Take control','go','cursor-click')+btn('hide','Not now')}</div>`]};
const pluginSheet=p=>[p.n,p.d,`${sec('Reading',segs(`perm:${p.id}:r`,['Always','Ask','Never'],['Always','Ask','Never'][p.r]))}${sec('Making changes',segs(`perm:${p.id}:w`,['Always','Ask','Never'],['Always','Ask','Never'][p.w]))}<p class="read sm">${p.i==='envelope-simple'?'Sending an email always asks you first, whatever you choose here.':'Deleting something always asks you first.'}</p><div class="acts">${btn('connect:'+p.id,'Disconnect')}</div>`];

/* ───────── Actions ───────── */
const choose=(el,o,v,fn)=>menu(el,o.map(x=>['',x,()=>{fn(x);refresh()},x===v]));
const show=n=>sheet(sheets[n]);
const A={
 drawer:()=>drawer(!dopen),back:()=>back(),hide:()=>hide(),tab:v=>go(v),over:(x,y,el)=>over(el),down(){byHand=0;fold(0);$('log').scrollTo({top:1e6,behavior:calm.matches?'auto':'smooth'})},settings:(x,y,el)=>push('Settings',setScreen,q('.me-dot',el)||el),search:(x,y,el)=>{const f=dopen?null:el;drawer(false);sq0='';push('Search',searchScreen,f||$('menu-b'),{keep:1})},
 plugins(x,y,el){push('Plugins',pluginScreen,el);if(!pready)setTimeout(()=>{pready=1;refresh()},900)},yours:()=>push('Your plugins',yourScreen,null,{slide:1}),pcat(c){pf=c;refresh()},mqstop(){mqoff=!mqoff;refresh()},mqmix(){mqs+=2;refresh()},
 machines(x,y,el){sready=0;push('Sessions',sessScreen,el);setTimeout(()=>{sready=1;refresh()},950)},sreload(){sready=0;refresh();setTimeout(()=>{sready=1;refresh()},800)},newsess(){sheet(()=>['New session','Toad opens it on your phone server.',form('newsess','What should it work on?','Start')])},machine(i){const m=machines[i];sheet(()=>[m.n,m.s,`<p class="read">${m.on?'Always on. Toad runs here and works from this phone, even when your own phone is off.':'Toad can’t reach it right now. Open the laptop to connect it again.'}</p>`])},
 projfold(){shut.proj=!shut.proj;chrome()},askmic(x,y,el){home();go('chat');talk(true)},noidea(){idea.off=1;drawMake()},useidea(x,y,el){const e=q('.idea');make.kind=e.dataset.k||'Web page';make.text=e.dataset.t||'';show('create')},
 chan(id){home();ch=id;chan().unread=0;if(tab!=='chat')go('chat');drawer(false);if(voice&&!LIVE)talk(false);refresh()},jump(id){A.chan(id)},
 alltasks(){tf.f=ch==='all'?'All tasks':chan().name;home();go('tasks');refresh()},allmade(){home();go('make')},
 proj(n){hide();drawer(false);home();go('chat');say({k:'it',t:`I’ve opened ${n}. I can read its chats and post updates there. What do you need?`});refresh()},
 delchan(){const c=chan(),i=chans.indexOf(c),l=logs[c.id];home();chans.splice(i,1);tasks.forEach(t=>{if(t.ch===c.id){t.ch='all';t.was=c.id}});arts.forEach(a=>{if(a.ch===c.id){a.ch='all';a.was=c.id}});ch='all';refresh();toast(`${c.name} deleted`,'Undo',()=>{chans.splice(i,0,c);[...tasks,...arts].forEach(t=>{if(t.was===c.id)t.ch=c.id});ch=c.id;refresh()})},
 tipyes(){tip='yes';const c={id:'c'+nid(),name:'Portfolio site',sub:'New',icon:'hash'};chans.push(c);logs[c.id]=[{k:'it',t:'This is the channel for your portfolio site. I’ve brought over the notes you gave me this week.',n:nid()}];say({k:'chose',t:'Create channel'});refresh();toast('Channel created','Open',()=>A.chan(c.id))},
 tipno(){tip='no';say({k:'chose',t:'Not now'});refresh()},
 task:id=>sheet(()=>taskSheet(id)),
 tick(id){const t=task(id);if(t.st==='done'){A.reopen(id);return}const w=t.st;finish(t,'done');hop();hide();refresh();toast('Resolved','Undo',()=>{t.st=w;refresh()})},
 reopen(id){const t=task(id);t.st='todo';t.kind='todo';hide();refresh();toast('Reopened')},
 start(id){const t=task(id);hide();begin(t);refresh();if(tab==='make'||stack.length)toast('Toad is on it')},
 later(id){const t=task(id),w=t.st;t.st='later';hide();refresh();toast('Saved for later','Undo',()=>{t.st=w;refresh()})},
 dismiss(id){const i=tasks.findIndex(t=>t.id==id),t=tasks[i],L=logs[t.ch],k=L.findIndex(m=>m.id==id),m=L[k];hide();tasks.splice(i,1);if(k>=0)L.splice(k,1);refresh();toast('Dismissed','Undo',()=>{tasks.splice(i,0,t);if(k>=0)L.splice(k,0,m);refresh()})},
 stop(id){const t=task(id);t.steps.at(-1)[1]='halt';finish(t,'stop');hide();refresh();toast('Stopped')},
 about(id){const t=task(id);hide();home();if(t.ch!==ch)A.chan(t.ch);go('chat');$('msg').value=`About “${t.title}”: `;grow($('msg'));$('msg').focus()},
 taskmenu(id,x,el){const t=task(id);menu(el,[['star',t.star?'Not important':'Important',()=>{t.star=!t.star;refresh()}],['clock','Save for later',()=>A.later(id)],['hash','Move to a channel',()=>setTimeout(()=>choose(el,chans.map(c=>c.name),chan(t.ch).name,n=>t.ch=chans.find(c=>c.name===n).id),60)],['trash','Delete',()=>A.dismiss(id)]])},
 send(id){const t=task(id);t.edit=0;t.st='sending';hide();refresh();const k=setTimeout(()=>{finish(t,'done','Sent');hop();refresh();toast('Email sent')},5000);toast('Sending','Undo',()=>{clearTimeout(k);t.st='need';refresh()},5000)},
 nosend(id){const t=task(id);finish(t,'done','Not sent');hide();refresh();toast('Email not sent','Undo',()=>{t.st='need';refresh()})},
 mailmenu(id,x,el){const t=task(id);menu(el,[['pencil-simple','Edit',()=>{t.edit=1;refresh();setTimeout(()=>q(`${sheetFn?'#sheet':'#log'} [data-edit="${id}"]`)?.focus(),50)}],['clock','Decide later',()=>{hide();toast('I’ll keep it in Tasks')}],['shield-check','Set a rule for this person',()=>{sheetFn?show('rules'):show('rules')}]])},
 edited(id){const t=task(id),e=q(`${sheetFn?'#sheet':'#log'} [data-edit="${id}"]`);if(e)t.text=e.innerText;t.edit=0;document.activeElement.blur();refresh();toast('Changes saved')},
 pick(id,o){const t=task(id);hide();pick(t,o);refresh()},
 fold(s){shut[s]=!shut[s];drawTasks()},tfilter(x,y,el){choose(el,['All tasks','Important',...chans.slice(1).map(c=>c.name)],tf.f,v=>tf.f=v)},tsearch(){tf.q=tf.q==null?'':null;drawTasks();$('tq')?.focus()},
 kind(x,y,el){choose(el,Object.keys(kinds),make.kind,v=>make.kind=v)},msort(x,y,el){choose(el,['Recent','Name'],make.sort,v=>make.sort=v)},mtype(x,y,el){choose(el,['All types',...Object.keys(kinds)],make.type,v=>make.type=v)},mview(){make.view=make.view==='list'?'grid':'list';drawMake()},
 tpl(i){const t=templates[i];makeIt(t[1],t[3]);say({k:'job',id:uid0},'all');refresh();toast(`Making ${t[1].toLowerCase()}`,'View',()=>{const id=uid0;sheet(()=>taskSheet(id))})},
 create(){make.text='';show('create')},newkind(k){make.text=$('mk').value;make.kind=k;last.delete($('sbody'));drawSheet();$('mk').focus()},
 art:(id,x,el)=>{const inSheet=!!sheetFn;hide();openArt(+id,inSheet?null:q('.thumb',el)||el)},artundo:id=>unedit(id),
 async editvoice(id,x,el){el.style.color='var(--coral)';toast('Listening',null,null,1500);await pause(1600);el.style.color='';edit(id,'Make the title blue')},
 artmenu(id,x,el){const a=artOf(id);menu(el,[['pencil-simple','Rename',()=>sheet(()=>['Rename','',form('rename:'+id,'Name','Save',a.name)])],['hash','Add to a channel',()=>setTimeout(()=>choose(el,chans.map(c=>c.name),chan(a.ch).name,n=>{a.ch=chans.find(c=>c.name===n).id;toast(`Added to ${n}`)}),60)],['trash','Delete',()=>{const i=arts.indexOf(a);home();arts.splice(i,1);refresh();toast(`${a.name} deleted`,'Undo',()=>{arts.splice(i,0,a);refresh()})}]])},
 projects:()=>show('projects'),newchan:()=>show('newchan'),newproj:()=>show('newproj'),routines:()=>show('routines'),memory:()=>show('memory'),rules:()=>show('rules'),model:()=>show('model'),usage:()=>show('usage'),briefat:()=>show('briefat'),every:()=>show('every'),wipe:()=>show('wipe'),browser:()=>show('browser'),
 voice:()=>show('voice'),newrout(){hide();home();go('chat');$('msg').value='Every Friday at 15:00, ';grow($('msg'));$('msg').focus()},
 takeover(){browser=1;refresh()},handback(){browser=2;refresh()},
 session(i){const s=sessions[i];s.u=0;sheet(()=>[s.t,`Code session. ${s.s}`,`<p class="read">${+i?'All done. Tests pass and the change is saved on its own branch.':'The reminder fires twice when the phone restarts. Should I skip the ones that were already sent?'}</p>${form('steer','Reply to this session','Send')}`])},
 plugin(id){const p=plugins.find(p=>p.id===id);sheet(()=>pluginSheet(p))},perm(id,k,v){plugins.find(p=>p.id===id)[k]=['Always','Ask','Never'].indexOf(v);refresh()},
 connect(id){const p=plugins.find(p=>p.id===id);p.on=!p.on;hide();refresh();toast(p.on?`${p.n} connected`:`${p.n} disconnected`,'Undo',()=>{p.on=!p.on;refresh()})},
 skill(i){home();go('chat');$('msg').value=`Use ${skills[i][1]} on `;grow($('msg'));$('msg').focus()},
 set(k){S[k]=!S[k];refresh();if(k==='paused')toast(S.paused?'Paused. One-time reminders still work':'Back to work')},setv(k,...v){S[k]=v.join(':');refresh()},theme(t){S.theme=t;const r=document.documentElement;t==='system'?delete r.dataset.theme:r.dataset.theme=t;refresh();tint()},
 rout(id){const r=routines.find(r=>r.id==id);r.on=!r.on;refresh()},forget(id){const i=memory.findIndex(m=>m.id==id),m=memory[i];memory.splice(i,1);refresh();if(sheetFn)return;toast('Removed from memory','Undo',()=>{memory.splice(i,0,m);refresh()})},unrule(id){rules.splice(rules.findIndex(m=>m.id==id),1);refresh()},
 wiped(){memory.length=rules.length=routines.length=0;hide();refresh();toast('Everything deleted')},
 unatt(i){atts.splice(i,1);chrome()},
 plus(x,y,el){menu(el,[['image','Photos',()=>file('image/*')],['camera','Camera',()=>file('image/*','environment')],['paperclip','Files',()=>file('')],['cards','Something you made',()=>setTimeout(()=>choose(el,arts.map(a=>a.name),'',n=>atts.push(n)),60)],['sparkle','Use a skill',()=>A.plugins(0,0,el)]])},
 async dictate(x,y,el){if(el.dataset.on)return;el.dataset.on=1;el.style.color='var(--coral)';const t='What’s due this week?';$('msg').value='';for(const w of t.split(' ')){await pause(190);$('msg').value+=($('msg').value?' ':'')+w;grow($('msg'))}el.style.color='';delete el.dataset.on;sync()},
 async addmic(x,y,el){el.style.color='var(--coral)';for(const w of'Book a slot at the gym'.split(' ')){await pause(170);$('tk').value+=($('tk').value?' ':'')+w}el.style.color=''},
 talk:()=>talk(true),hush:()=>talk(false),mute(){if(voice==='mute')voice='listen';else if(voice==='listen'){voice='mute';loud=0}refresh();$('mutei').setAttribute('aria-label',voice==='mute'?'Unmute':'Mute');put($('mutei'),ic(voice==='mute'?'microphone-slash':'microphone'))}};
const file=(a,c)=>{const f=$('file');f.accept=a;c?f.setAttribute('capture',c):f.removeAttribute('capture');f.value='';f.click()};
$('file').onchange=e=>{atts.push(...[...e.target.files].map(f=>f.name));chrome()};
document.addEventListener('click',e=>{
  const m=e.target.closest('#menu [data-m]');if(m){const f=mfns[+m.dataset.m];unmenu();f&&f();return}
  if($('menu').classList.contains('on')){unmenu();return}
  const b=e.target.closest('[data-a]');if(!b)return;const[n,...a]=b.dataset.a.split(':');const f=A[n];if(!f)return console.error('No action',n);
  if(n==='perm'||n==='setv')f(...a);else if(n==='pick')f(a[0],a[1]);else f(a[0],a[1],b)});
document.addEventListener('submit',e=>{e.preventDefault();const f=e.target,i=q('textarea,input',f),v=i.value.trim();if(Live){Live.submit(f,i,v);return}if(!v){i.focus();return}i.value='';
  if(f.id==='dock-chat'){grow(i);sync();send(v)}
  else if(f.id==='dock-task'){const t=add(v,'all');say({k:'job',id:t.id},'all');refresh();toast('Toad is on it')}
  else{const[n,id]=(f.dataset.f||'').split(':');
   if(n==='newmake'){hide();makeIt(v[0].toUpperCase()+v.slice(1),{'Web page':'page','Document':'doc','Slides':'demo','Sheet':'sheet'}[make.kind]);say({k:'job',id:uid0},'all');refresh();const id=uid0;toast('Making it now','View',()=>sheet(()=>taskSheet(id)))}
   else if(n==='newsess'){sessions.unshift({t:v,s:'Just started',u:0});hide();refresh();toast('Session started')}
   else if(n==='askover'){home();go('chat');send(v)}else if(n==='edit')edit(id,v)
   else if(n==='newchan'){const c={id:'c'+nid(),name:v,sub:'New',icon:'hash'};chans.push(c);logs[c.id]=[{k:'it',t:`This is ${v}. Tell me what it’s for, and I’ll keep its tasks and files here.`,n:nid()}];hide();A.chan(c.id)}
   else if(n==='newproj'){projects.unshift([v,'New']);hide();refresh();toast('Project created')}
   else if(n==='addmem'){memory.push({id:nid(),t:v});refresh()}else if(n==='addrule'){rules.push({id:nid(),t:v});refresh()}
   else if(n==='rename'){const a=artOf(id);a.name=v;hide();refresh()}else if(n==='steer'){hide();toast('Sent to the session')}}});
document.addEventListener('input',e=>{const i=e.target;if(i.tagName==='TEXTAREA')grow(i);if(i.id==='msg')sync();if(i.id==='tq'){tf.q=i.value;const p=i.selectionStart;drawTasks();const n=$('tq');n.focus();n.setSelectionRange(p,p)}if(i.id==='pq'){pq=i.value;refresh()}if(i.id==='prq')qa('#prl button').forEach(b=>b.hidden=!b.innerText.toLowerCase().includes(i.value.toLowerCase()));if(i.id==='sq'){sq0=i.value;stack.at(-1)?.draw()}});
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.target.tagName==='TEXTAREA'){e.preventDefault();e.target.form?.requestSubmit()}
  if(e.key==='Escape'){if($('menu').classList.contains('on'))unmenu();else if(sheetFn)hide();else if(dopen)drawer(false);else if(voice)A.hush();else back()}
  if($('menu').classList.contains('on')&&/Arrow/.test(e.key)){e.preventDefault();const l=qa('#menu button'),i=l.indexOf(document.activeElement);l[(i+(e.key==='ArrowDown'?1:-1)+l.length)%l.length].focus()}});
document.addEventListener('scroll',e=>{const s=e.target.closest?.('.screen');if(s)s.classList.toggle('low',e.target.scrollTop>40)},true);
const grow=i=>{i.style.height='24px';i.style.height=Math.min(120,Math.max(24,i.scrollHeight))+'px'};
const sync=()=>{const t=!!$('msg').value.trim()||(LIVE&&!!atts.length);$('sendb').hidden=!t;$('waveb').hidden=t};
const tint=()=>q('meta[name=theme-color]').content=getComputedStyle($('app')).backgroundColor;
matchMedia('(prefers-color-scheme:dark)').addEventListener('change',tint);

/* ───────── Start ───────── */
$('dock-chat').innerHTML=`<button type="button" id="down" class="glass round p" data-a="down" aria-label="Go to the latest message">${ic('arrow-down',19)}</button><div class="glass box"><div class="att" id="att" hidden></div><button type="button" class="p" data-a="plus" aria-label="Attach">${ic('plus')}</button><textarea id="msg" rows="1" enterkeyhint="send" aria-label="Message"></textarea><button type="button" class="mic p" data-a="dictate" aria-label="Dictate">${ic('microphone')}</button><button type="button" id="waveb" class="wave go p" data-a="talk" aria-label="Talk to Toad">${ic('waveform',21)}</button><button id="sendb" class="go p" aria-label="Send" hidden>${ic('arrow-up',20)}</button></div><button type="button" class="glass round x p" id="mutei" data-a="mute" aria-label="Mute">${ic('microphone')}</button><button type="button" class="glass round x p" data-a="hush" aria-label="End voice">${ic('x')}</button>`;
$('dock-task').innerHTML=`<div class="glass box"><textarea id="tk" rows="1" enterkeyhint="done" placeholder="Add a task…" aria-label="Add a task"></textarea><button type="button" class="go p" data-a="addmic" aria-label="Say a task">${ic('microphone',20)}</button></div>`;
$('fab').innerHTML=ic('plus',24);
if(LIVE){Live=window.toadLive({$,q,qa,esc,ic,btn,sq,segs,sec,row,ring,line,thumb,stepList,letter,form,removable,jobCard,head,page,put,last,still,push,sheet,hide,home,go,menu,toast,refresh,chrome,hop,grow,sync,file,drawer,over,tint,clock,pause,Toad,A,S,sheets,tasks,arts,routines,memory,rules,logs,shut,idea,calm,task,artOf,stack,drawLog,drawMake,stage,
  get voice(){return voice},set voice(v){voice=v},set loud(v){loud=v},set dot(v){dot=v},set capn(v){capn=v},
  get tab(){return tab},get atts(){return atts},set atts(v){atts=v},set busy(v){busy=v},get sheetFn(){return sheetFn}});
  taskSheet=Live.taskSheet;setScreen=Live.setScreen;over=Live.over;drawMake=Live.drawMake;openArt=Live.openArt;send=Live.send;Object.assign(A,Live.A);Object.assign(sheets,Live.sheets)}
const duo=new Toad($('hero')),spl=new Toad(q('#splash svg')),ptoad=new Toad($('ptr'));
const hy=spring(0,.42,1,()=>{}),hs=spring(.4,.42,.9,()=>{},.0006),ho=spring(1,.25,1,()=>{},.0006);
let now=0,prev=0,topY=0,placed='';
function place(force){const st=ST,k=tab!=='chat'?'gone':voice?'voice':'top',D=voice?$('dock-chat').offsetTop:0,key=[k,st,dot,D,AH].join();if(key===placed&&!force)return;placed=key;
  const y=k==='voice'?D-62:st+36,s=k==='gone'?.4:k==='voice'?dot?.72:1:dot?.5:.62;if(force){hy.set(y);hs.set(s);ho.set(k==='gone'?0:1)}else{hy.go(y);hs.go(s);ho.go(k==='gone'?0:1)}}
function mood(){if(dot)return'dot';if(voice)return voice==='think'?'listen':voice;if(busy===ch)return'think';if(S.paused)return'sleep';if(by('run',ch).length)return'work';return'idle'}
function frame(ms){requestAnimationFrame(frame);const n=ms/1000,dt=Math.min(.1,n-prev||.016);prev=n;now=n;step(dt);place();
  const t=loud*(voice==='mute'?0:1)*(calm.matches?.4:LIVE?1:.3+.7*Math.abs(Math.sin(n*5.3)*Math.sin(n*2.1+1)));lv+=(t-lv)*(1-Math.exp(-dt*14));
  let y=hy.x,s=hs.x,o=ho.x,z=25;const h=$('halo').style;if(ov){const c=clamp(ov.p.x),t=stack.at(-1),up=t&&t!==ov?clamp(1-t.p.x*4):1;y=mix(y,ST+54,c);s=mix(s,.86,c);z=33;o*=up;h.opacity=clamp(c*6)*up;h.transform=`translateY(${y}px) scale(${mix(.73,1,c)})`}else h.opacity=0;
  if(o>.01)duo.draw(mood(),n,dt,lv);const e=$('hero').style;e.transform=`translate(${AW/2}px,${y}px) scale(${Math.max(.01,s)})`;e.opacity=o;e.zIndex=z;
  if(mini&&(dopen||dx.x>1||wide()))mini.draw(S.paused?'sleep':'idle',n,dt,0);if(pr.x>1)ptoad.draw('idle',n,dt,0);
  if(!$('splash').classList.contains('off'))spl.draw('idle',n,dt,0);Live?.frame(n,dt)}
order.forEach(n=>$('p-'+n).inert=n!=='chat');refresh();measure();px.set(0);dx.set(0);sy.set(H);$('sheet').style.visibility='hidden';drawer(false);place(true);tint();requestAnimationFrame(frame);
addEventListener('resize',()=>{measure();bottom();stack.forEach(s=>s.p.fn(s.p.x));drawer(dopen&&!wide());dx.set(dopen?DW():0);place(true)});
visualViewport?.addEventListener('resize',()=>{const k=innerHeight-visualViewport.height>120&&visualViewport.scale===1;$('root').style.height=k?visualViewport.height+'px':'';$('sheet').style.bottom=k?innerHeight-visualViewport.height+'px':'';if(k)scrollTo(0,0);placed='';heal()});
/* iOS bug: a Home Screen app is laid out one status bar too short (873 of 932 points on a 15 Pro Max), from launch.
   Making the page that much taller and nudging its scroll makes iOS use the whole screen. Laying it out again or
   changing the viewport tag did nothing on the real phone. If it ever fails, .short drops the padding the empty strip already gives. */
const inField=()=>/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName||'')||!!document.activeElement?.isContentEditable,rest=t=>new Promise(r=>setTimeout(r,t));
const app1=()=>navigator.standalone===true&&innerWidth===screen.width,short=()=>{const d=screen.height-$('root').offsetHeight;return app1()&&!inField()&&d>20&&d<120};
async function stretch(){const h=document.documentElement;h.style.minHeight='';void h.offsetHeight;h.style.minHeight='calc(100% + env(safe-area-inset-top))';await rest(40);scrollTo(0,1);await rest(40);scrollTo(0,0)}
const sizes=at=>({at,root:$('root').offsetHeight,ih:innerHeight,vv:visualViewport?.height,ch:document.documentElement.clientHeight,sy:scrollY,sh:screen.height,top:safe.offsetHeight});
let healing=0,told=0;
async function heal(at='keys',wait=140){if(healing||!app1())return;healing=1;try{await rest(wait);const log=[sizes(at)],was=short();
  for(let i=0;i<3&&short();i++){await stretch();await rest(120+i*200);log.push(sizes('grow'))}
  if(inField())return;const s=short(),k=document.documentElement.classList;if(k.contains('short')!==s||AH!==$('app').clientHeight){k.toggle('short',s);dispatchEvent(new Event('resize'))}
  // One line in the Redmi's log per launch, more only if it fails
  if(LIVE&&was&&told<(s?5:1)){told++;fetch('/api/screen',{method:'POST',body:JSON.stringify({log}),headers:{'Content-Type':'application/json'},credentials:'same-origin'}).catch(()=>{})}
 }finally{healing=0}}
addEventListener('focusout',()=>heal());addEventListener('pageshow',()=>heal('load',30));document.addEventListener('visibilitychange',()=>{if(!document.hidden)heal('back',200)});
setTimeout(()=>spl.joy(),350);setTimeout(async()=>{await Live?.ready;$('splash').classList.add('off');duo.joy()},calm.matches?0:1250);
const hot=window.claude?.hot;hot?.snapshot?.(()=>({tab,ch,theme:S.theme,draft:$('msg').value}));hot?.ready?.(d=>{if(!d)return;if(d.theme)A.theme(d.theme);if(chans.some(c=>c.id===d.ch))ch=d.ch;if(d.tab)go(d.tab);if(d.draft){$('msg').value=d.draft;sync()}refresh()});
}
