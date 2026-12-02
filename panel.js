'use strict';
const $=s=>document.querySelector(s),el=Forms.element,fmt=Study.formatTime;
const send=async msg=>{const r=await chrome.runtime.sendMessage(msg);if(!r?.ok)throw Error(r?.error||'连接失败');return r.data;};
const note=text=>$('#notice').textContent=text;
let db,notesUI=null,watchUI=null,currentView='home',routeParams=new URL(location.href).searchParams;
let courseDrag=null,courseMovePending=false;
function button(text,fn,cls=''){const b=el('button',cls,text);b.type='button';b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){note(e.message);}finally{b.disabled=false;}};return b;}
function position(course,cursor){const i=course.items.find(i=>i.id===cursor?.lessonId);return i?`${i.title} · ${fmt(cursor.position)}`:'尚未设置';}
async function openCourse(course,mode){await send({type:'OPEN',courseId:course.id,mode,...(!course.reviewCursor&&mode==='review'?{lessonId:course.items[0].id,position:0}:{})});}
function renderHome(){
  if(courseDrag)return; // Playback saves must not replace the handle during a drag.
  const courses=Study.orderedCourses(db),list=$('#today-courses');list.replaceChildren();$('#course-count').textContent=`${courses.length} 门`;$('#toggle-courses').textContent=db.settings.coursesCollapsed?'全部展开':'全部收起';$('#toggle-courses').setAttribute('aria-expanded',String(!db.settings.coursesCollapsed));$('#toggle-courses').disabled=!courses.length;
  for(const c of courses){
    const card=el('article','course today-course'),title=el('h3','course-title',`《${c.nickname||c.title}》`),body=el('div','course-body'),columns=el('div','columns');
    const heading=el('div','course-heading'),handle=el('button','course-drag');handle.type='button';handle.disabled=courseMovePending;handle.title='按住拖动排序，也可按 ↑ / ↓ 调整';handle.setAttribute('aria-label',`拖动调整《${c.nickname||c.title}》顺序`);
    handle.innerHTML='<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 7h14M5 12h14M5 17h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
    handle.onpointerdown=e=>{
      if(e.button!==0||courseMovePending||courseDrag)return;e.preventDefault();
      courseDrag={id:c.id,beforeId:undefined,pointerId:e.pointerId,target:handle,x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY,moved:false,frame:0};handle.setPointerCapture?.(e.pointerId);
    };
    handle.onpointermove=e=>{
      if(!courseDrag||courseDrag.pointerId!==e.pointerId)return;e.preventDefault();courseDrag.x=e.clientX;courseDrag.y=e.clientY;
      if(Math.abs(e.clientX-courseDrag.startX)+Math.abs(e.clientY-courseDrag.startY)<4&&!courseDrag.moved)return;
      courseDrag.moved=true;card.classList.add('course-dragging');markCourseDrop();if(!courseDrag.frame)courseDrag.frame=requestAnimationFrame(scrollCourseDrag);
    };
    handle.onpointerup=e=>{if(courseDrag?.pointerId===e.pointerId)finishCourseDrag(false);};
    handle.onpointercancel=handle.onlostpointercapture=e=>{if(courseDrag?.pointerId===e.pointerId)finishCourseDrag(true);};
    handle.onkeydown=e=>{
      if(!['ArrowUp','ArrowDown'].includes(e.key)||courseMovePending)return;e.preventDefault();const ids=Study.orderedCourses(db).map(x=>x.id),index=ids.indexOf(c.id);
      if(e.key==='ArrowUp'&&index>0)saveCourseMove(c.id,ids[index-1]);
      if(e.key==='ArrowDown'&&index<ids.length-1)saveCourseMove(c.id,ids[index+2]||null);
    };
    card.dataset.courseId=c.id;body.hidden=db.settings.coursesCollapsed;heading.append(title,handle);card.append(heading,body);
    if(c.enabled)for(const [mode,label,on,cursor]of [['study','新学',c.studyEnabled,c.studyCursor],['review','复习',c.reviewEnabled,c.reviewCursor]])if(on){
      const column=el('div','entry');column.append(el('strong','column-label',label),el('div','position',position(c,cursor)));
      column.append(button('播放',async()=>{if(mode==='study'&&!cursor)throw Error('请先在课程设置中选择新学章节');await openCourse(c,mode);}));columns.append(column);
    }
    if(columns.children.length){if(columns.children.length===1)columns.classList.add('single');body.append(columns);}
    else body.append(el('p','hint',c.enabled?'仅用于备注':'课程记录已暂停'));
    const actions=el('div','actions');actions.append(button('备注',()=>navigate('notes',{courseId:c.id}),'quiet'),button('观看记录',()=>navigate('watch',{courseId:c.id}),'quiet'),button('课程设置',()=>navigate('course',{courseId:c.id}),'course-settings quiet'));body.append(actions);list.append(card);

  }
  if(!courses.length)list.append(el('p','empty','还没有课程。打开B站视频添加，或点击“添加课程”。'));
}
async function saveCourseMove(id,beforeId){
  if(courseMovePending)return;courseMovePending=true;
  try{await send({type:'MOVE_COURSE',courseId:id,beforeId});db=Study.migrate(await send({type:'GET'}));}
  catch(e){note(e.message);}finally{courseMovePending=false;renderHome();}
}
function markCourseDrop(){
  const list=$('#today-courses'),target=document.elementFromPoint?.(courseDrag.x,courseDrag.y),card=target?.closest('.today-course');for(const n of list.children)n.classList.remove('drop-before','drop-after');
  if(!target||!list.contains(target)){courseDrag.beforeId=undefined;return;}
  if(!card){courseDrag.beforeId=null;list.lastElementChild?.classList.add('drop-after');return;}
  if(card.dataset.courseId===courseDrag.id){courseDrag.beforeId=undefined;return;}
  const box=card.getBoundingClientRect(),after=courseDrag.y>=box.top+box.height/2,ids=[...list.children].map(n=>n.dataset.courseId).filter(id=>id!==courseDrag.id),index=ids.indexOf(card.dataset.courseId);
  courseDrag.beforeId=after?ids[index+1]||null:ids[index];card.classList.add(after?'drop-after':'drop-before');
}
function scrollCourseDrag(){
  if(!courseDrag)return;courseDrag.frame=0;
  const speed=courseDrag.y<64?-Math.min(18,(64-courseDrag.y)/3):courseDrag.y>innerHeight-64?Math.min(18,(courseDrag.y-innerHeight+64)/3):0;
  if(speed){window.scrollBy(0,speed);markCourseDrop();}
  courseDrag.frame=requestAnimationFrame(scrollCourseDrag);
}
function finishCourseDrag(cancelled){
  const state=courseDrag;courseDrag=null;cancelAnimationFrame(state.frame);
  if(state.target.hasPointerCapture?.(state.pointerId))state.target.releasePointerCapture(state.pointerId);
  if(cancelled||!state.moved||state.beforeId===undefined){renderHome();return;}saveCourseMove(state.id,state.beforeId);
}
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&courseDrag){e.preventDefault();finishCourseDrag(true);}});
window.addEventListener('blur',()=>{if(courseDrag)finishCourseDrag(true);});
function renderPreferences(){
  $('#fullscreen').checked=db.settings.fullscreen;$('#renumber-nodes').checked=db.settings.renumberNodes;$('#node-step').value=String(db.settings.nodeStep);
  for(const key of ['mark','back','loop'])$(`#key-${key}`).value=db.settings.keys[key];
}
function setView(view){
  currentView=view;for(const [id,name]of [['#home-view','home'],['#setup','add'],['#course-view','course'],['#notes-view','notes'],['#preferences','listening'],['#appearance-view','appearance'],['#watch-view','watch']])$(id).hidden=view!==name;
  if(view==='listening'){$('#preferences').open=true;renderPreferences();}
  if(view==='appearance')renderAppearance();
  for(const b of document.querySelectorAll('[data-view]'))b.classList.toggle('selected',b.dataset.view===view);
}
async function navigate(view,values={}){
  if(currentView==='notes'&&notesUI?.dirty&&!confirm('放弃尚未保存的备注修改？'))return;
  routeParams=new URLSearchParams({view,...values});history.replaceState(null,'',`${location.pathname}?${routeParams}`);note('');await showRoute();
}
function showCourse(id){
  const c=db.courses[id];if(!c){note('未找到课程，请从首页选择');setView('home');return;}
  setView('course');$('#course-heading').textContent=`${c.nickname} · 课程设置`;
  const built=Forms.courseForm(c,{onSave:async values=>{await send({type:'PROGRESS',courseId:c.id,values});db=Study.migrate(await send({type:'GET'}));renderHome();note('课程设置已保存');},onHistory:()=>send({type:'HISTORY',bvid:c.items[0].bvid})});
  $('#course-form').replaceChildren(built.form,button(c.enabled?'暂停课程记录':'恢复课程记录',async()=>{await send({type:'TOGGLE',courseId:c.id,enabled:!db.courses[c.id].enabled});db=Study.migrate(await send({type:'GET'}));showCourse(c.id);renderHome();},'quiet'));
}
async function addCourse(bvid,cid,page=1,position=0){
  setView('add');$('#setup-form').textContent='正在读取课程目录…';
  try{
    const known=Object.values(db.courses).find(c=>c.items.some(i=>i.bvid===bvid));if(known){await navigate('course',{courseId:known.id});return;}
    const meta=await send({type:'META',bvid}),old=db.courses[meta.id]||Object.values(db.courses).find(c=>meta.seasonId&&c.seasonId===meta.seasonId);
    if(old){await navigate('course',{courseId:old.id});return;}
    const item=meta.pages.find(i=>i.cid===cid)||meta.pages.find(i=>i.page===page)||meta.pages[0];
    const course={...meta,nickname:meta.title,reviewCount:2,studyEnabled:true,reviewEnabled:true,studyCursor:{lessonId:item.id,position:Math.min(item.duration,Math.max(0,position))}};
    const built=Forms.courseForm(course,{initialize:true,onSave:async values=>{await send({type:'ENROLL',bvid,values});db=Study.migrate(await send({type:'GET'}));await navigate('home');note('课程已添加，回到视频页即可自动记录。');},onHistory:()=>send({type:'HISTORY',bvid})});
    $('#setup-form').replaceChildren(built.form);built.loadHistory(true);
  }catch(e){$('#setup-form').replaceChildren(el('p','form-message',e.message),button('重新读取',()=>addCourse(bvid,cid,page,position),'secondary'));}
}
async function notesContext(){
  const course=db.courses[routeParams.get('courseId')],cid=routeParams.get('cid'),bvid=routeParams.get('bvid');
  let video=course?.items.find(i=>i.cid===cid&&i.bvid===bvid)||null;
  if(!video&&bvid){try{const meta=await send({type:'META',bvid});video=meta.pages.find(i=>i.cid===cid)||meta.pages.find(i=>i.page===Number(routeParams.get('page')))||meta.pages[0];}catch{note('当前视频未能识别，可以先写普通备注。');}}
  return {courseId:course?.id||null,video,position:Number(routeParams.get('position'))||0,category:routeParams.get('category')||'其他'};
}
async function showRoute(){
  db=Study.migrate(await send({type:'GET'}));Appearance.apply(document.documentElement,db.settings);renderHome();
  const legacy=routeParams.get('setup');
  if(legacy){const old=Object.values(db.courses).find(c=>c.items.some(i=>i.bvid===legacy));if(old){routeParams=new URLSearchParams({view:'course',courseId:old.id});history.replaceState(null,'',`${location.pathname}?${routeParams}`);showCourse(old.id);}else await addCourse(legacy,routeParams.get('cid'),1,Number(routeParams.get('position'))||0);return;}
  const view=routeParams.get('view')||'home';
  if(view==='course'){showCourse(routeParams.get('courseId'));return;}
  if(view==='notes'){setView('notes');notesUI=NotesUI.mount($('#notes-content'),{db,context:await notesContext(),send});return;}
  if(view==='watch'){setView('watch');watchUI=WatchUI.mount($('#watch-content'),{db,courseId:routeParams.get('courseId')||'',send});return;}
  setView(['home','add','listening','appearance'].includes(view)?view:'home');
  if(view==='add')$('#setup-form').replaceChildren();
}
for(const b of document.querySelectorAll('[data-view]'))b.onclick=()=>navigate(b.dataset.view);
$('#show-widget').onclick=async()=>{const b=$('#show-widget');b.disabled=true;try{await send({type:'SHOW_WIDGET'});note('已显示浮窗');}catch(e){note(e.message);}finally{b.disabled=false;}};
$('#toggle-courses').onclick=async()=>{const b=$('#toggle-courses');b.disabled=true;const before=db.settings.coursesCollapsed;db.settings.coursesCollapsed=!before;renderHome();try{await send({type:'SETTINGS',settings:{coursesCollapsed:!before}});}catch(e){db.settings.coursesCollapsed=before;renderHome();note(e.message);}finally{b.disabled=!Object.keys(db.courses).length;}};
$('#add-course').onclick=()=>navigate('add');$('#back-home').onclick=()=>navigate('home');$('#expand').onclick=()=>send({type:'PANEL',view:['listening','notes','appearance','watch'].includes(currentView)?currentView:undefined,courseId:routeParams.get('courseId')||undefined});
$('#refresh-history').onclick=async()=>{const b=$('#refresh-history');b.disabled=true;note('正在读取B站最近60条历史…');try{const result=await send({type:'REFRESH_WATCH_HISTORY'});db=Study.migrate(await send({type:'GET'}));renderHome();note(`已刷新：匹配 ${result.matched} 条历史，新增 ${result.added} 条观看记录。${db.settings.watchSyncMode==='auto'?`已自动更新 ${result.updated} 处进度${result.pending?`，${result.pending} 条待手动选择`:''}。`:'当前为手动更新，可在观看记录开启自动更新。'}`);}catch(e){note(e.message);}finally{b.disabled=false;}};
$('#url-form').onsubmit=async e=>{e.preventDefault();try{const url=new URL($('#video-url').value),bvid=url.pathname.match(/\/video\/(BV\w+)/)?.[1];if(!bvid||url.hostname!=='www.bilibili.com')throw Error('请输入包含BV编号的B站视频网址');await addCourse(bvid,null,Number(url.searchParams.get('p'))||1,Number(url.searchParams.get('t'))||0);}catch(error){$('#setup-form').textContent=error.message;}};

