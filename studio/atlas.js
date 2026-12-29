'use strict';
const $=id=>document.getElementById(id), panel=$('panel'), viewer=$('viewer');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const icon=['◉','♢','❧','◒','⌂','♙','⚙','✦','➵','▥','❖','⌖','◇'];
const sets={
 Animal:['Taxonomy','Local names','Habitat','Geographic range','Population estimate','Census year & confidence','Density & trend','Conservation status','Diet','Daily food intake','Water & other needs','Prey','Predators','Ecological role','Size & mass','Appearance','Adaptations','Behavior','Activity cycle','Social structure','Migration','Lifespan','Reproduction','Juvenile stages','Threats','Uses & folklore'],
 Planet:['Star system','Radius & gravity','Orbit & rotation','Atmosphere','Climate','Biomes','Population','Settlements','Resources','History'],
 Food:['Ingredients','Preparation','Flavor','Origin','Occasion','Nutrition','Storage'],
 Plant:['Habitat','Growth cycle','Uses','Pollinators','Water needs','Distribution'],
 Place:['Coordinates','Climate','Population','Landmarks','Access','History'],
 Technology:['Purpose','Materials','Power source','Limitations','Designer'],
 Vehicle:['Purpose','Capacity','Propulsion','Range','Speed','Manufacturer']
};
const common=['Region','Materials','Origin','Purpose','History'];
let state,kind='',timer,busy=false;
function notify(msg){const o=document.querySelector('output');o.textContent=msg;o.hidden=false;clearTimeout(timer);timer=setTimeout(()=>o.hidden=true,4500)}
let project='',page='Library',topic='',recording=null,voice=null,voiceURL='',chatDraft='',assistantDraft='',selectedAI='OpenAI',context='',sending=false;
const media=id=>'/api/studio/file/'+id+'?p='+encodeURIComponent(project);
const url=(im,full=false)=>media(full?im.id:(im.thumb||im.id));
async function request(route='',body,headers,version){
 
 const r=await fetch('/api/studio'+route+'?p='+encodeURIComponent(project)+(version?'&v='+version:''),{cache:'no-store',...(body?{method:'POST',headers:{'X-Studio':'1',...(headers||{'Content-Type':'application/json'})},body:headers?body:JSON.stringify(body)}:{})});
 if(r.status===401){location.replace('/?projects=1');throw Error('Sign in to Shiba')}
 if(r.status===403&&!body){project='';location.reload();throw Error('Access removed')}
 const data=await r.json();if(!r.ok)throw Error(data.error);return data
}
const opts=(list,sel)=>list.map(v=>'<option '+(sel===v?'selected':'')+'>'+esc(v)+'</option>').join('');
const action=(cmd,title,cls='')=>'<button type="button" class="'+cls+'" data-action="'+esc(cmd)+'">'+esc(title)+'</button>';
function show(title,body,dialog=panel){
 dialog.innerHTML='<div class="row"><h2 dir="auto">'+esc(title)+'</h2>'+action('close','×','close')+'</div>'+body;
 if(!dialog.open)dialog.showModal();dialog.scrollTop=0
}
function planets(){return [...new Set([...state.items.map(e=>e.data.kind==='Planet'?e.data.name:e.data.world)].filter(Boolean))].sort()}
const planet=e=>e.data.kind==='Planet'?e.data.name:e.data.world;
async function refresh(poll=false){
 const prev=project, next=await request('',null,null,poll&&state?.id===project?state.version:0);
 if(prev!==project)return;
 if(next.unchanged){state.projects=next.projects;return}
 if(poll && state && next.id===state.id && next.version<=state.version && next.projects.length===state.projects.length)return;
 state=next;project=state.id;
 const selected=$('world').value;
 $('world').innerHTML='<option value="">All planets</option>'+opts(planets(),selected);
 $('title').textContent=state.name;
 $('stats').textContent=state.items.length+' entries  ·  '+state.items.reduce((n,e)=>n+e.images.length,0)+' images  ·  '+state.tasks.filter(t=>!t.done).length+' open tasks';
 $('space').textContent=(state.used/1048576).toFixed(1)+' MB of project media';
 $('note').textContent=state.members.join('  ·  ');
 $('team').textContent='Team · '+state.members.length;
 $('notice').textContent='';
 if(!poll)render();else if(page==='Chat'){messages();$('topic').innerHTML=entryList(topic,'General')}else if(page==='Library')draw();else if(['Tasks','Activity'].includes(page)&&!panel.open)render();
}
function draw(){
 const q=$('search').value.trim().toLowerCase().split(/\s+/);
 const rows=state.items.filter(e=>(!$('world').value||planet(e)===$('world').value)&&q.every(k=>[...Object.values(e.data),...e.images.map(i=>i.name)].join(' ').toLowerCase().includes(k)));
 const cat=['',...state.kinds.filter(k=>rows.some(e=>e.data.kind===k)||kind===k)];
 $('tabs').innerHTML=cat.map(k=>'<button aria-pressed="'+(k===kind)+'" data-action="filter:'+esc(k)+'">'+esc(k||'All')+' · '+rows.filter(e=>!k||e.data.kind===k).length+'</button>').join('');
 let items=rows.filter(e=>!kind||e.data.kind===kind);
 if($('sort').value==='name')items.sort((a,b)=>a.data.name.localeCompare(b.data.name));
 if($('sort').value==='images')items.sort((a,b)=>b.images.length-a.images.length);
 const order=$('sort').value, group=e=>order==='planet'?(planet(e)||'Unassigned'):order==='kind'?e.data.kind:'';
 if(order==='latest')items.sort((a,b)=>b.time-a.time);
 if(order==='new')items.sort((a,b)=>b.created-a.created);
 if(['kind','planet'].includes(order))items.sort((a,b)=>group(a).localeCompare(group(b)));
 $('grid').innerHTML=items.map((e,i)=>{
 const d=e.data,p=e.images[0];
 return (group(e)&&(!i||group(e)!==group(items[i-1]))?'<h3 class="group">'+esc(group(e))+'</h3>':'')+'<button class="card" data-action="view:'+e.id+'"><div class="pic">'+(p?'<img alt="" loading="lazy" src="'+url(p)+'">':icon[state.kinds.indexOf(d.kind)])+(p?'<b>▧ '+e.images.length+'</b>':'')+'</div><div class="desc"><small>'+esc(d.kind+(d.world?'  /  '+d.world:''))+'</small><h3 dir="auto">'+esc(d.name)+'</h3><span dir="auto">'+esc(d.Habitat||d.Biomes||d.summary||d.tags||'Open record')+'</span></div></button>'}).join('')||'<div class="empty"><h3>'+(state.items.length?'No matching records':'Your atlas starts here')+'</h3><p>'+(state.items.length?'Try a different planet or keyword.':'Start with a planet, a species or a collection of images.')+'</p>'+action(state.items.length?'clear':'edit',state.items.length?'Clear filters':'Create entry','primary')+'</div>'
}
const get=id=>state.items.find(e=>e.id===id);
const field=(key,label,v='',type='text',extra='')=>'<label>'+esc(label)+(type==='area'?'<textarea rows="3" maxlength="12000" dir="auto" name="'+esc(key)+'">'+esc(v)+'</textarea>':'<input dir="auto" name="'+esc(key)+'" maxlength="500" value="'+esc(v)+'" '+extra+'>')+'</label>';
function edit(e){
 const d=e?.data||{kind:kind||'Animal',world:$('world').value};
 const stash={...d};
 show(e?'Edit record':'New entry','<form id="entry"><div class="fields"><label>Category<select name="kind">'+opts(state.kinds,d.kind)+'</select></label>'+field('name','Name',d.name,'text','required')+'</div><div id="worldBox">'+field('world','Planet or system',d.world,'text','list="places" placeholder="Choose or type a new world"')+'<datalist id="places">'+opts(planets())+'</datalist></div>'+field('summary','Description',d.summary,'area')+field('tags','Tags · separate with commas',d.tags)+
 '<label>Attach images · choose one or more<input id="files" type="file" accept="image/*" multiple></label><p class="muted">Keep the first image as the cover. JPEG, PNG, WebP or GIF, up to 15 MB each.</p><details open><summary id="fieldsTitle"></summary><div class="fields" id="extra"></div></details>'+
 field('notes','Field notes & extra traits',d.notes,'area')+field('source','Sources, artist or credits',d.source)+
 '<label>Related entries<select multiple size="4" id="links">'+state.items.filter(x=>x.id!==e?.id).map(x=>'<option value="'+x.id+'" '+((d.links||'').split(',').includes(x.id)?'selected':'')+'>'+esc(x.data.name)+'</option>').join('')+'</select></label><div class="actions"><button class="primary" type="submit">Save entry</button>'+action('close','Cancel')+'</div><p role="status" id="progress"></p></form>');
 const f=$('entry'),sel=f.elements.kind;
 function fields(){
  Object.assign(stash,Object.fromEntries(new FormData(f)));
  $('worldBox').hidden=sel.value==='Planet';
  $('fieldsTitle').textContent=sel.value==='Animal'?'Species profile':sel.value+' details';
  $('extra').innerHTML=(sets[sel.value]||common).map(k=>field(k,k,stash[k])).join('')
 }
 sel.onchange=fields;fields();
 f.onsubmit=async ev=>{
  ev.preventDefault();if(busy)return;
  const data=Object.fromEntries(new FormData(f));data.name=data.name.trim();
  if(!data.name)return $('progress').textContent='Enter a name.';
  if(data.kind==='Planet')data.world='';
  data.links=Array.from($('links').selectedOptions,x=>x.value).join(',');
  const files=[...$('files').files];busy=true;
  const submit=f.querySelector('[type=submit]');submit.disabled=true;
  try{
   const r=await request('/save',{id:e?.id||'',rev:e?.rev,data});
   const failed=[];
   for(const [n,file] of files.entries()){
    $('progress').textContent='Saving image '+(n+1)+' of '+files.length;
    try{await upload(file,r.id)}catch(err){failed.push(file.name+' — '+err.message)}
   }
   await refresh();view(get(r.id));
   if(failed.length){const p=document.createElement('p');p.className='danger';p.textContent='Entry saved. Images skipped:\n'+failed.join('\n');panel.prepend(p)}
  }catch(err){$('progress').textContent=err.message}
  finally{busy=false;submit.disabled=false}
 }
}
async function upload(file,id){
 if(file.size>15*1048576)throw Error('Over 15 MB');
 const obj=URL.createObjectURL(file),im=new Image();
 try{
  im.src=obj;await im.decode();let ratio=Math.min(1,550/Math.max(im.naturalWidth,im.naturalHeight));
  const c=document.createElement('canvas');c.width=Math.max(1,Math.round(im.naturalWidth*ratio));c.height=Math.max(1,Math.round(im.naturalHeight*ratio));
  const ctx=c.getContext('2d');ctx.fillStyle='#f4eee0';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(im,0,0,c.width,c.height);
  const small=await new Promise(ok=>c.toBlob(ok,'image/jpeg',.8));
  if(!small)throw Error('Could not create preview');
  
  await request('/upload',new Blob([small,file]),{'X-Entry':id,'X-Preview':String(small.size),'X-Filename':encodeURIComponent(file.name)})
 }finally{URL.revokeObjectURL(obj)}
}
function view(e){
 if(!e)return;
 const d=e.data,links=(d.links||'').split(',').map(get).filter(Boolean);
 const facts=Object.entries(d).filter(([k,v])=>v&&!['kind','name','world','summary','links','tags','notes','source'].includes(k));
 show(d.name,'<div class="eyebrow">'+esc([d.kind,d.world].filter(Boolean).join(' / '))+'</div><div class="gallery">'+e.images.map((i,n)=>'<button aria-label="View image '+(n+1)+'" data-action="image:'+e.id+':'+n+'"><img src="'+url(i)+'" alt="'+esc(i.name)+'"></button>').join('')+'</div>'+
 '<p dir="auto">'+esc(d.summary)+'</p><div class="actions">'+action('edit:'+e.id,'Edit & add images','primary')+action('discuss:'+e.id,'Discuss')+action('task:'+e.id,'Assign task')+action('ask:'+e.id,'Ask AI')+(planet(e)?action('world:'+e.id,'Explore '+planet(e)):'')+'</div>'+
 '<p class="muted">'+esc(d.tags)+'</p><dl>'+facts.map(([k,v])=>'<div><dt>'+esc(k)+'</dt><dd dir="auto">'+esc(v)+'</dd></div>').join('')+'</dl>'+
 (d.notes?'<small>Field notes</small><p dir="auto">'+esc(d.notes)+'</p>':'')+(links.length?'<small>Related entries</small><div class="actions">'+links.map(x=>action('view:'+x.id,x.data.name+' ↗')).join('')+'</div>':'')+
 '<p class="muted">'+esc(d.source||'')+'</p><p class="muted">Last edit by '+esc(e.by)+' · '+new Date(e.time*1000).toLocaleDateString()+'</p>'+(state.owner?action('remove:'+e.id,'Delete entry','danger'):''))
}
function picture(e,n){
 const file=e.images[n];
 show((n+1)+' / '+e.images.length,'<img class="full" alt="" src="'+url(file,true)+'"><p>'+esc(file.name)+'</p><div class="actions">'+(n?action('image:'+e.id+':'+(n-1),'← Previous'):'')+(n+1<e.images.length?action('image:'+e.id+':'+(n+1),'Next →'):'')+'<a download="'+esc(file.name)+'" href="'+url(file,true)+'">Download</a>'+(state.owner?action('remove:'+e.id+':'+n,'Delete image','danger'):'')+'</div>',viewer)
}
async function run(cmd,button){
 if(busy)return;
 const [op,id,num]=cmd.split(':'),e=get(id);
 if(op==='close'){button.closest('dialog').querySelectorAll('audio').forEach(a=>a.pause());return button.closest('dialog').close()}
 if(op==='view')return view(e);
 if(op==='image')return picture(e,+num);
 if(op==='edit')return edit(e);
 if(op==='filter'){kind=id;draw();return}
 if(op==='world'||op==='clear'){kind='';$('search').value='';$('world').value=e?planet(e):'';panel.close();draw();return}
 if(op==='remove'&&confirm('Permanently delete '+(num===undefined?'this entry and its images':'this image')+'?')){
  await request('/remove',{id,rev:e.rev,photo:e.images[num]?.id});viewer.close();panel.close();await refresh();if(get(id))view(get(id))
 }
 await studio(op,id,num,button)
}
function error(e){const p=$('progress');if(p&&panel.open)p.textContent=e.message;else if(panel.open)alert(e.message);else notify(e.message)}
document.addEventListener('click',ev=>{const b=ev.target.closest('[data-action]');if(b)run(b.dataset.action,b).catch(error)});
panel.oncancel=ev=>{if(busy)ev.preventDefault()};
$('search').oninput=$('world').onchange=$('sort').onchange=()=>{if(state)draw()};
$('sync').onclick=()=>refresh().then(()=>notify('Up to date')).catch(error);
$('create').onclick=()=>state&&edit();$('team').onclick=()=>state&&access();
const rooms=['Library','Chat','Tasks','AI desk','Activity'], symbols=['▤','◌','☑','✦','◷'];
const clock=t=>new Date(t*1000).toLocaleString([],{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
function entryList(v,empty){return '<option value="">'+empty+'</option>'+state.items.map(e=>'<option value="'+e.id+'" '+(v===e.id?'selected':'')+'>'+esc(e.data.name)+'</option>').join('')}
function render(){
 $('pages').innerHTML=rooms.map((r,i)=>'<button aria-pressed="'+(page===r)+'" data-action="page:'+i+'"><span>'+symbols[i]+'</span>'+r+'</button>').join('');
 $('library').hidden=page!=='Library';$('room').hidden=page==='Library';
 const room=$('room');room.innerHTML='';
 if(page==='Library')return draw();
 if(page==='Chat'){
  room.innerHTML='<div class="row"><h2>Team chat</h2><select aria-label="Channel" id="topic">'+entryList(topic,'General')+'</select></div><div class="thread" id="thread" aria-live="polite"></div><div class="compose"><textarea id="say" maxlength="5000" rows="2" placeholder="Write to your team…" dir="auto">'+esc(chatDraft)+'</textarea><div id="listen"></div><div class="actions">'+action('record',recording?'■ Stop':'◉ Voice note')+action('attach','Audio file')+'<input type="file" accept="audio/*" id="audio" hidden>'+action('post','Send ↗','primary')+'</div></div>';
  $('say').oninput=()=>chatDraft=$('say').value;
  $('topic').onchange=()=>{topic=$('topic').value;messages()};
  $('audio').onchange=()=>{const f=$('audio').files[0];if(f)setVoice(f)};
  messages();listen()
 }
 if(page==='Tasks'){
  room.innerHTML='<div class="row"><h2>Work board</h2>'+action('task','＋ Task','primary')+'</div>'+[false,true].map(done=>'<small>'+(done?'Completed':'In progress')+'</small>'+state.tasks.filter(t=>t.done===done).map(t=>'<article class="task '+(done?'done':'')+'"><small>'+esc(t.who)+' · '+esc(t.due||'No due date')+'</small><p><strong dir="auto">'+esc(t.text)+'</strong></p><div class="actions">'+action('toggle:'+t.id,done?'Reopen':'✓ Complete')+(get(t.entry)?action('view:'+t.entry,get(t.entry).data.name):'')+action('revise:'+t.id,'Edit')+'</div></article>').join('')+'<p class="muted">'+(state.tasks.some(t=>t.done===done)?'':'No tasks here yet.')+'</p>').join('')
 }
 if(page==='Activity'){
  room.innerHTML='<h2>Recent activity</h2>'+state.events.map(e=>'<article class="event"><small>'+esc(e.by)+' · '+clock(e.time)+'</small><p>'+esc(e.text)+'</p>'+(get(e.entry)?action('view:'+e.entry,'Open record ↗'):'')+'</article>').join('')+(state.events.length?'':'<p>Project changes will appear here.</p>')
 }
 if(page==='AI desk')aiDesk()
}
function messages(){
 const box=$('thread');if(!box)return;
 const rows=state.messages.filter(m=>m.entry===topic), stamp=topic+'-'+rows.length+'-'+rows.at(-1)?.id;
 if(box.dataset.stamp===stamp)return;
 box.dataset.stamp=stamp;
 box.innerHTML=rows.map(m=>'<div class="msg '+(m.by===state.me?'mine':'')+'"><small>'+esc(m.by)+' · '+clock(m.time)+'</small><p dir="auto">'+esc(m.text)+'</p>'+(m.audio?'<audio controls preload="none" src="'+media(m.audio)+'"></audio>':'')+'</div>').join('')||'<div class="empty">Start a discussion here.</div>';
 box.scrollTop=box.scrollHeight
}
function listen(){
 if($('listen'))$('listen').innerHTML=voice?'<div class="actions"><audio controls src="'+voiceURL+'"></audio>'+action('discard','Discard')+'</div>':''
}
function setVoice(f){
 if(f&&(!f.size||f.size>8*1048576))return notify('Choose a recording under 8 MB.');
 if(voiceURL)URL.revokeObjectURL(voiceURL);voice=f;voiceURL=f?URL.createObjectURL(f):'';listen()
}
async function record(b){
 if(recording){if(recording.state==='recording')recording.stop();return}
 if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)return notify('Recording needs microphone access. Attach an audio file instead.');
 b.disabled=true;let stream;
 try{
  stream=await navigator.mediaDevices.getUserMedia({audio:true});
  if(!b.isConnected)return stream.getTracks().forEach(t=>t.stop());
  const rec=new MediaRecorder(stream),chunks=[];recording=rec;
  rec.ondataavailable=e=>chunks.push(e.data);
  const limit=setTimeout(()=>{if(rec.state==='recording')rec.stop()},120000);
  rec.onstop=()=>{clearTimeout(limit);stream.getTracks().forEach(t=>t.stop());recording=null;b.textContent='◉ Voice note';b.classList.remove('live');setVoice(new Blob(chunks,{type:rec.mimeType||chunks[0]?.type||'audio/mp4'}))};
  rec.start();b.textContent='■ Stop · 2 min max';b.classList.add('live')
 }catch{recording=null;stream?.getTracks().forEach(t=>t.stop());notify('Microphone unavailable. You can attach an audio file.')}finally{b.disabled=false}
}
function aiDesk(){
 const active=state.providers.includes(selectedAI);
 $('room').innerHTML='<div class="paper prompt"><small>✦ Shared AI terminal</small><div class="fields"><label>Assistant<select id="provider">'+opts(['OpenAI','Gemini','Claude'],selectedAI)+'</select></label><label>Optional reference<select id="context">'+entryList(context,'No reference')+'</select></label></div><textarea id="instruction" maxlength="3500" rows="4" dir="auto" placeholder="What should we work on?">'+esc(assistantDraft)+'</textarea><div class="actions">'+action('preset:0','Check consistency')+action('preset:1','Draft a species')+action('preset:2','Plan next steps')+'</div><p class="tiny">'+(active?'Sending uses the project API allowance. Only this prompt and selected record text go to the provider. Replies are shared.':'Provider offline or access disabled. Copy the prompt for manual use.')+'</p><div class="actions">'+action('brief','Build project brief')+action('copy','Copy prompt')+action('paste','Paste reply')+(active?action('sendai','Send to '+selectedAI,'primary'):'')+'</div></div><h2>Shared drafts</h2>'+state.answers.map(a=>'<article class="paper"><small>'+esc(a.provider)+' · '+esc(a.by)+' · '+esc(a.origin)+'</small><p class="muted">'+esc(a.prompt)+'</p><p dir="auto">'+esc(a.text)+'</p><div class="actions">'+action('draft:'+a.id,'Use in new entry')+action('fromai:'+a.id,'Create task')+'</div></article>').join('')+(state.answers.length?'':'<p class="muted">Review a reply here before turning it into a record or task.</p>');
 $('provider').onchange=()=>{selectedAI=$('provider').value;aiDesk()};$('context').onchange=()=>context=$('context').value;
 $('instruction').oninput=()=>assistantDraft=$('instruction').value
}
function access(){
 show('Project team','<p>'+esc(state.name)+'</p>'+state.members.map(m=>'<div class="task">'+esc(m)+' · '+(m===state.lead?'Owner':'Editor')+(state.owner&&m!==state.lead?action('kick:'+encodeURIComponent(m),'Remove','danger'):'')+'</div>').join('')+
 '<p class="muted">Editors can chat, upload, edit, assign tasks and use enabled assistants. The owner manages membership and deletion.</p>'+
 (state.owner?field('person','Shiba handle')+action('addmember','Check account','primary'):'')+
 '<p class="muted">'+('Project members share the same enabled AI providers. Project ID · '+esc(project))+'</p><p id="progress"></p>')
}
function task(t,entry,text){
 show(t?'Edit task':'New task',field('work','Task',t?.text||text||'','area')+'<label>Assign to<select id="person">'+opts(state.members,t?.who||state.me)+'</select></label>'+field('due','Due date',t?.due||'','text','type="date"')+'<label>Linked record<select id="related">'+entryList(t?.entry||entry,'General')+'</select></label>'+action('savetask:'+(t?.id||''),'Save task','primary')+'<p id="progress"></p>')
}
const val=n=>panel.querySelector('[name="'+n+'"]').value.trim();
async function change(route,body,headers){await request(route,body,headers);panel.close();await refresh()}
async function studio(op,id,num,b){
 if(!state||sending||busy)return;
 if(recording&&op!=='record')return notify('Stop the recording first.');
 if(op==='page'){page=rooms[+id];render()}
 if(op==='projects')show('Your projects',state.projects.map(p=>action('switch:'+p.id,p.name+(p.id===project?'  ✓':''),'widebtn')).join('')+field('project','New private project')+action('newproject','Create project','primary')+(state.owner?field('rename','Current project name',state.name)+action('rename','Rename project'):'')+'<p id="progress"></p>');
 if(op==='rename')return change('/rename',{name:val('rename')});
 if(['switch','newproject'].includes(op)){
  if((voice||chatDraft||assistantDraft)&&!confirm('Discard unsent drafts and switch?'))return;
  if(op==='newproject'){const name=val('project');if(!name)throw Error('Enter a project name.');id=(await request('/create',{name})).id}
  const oldProject=project;project=id;busy=true;
  panel.close();setVoice(null);$('world').value=$('search').value=kind=topic=context=chatDraft=assistantDraft='';page='Library';try{await refresh()}catch(err){project=oldProject;throw err}finally{busy=false}
 }
 if(op==='addmember'||op==='kick'){
  const handle=op==='kick'?decodeURIComponent(id):val('person').replace(/^@/,'');
  if(!/^[a-z0-9_]{1,32}$/i.test(handle))throw Error('Enter a valid handle.');
  const info=await request('/lookup',{handle});
  if(confirm((op==='kick'?'Remove ':'Give project access to ')+info.name+' (@'+handle+')?')){await request('/member',{handle,uid:info.uid,remove:op==='kick'});await refresh();access()}
 }
 if(op==='discuss'||op==='ask'){if(op==='discuss'&&(voice||chatDraft)&&topic!==id&&!confirm('Move this unsent draft to the new discussion?'))return;panel.close();if(op==='discuss'){topic=id;page='Chat'}else{context=id;page='AI desk'}render()}
 if(op==='task')task(null,id);
 if(op==='revise')task(state.tasks.find(t=>t.id===id));
 if(op==='savetask'||op==='toggle'){
  const old=state.tasks.find(t=>t.id===id);
  const t=op==='toggle'?{...old,done:!old.done}:{...old,text:val('work'),who:$('person').value,due:val('due'),entry:$('related').value};
  if(!t.text)throw Error('Describe the task.');await change('/task',t);page='Tasks';render()
 }
 if(op==='record')return record(b);
 if(op==='attach')$('audio').click();
 if(op==='discard')setVoice(null);
 if(op==='post'&&(chatDraft.trim()||voice)){
  sending=true;
  try{
   const meta={entry:topic,text:chatDraft.trim()};
   if(voice){const prefix=new TextEncoder().encode(JSON.stringify(meta));await request('/voice',new Blob([prefix,voice]),{'X-Prefix':String(prefix.length),'Content-Type':voice.type||'audio/mp4'})}
   else await request('/message',meta);
   chatDraft='';setVoice(null);await refresh()
  }finally{sending=false}
 }
 if(op==='preset'){assistantDraft=['Check this record for contradictions. Separate established facts from assumptions.','Draft a species with habitat, population, daily food and water requirements, predators and seasonal behavior.','Break this project idea into tasks for two collaborators. Include dependencies and open questions.'][+id];$('instruction').value=assistantDraft}
 if(op==='brief'){
  const record=get(context);
  const list=state.tasks.filter(t=>!t.done&&(!record||t.entry===record.id));
  const facts=record?Object.entries(record.data).filter(([k,v])=>v&&!['links','source'].includes(k)).map(([k,v])=>k+' · '+v).join('\n'):state.items.slice(0,15).map(e=>[e.data.name,e.data.kind,planet(e)].filter(Boolean).join(' · ')).join('\n');
  const text=[state.name+(record?' / '+record.data.name:''),facts,'Open work',list.map(t=>t.who+' — '+t.text).join('\n')||'No open tasks','Next question',assistantDraft||'What needs checking?'].join('\n\n');
  show('Project brief',field('brief','Local summary · no provider contacted',text,'area')+action('briefdraft','Save as team note','primary'));
  panel.querySelector('textarea').rows=12;return
 }
 if(op==='briefdraft'){const note=val('brief');if(!note)return;if(note.length>5000)throw Error('Shorten the note to 5,000 characters.');await change('/message',{text:note,entry:context});topic=context;page='Chat';render();return}
 if(op==='copy'){
  const text=assistantDraft+(get(context)?'\nReference record:\n'+JSON.stringify(get(context).data,null,2):'');
  try{await navigator.clipboard.writeText(text);notify('Brief copied')}catch{show('Copy brief',field('brief','Select and copy',text,'area'));panel.querySelector('textarea').select()}
 }
 if(op==='paste')show('Save a reply',field('reply','Paste the assistant’s answer','','area')+action('savereply','Share draft','primary')+'<p id="progress"></p>');
 if(op==='savereply'||op==='sendai'){
  const prompt=assistantDraft.trim(),provider=selectedAI;
  if(op==='sendai'&&(!prompt||!confirm('Send this prompt'+(get(context)?' and the selected entry text':'')+' to '+provider+' using the workspace API allowance?')))return;
  const text=op==='savereply'?val('reply'):'';
  if(op==='savereply'&&!text)throw Error('Paste a reply.');
  sending=true;b.disabled=true;b.textContent='Working…';
  try{await request(op==='sendai'?'/ask':'/reply',{prompt,provider,text,entry:context});assistantDraft='';panel.close();await refresh()}finally{sending=false;b.disabled=false;b.textContent=op==='sendai'?'Send to '+provider:'Share draft'}
 }
 if(op==='draft'||op==='fromai'){
  const a=state.answers.find(x=>x.id===id);
  if(op==='draft'){edit();panel.querySelector('[name=summary]').value=a.text;panel.querySelector('[name=source]').value=a.provider+' · draft for review'}
  else task(null,a.entry,a.text)
 }
}
{setInterval(()=>{if(!document.hidden&&!panel.open&&!busy&&!sending&&!recording)refresh(true).catch(()=>{})},6000);window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})}
refresh().catch(e=>{$('stats').textContent='Could not open project';error(e)})