function settingsDirty(){const f=$('#settings-feedback');f.textContent='有未保存的修改';f.className='';$('#save-settings').textContent='保存听力设置';}
const displayFields=['theme','fontFamily','fontSize','fullscreenFontSize'];
function displayValues(){return Object.fromEntries(displayFields.map(k=>[k,k.endsWith('Size')?Number($(`#display-${k}`).value):$(`#display-${k}`).value]));}
function renderAppearance(){for(const k of displayFields)$(`#display-${k}`).value=String(db.settings[k]);$('#display-feedback').textContent='';$('#save-display').textContent='保存显示设置';}
function previewAppearance(){Appearance.apply(document.documentElement,{...db.settings,...displayValues()});$('#display-feedback').textContent='预览中，尚未保存';$('#save-display').textContent='保存显示设置';}
for(const k of displayFields)$(`#display-${k}`).onchange=previewAppearance;
Appearance.watch(()=>{if(db)Appearance.apply(document.documentElement,currentView==='appearance'?{...db.settings,...displayValues()}:db.settings);});
$('#save-display').onclick=async()=>{
  const b=$('#save-display'),feedback=$('#display-feedback'),values=displayValues();b.disabled=true;feedback.textContent='正在保存…';
  try{await send({type:'SETTINGS',settings:values});db.settings={...db.settings,...values};Appearance.apply(document.documentElement,db.settings);b.textContent='已保存 ✓';feedback.textContent='已保存，视频悬窗同步生效';}
  catch(e){feedback.textContent=e.message;}finally{b.disabled=false;}
};
for(const action of ['mark','back','loop'])$(`#key-${action}`).onkeydown=e=>{e.preventDefault();e.stopPropagation();const key=Listening.keyOf(e);if(key){$(`#key-${action}`).value=key;settingsDirty();}};
for(const id of ['#fullscreen','#renumber-nodes','#node-step'])$(id).addEventListener('change',settingsDirty);
$('#save-settings').onclick=async()=>{
  const b=$('#save-settings'),feedback=$('#settings-feedback');b.disabled=true;b.textContent='正在保存…';feedback.textContent='';
  try{const settings={...db.settings,fullscreen:$('#fullscreen').checked,renumberNodes:$('#renumber-nodes').checked,nodeStep:Number($('#node-step').value),keys:Object.fromEntries(['mark','back','loop'].map(k=>[k,$(`#key-${k}`).value]))};Study.validateSettings(settings);await send({type:'SETTINGS',settings:{fullscreen:settings.fullscreen,renumberNodes:settings.renumberNodes,nodeStep:settings.nodeStep,keys:settings.keys}});db.settings=settings;b.textContent='已保存 ✓';feedback.textContent=`已保存 ${new Date().toLocaleTimeString('zh-CN',{hour12:false})}，在视频页生效`;feedback.className='success';if($('#player-nodes').children.length)player().catch(()=>{});}
  catch(e){b.textContent='重试保存';feedback.textContent=e.message;feedback.className='error';}finally{b.disabled=false;}
};
async function player(action='status',nodeId,extra={}){
  const status=await send({type:'CONTROL',action,nodeId,...extra});
  $('#player-status').textContent=`当前控制：${status.title} · ${Listening.formatTime(status.position)}${status.loop?' · 循环已开启':''}`;
  $('#player-nodes').replaceChildren();
  for(const node of status.nodes){
    const row=el('div','panel-node'),time=el('input');time.value=Listening.formatTime(node.time);time.setAttribute('aria-label','节点时间');
    const step=db.settings.nodeStep;
    row.append(button(`${Listening.formatTime(node.time)} ${node.title}`,()=>player('jump',node.id),'secondary'),button(`−${step}秒`,()=>player('adjust',node.id,{delta:-step}),'quiet'),button(`+${step}秒`,()=>player('adjust',node.id,{delta:step}),'quiet'),time,button('保存时间',()=>player('time',node.id,{time:Study.parseTime(time.value)}),'quiet'));$('#player-nodes').append(row);
  }
}
for(const action of ['mark','back','loop'])$(`#player-${action}`).onclick=async()=>{try{await player(action);}catch(e){note(e.message);}};
$('#player-refresh').onclick=async()=>{try{await player();}catch(e){note(e.message);}};
$('#export').onclick=async()=>{try{const data=await send({type:'GET'}),url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'})),a=el('a');a.href=url;a.download=`拾课备份-${new Date().toISOString().slice(0,10)}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);}catch(e){note(e.message);}};
$('#import').onclick=()=>$('#file').click();
$('#file').onchange=async()=>{try{const f=$('#file').files[0];if(!f)return;if(f.size>30*1024*1024)throw Error('备份文件过大');const imported=Study.validate(JSON.parse(await f.text()));if(!confirm('恢复会覆盖当前记录和节点。建议先导出备份。确定恢复？'))return;await send({type:'IMPORT',db:imported});await showRoute();note('已恢复备份');}catch(e){note(`恢复失败：${e.message}`);}finally{$('#file').value='';}};
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area!=='local'||!changes.db?.newValue)return;
  db=Study.migrate(changes.db.newValue);
  Appearance.apply(document.documentElement,currentView==='appearance'?{...db.settings,...displayValues()}:db.settings);
  if(currentView==='home')renderHome();
  if(currentView==='notes')notesUI?.update(db);
  if(currentView==='watch')watchUI?.update(db);
});
showRoute().catch(e=>note(e.message));
