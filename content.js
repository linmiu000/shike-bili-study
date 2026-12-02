(() => {
  'use strict';
  if(document.getElementById('bili-study-widget'))return;
  const send=async msg=>{let r;try{r=await chrome.runtime.sendMessage(msg);}catch(e){throw Error(/Extension context invalidated/i.test(e.message)?'插件已更新，请刷新B站页面后再试':e.message);}if(!r?.ok)throw Error(r?.error||'插件已更新，请刷新视频页');return r.data;};
  const fmt=Study.formatTime;
  let meta=null,item=null,course=null,settings=Study.defaults(),nodes=[],probe=null,route='',loading=false,lastState=0,retryAt=0;
  let flags=[],identityError='';
  let video=null,previous=null,buffer=null,lastSave=0,savedAt=0,expanded=false,loop=null,rewindFrontier=-1,backChain=null,requestedMode='auto',nodeSignature='',messageUntil=0;
  let dragging=null,resizing=null,ignoreClickUntil=0,fullscreenHidden=false,forceFullscreen=false,lastClockRender=0;
  const openEditors=new Set(),precise=Listening.formatTime;
  let actions=Promise.resolve();
  let visit=null;
  let widgetView='menu',noteContext=null,inlineNotes=[],inlineSignature='';
  const host=document.createElement('div');host.id='bili-study-widget';
  host.style.cssText='position:fixed;right:20px;bottom:28px;z-index:2147483646;font-size:14px;';
  const shadow=host.attachShadow({mode:'open'});
  shadow.innerHTML=WidgetView.html;
  document.documentElement.append(host);
  globalThis.WidgetGuard?.attach(host);
  for(const type of ['keydown','keypress','keyup'])shadow.addEventListener(type,e=>e.stopPropagation());
  const $=s=>shadow.querySelector(s);
  const notice=text=>{$('#notice').textContent=text;messageUntil=Date.now()+6000;};
  function run(fn){actions=actions.catch(()=>{}).then(fn).catch(e=>{notice(e.message);expanded=true;render();});return actions;}
  const currentItem=cursor=>course?.items.find(i=>i.id===cursor?.lessonId);
  function cursorLabel(cursor){const i=currentItem(cursor);return i?`${i.title} · ${fmt(cursor.position)}`:'尚未设置';}
  function progressButton(id,label,cursor){
    const target=$(id),text=cursorLabel(cursor);if(target.dataset.progress===text)return;target.dataset.progress=text;
    const title=document.createElement('strong'),position=document.createElement('span');title.textContent=label;position.textContent=text;target.replaceChildren(title,position);
  }
  function render(){
    if(!host.isConnected)document.documentElement.append(host);
    const videoPage=/\/video\/BV\w+/.test(location.pathname);
    Appearance.apply(host,settings,{widget:true,fullscreen:!!document.fullscreenElement});
    $('section').classList.toggle('collapsed',!expanded);
    $('section').classList.toggle('pending',!item);
    $('section').classList.toggle('menu-view',widgetView==='menu');
    $('#expand').textContent='拾课';
    $('#expand').title=`${course?.nickname||meta?.title||'拾课'} · 点击展开，拖动可移动`;
    $('#widget-name').textContent=widgetView==='course'?`《${course?.nickname||meta?.title||'课程'}》`:{menu:'拾课',listening:'听力',notes:'备注'}[widgetView];
    $('#widget-menu').hidden=widgetView!=='menu';
    for(const view of ['course','listening','notes'])$(`#${view}-view`).hidden=widgetView!==view;
    $('#widget-back').hidden=widgetView==='menu';$('#keys').hidden=widgetView!=='listening';
    $('#edit').hidden=!course;
    progressButton('#study','新学',course?.studyCursor);
    progressButton('#review','复习',course?.reviewCursor);
    $('#track').hidden=!!course;$('#track').disabled=!videoPage;$('#track').textContent=videoPage?'添加课程':'打开视频后添加课程';
    $('#retry').hidden=!identityError;
    $('#study').hidden=course?.studyEnabled===false;$('#review').hidden=course?.reviewEnabled===false;
    $('.progress').hidden=!course||!course.studyEnabled&&!course.reviewEnabled;
    $('#recording').hidden=!course?.enabled||!course.studyEnabled&&!course.reviewEnabled;
    $('#mode option[value="study"]').disabled=course?.studyEnabled===false;$('#mode option[value="review"]').disabled=course?.reviewEnabled===false;
    $('#recording-label').textContent='记录方式';
    for(const [id,category]of [['#flag-relisten','待回听'],['#flag-knowledge','知识点']]){$(id).disabled=!item;$(id).classList.toggle('active',flags.includes(category));}
    $('#fullscreen').checked=settings.fullscreen;
    for(const action of ['mark','back','loop'])$(`#${action} kbd`).textContent=settings.keys[action];
    for(const action of ['mark','back','loop'])$(`#${action}`).disabled=!item;
    $('#loop').classList.toggle('active',!!loop);
    $('#loop-status').textContent=loop?`${loop.inside?'循环':'待进入'} ${precise(loop.start.time)} → ${precise(loop.end.time)}`:'';
    if(Date.now()>messageUntil)$('#notice').textContent='';
    $('#hide-full').hidden=!document.fullscreenElement;
    host.hidden=!!document.fullscreenElement&&(fullscreenHidden||!settings.fullscreen&&!forceFullscreen);
    paintInlineNotes();
    layout();
  }
  const viewportKey=()=>document.fullscreenElement?'full':'normal';
  function layout(){
    if(dragging||resizing||host.hidden)return;
    const shell=$('section'),size=expanded&&settings.widgetSizes?.[viewportKey()];
    shell.classList.toggle('sized',!!size);
    if(size){const fit=WidgetLayout.fit(size,innerWidth,innerHeight);shell.style.width=`${fit.width}px`;shell.style.height=`${fit.height}px`;shell.style.setProperty('--widget-height',`${fit.height}px`);}
    else{shell.style.removeProperty('width');shell.style.removeProperty('height');shell.style.removeProperty('--widget-height');}
    const box=shell.getBoundingClientRect(),margin=12;
    const pos=settings.widgetPositions?.[viewportKey()]||{x:1,y:.38};
    host.style.right='auto';host.style.bottom='auto';
    host.style.left=`${margin+Math.max(0,innerWidth-2*margin-box.width)*pos.x}px`;
    host.style.top=`${margin+Math.max(0,innerHeight-2*margin-box.height)*pos.y}px`;
  }
  function startDrag(e){
    if(resizing||e.button!==0||e.target.closest('button,input,select')&&e.target.id!=='expand')return;
    const box=host.getBoundingClientRect();dragging={pointerId:e.pointerId,x:e.clientX,y:e.clientY,left:box.left,top:box.top,moved:false,target:e.currentTarget};
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function moveDrag(e){
    if(!dragging||e.pointerId!==dragging.pointerId)return;
    const dx=e.clientX-dragging.x,dy=e.clientY-dragging.y;
    if(Math.abs(dx)+Math.abs(dy)>4)dragging.moved=true;
    if(!dragging.moved)return;
    e.preventDefault();$('section').classList.add('dragging');
    const box=$('section').getBoundingClientRect();
    host.style.left=`${Math.max(12,Math.min(innerWidth-box.width-12,dragging.left+dx))}px`;
    host.style.top=`${Math.max(12,Math.min(innerHeight-box.height-12,dragging.top+dy))}px`;
  }
  function endDrag(e){
    if(!dragging||e.pointerId!==dragging.pointerId)return;
    const moved=dragging.moved;dragging=null;$('section').classList.remove('dragging');
    if(!moved)return;
    ignoreClickUntil=performance.now()+350;
    const box=host.getBoundingClientRect(),x=(box.left-12)/Math.max(1,innerWidth-box.width-24),y=(box.top-12)/Math.max(1,innerHeight-box.height-24);
    const position={x:Math.max(0,Math.min(1,x)),y:Math.max(0,Math.min(1,y))};
    settings.widgetPositions={...settings.widgetPositions,[viewportKey()]:position};
    run(()=>send({type:'SETTINGS',settings:{widgetPositions:{[viewportKey()]:position}}}));
  }
  for(const target of [$('#drag-handle'),$('#expand')]){target.addEventListener('pointerdown',startDrag);target.addEventListener('pointermove',moveDrag);target.addEventListener('pointerup',endDrag);target.addEventListener('pointercancel',endDrag);}
  function paintResize(rect){
    const shell=$('section');shell.classList.add('sized');shell.style.width=`${rect.width}px`;shell.style.height=`${rect.height}px`;shell.style.setProperty('--widget-height',`${rect.height}px`);
    host.style.right='auto';host.style.bottom='auto';host.style.left=`${rect.left}px`;host.style.top=`${rect.top}px`;
  }
  function stopResize(cancelled=false){
    if(!resizing)return;
    const state=resizing;resizing=null;$('section').classList.remove('resizing');
    if(state.target.hasPointerCapture?.(state.pointerId))state.target.releasePointerCapture(state.pointerId);
    if(cancelled||!state.moved){layout();return;}
    const size={width:Math.round(state.rect.width),height:Math.round(state.rect.height)},position=WidgetLayout.position(state.rect,innerWidth,innerHeight);
    settings.widgetSizes={...settings.widgetSizes,[state.key]:size};settings.widgetPositions={...settings.widgetPositions,[state.key]:position};
    run(()=>send({type:'SETTINGS',settings:{widgetSizes:{[state.key]:size},widgetPositions:{[state.key]:position}}}));
  }
  for(const edge of ['n','e','s','w','nw','ne','sw','se']){
    const handle=document.createElement('span');handle.className=`resize-edge resize-${edge}`;handle.dataset.edge=edge;handle.title='拖动调整浮窗大小';handle.setAttribute('aria-hidden','true');$('section').append(handle);
    handle.addEventListener('pointerdown',e=>{
      if(e.button!==0||!expanded||dragging)return;
      e.preventDefault();e.stopPropagation();const box=$('section').getBoundingClientRect();
      resizing={pointerId:e.pointerId,x:e.clientX,y:e.clientY,key:viewportKey(),start:{left:box.left,top:box.top,width:box.width,height:box.height},rect:null,moved:false,edge,target:handle};
      handle.setPointerCapture?.(e.pointerId);$('section').classList.add('resizing');
    });
    handle.addEventListener('pointermove',e=>{
      if(!resizing||resizing.pointerId!==e.pointerId)return;e.preventDefault();
      const dx=e.clientX-resizing.x,dy=e.clientY-resizing.y;if(Math.abs(dx)+Math.abs(dy)<2&&!resizing.moved)return;
      resizing.moved=true;resizing.rect=WidgetLayout.resize(resizing.start,resizing.edge,dx,dy,innerWidth,innerHeight);paintResize(resizing.rect);
    });
    handle.addEventListener('pointerup',e=>{if(resizing?.pointerId===e.pointerId)stopResize();});
    for(const type of ['pointercancel','lostpointercapture'])handle.addEventListener(type,e=>{if(resizing?.pointerId===e.pointerId)stopResize(true);});
  }
  window.addEventListener('resize',()=>{stopResize(true);layout();});
  shadow.addEventListener('click',e=>{if(performance.now()<ignoreClickUntil){e.preventDefault();e.stopImmediatePropagation();}},true);
  window.addEventListener('resize',layout);
  function renderNodes(force=false){
    const signature=JSON.stringify(nodes);if(!force&&signature===nodeSignature)return;nodeSignature=signature;
    if(loop){
      const start=nodes.find(n=>n.id===loop.start.id),end=nodes.find(n=>n.id===loop.end.id);
      if(!start||!end||end.time-start.time<=.2)loop=null;
      else{const changed=start.time!==loop.start.time||end.time!==loop.end.time;loop.start=start;loop.end=end;if(changed)Listening.seekLoop(loop,video?.currentTime||0);}
    }
    const a=$('#start').value,b=$('#end').value;
    $('#nodes').replaceChildren();$('#start').replaceChildren();$('#end').replaceChildren();
    for(const select of [$('#start'),$('#end')]){const o=document.createElement('option');o.value='';o.textContent='自动选择';select.append(o);}
    for(const n of Listening.sorted(nodes)){
      for(const select of [$('#start'),$('#end')]){const o=document.createElement('option');o.value=n.id;o.textContent=`${precise(n.time)} ${n.title}`;select.append(o);}
      const row=document.createElement('div');row.className='node';
      const main=document.createElement('div');main.className='node-main';
      const jump=document.createElement('button');jump.className='node-time';jump.textContent=precise(n.time);jump.title='定位到此精确时间；暂停时保持暂停';jump.onclick=()=>run(()=>jumpTo(n.time));
      const title=document.createElement('input');title.className='node-title';title.value=n.title;title.maxLength=100;title.setAttribute('aria-label','节点标题');title.title=n.autoName?'自动名称；修改后不再自动编号':'自命名，不参与自动编号';
      title.onchange=()=>run(async()=>{nodes=await send({type:'NODE',action:'rename',lessonId:item.id,id:n.id,title:title.value});renderNodes();});
      title.onkeydown=e=>{if(e.key==='Enter')title.blur();};
      const del=document.createElement('button');del.textContent='×';del.title='删除节点';del.onclick=()=>run(async()=>{nodes=await send({type:'NODE',action:'delete',lessonId:item.id,id:n.id});openEditors.delete(n.id);renderNodes();render();});
      const edit=document.createElement('button');edit.textContent='调';edit.title='微调或手动填写时间';
      const editor=document.createElement('div');editor.className='node-editor';editor.hidden=!openEditors.has(n.id);
      const time=document.createElement('input');time.value=precise(n.time);time.setAttribute('aria-label','节点精确时间');time.inputMode='decimal';
      const label=document.createElement('label');label.append(document.createTextNode('时间'),time);
      const adjust=document.createElement('div');adjust.className='adjust';
      for(const sign of [-1,1]){const b=document.createElement('button');b.textContent=`${sign<0?'−':'+'}${settings.nodeStep}秒`;b.onclick=()=>run(()=>editNode(n.id,'adjust',sign*settings.nodeStep));adjust.append(b);}
      const save=document.createElement('button');save.textContent='保存时间';save.onclick=()=>{const text=time.value;run(()=>editNode(n.id,'time',Study.parseTime(text)));};
      time.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();save.click();}};
      adjust.append(save);editor.append(label,adjust);
      edit.onclick=()=>{editor.hidden=!editor.hidden;editor.hidden?openEditors.delete(n.id):openEditors.add(n.id);layout();};
      main.append(jump,title,edit,del);row.append(main,editor);$('#nodes').append(row);
    }
    $('#start').value=nodes.some(n=>n.id===a)?a:'';$('#end').value=nodes.some(n=>n.id===b)?b:'';
    if(!nodes.length){const hint=document.createElement('small');hint.className='hint';hint.textContent='标记两个节点可循环播放';$('#nodes').append(hint);}
    layout();
  }
  async function editNode(id,action,value){
    const lessonId=item.id;
    const result=await send({type:'NODE',lessonId,id,action,duration:video?.duration||item.duration,...(action==='adjust'?{delta:value}:{time:value})});
    if(item?.id!==lessonId)return;
    nodes=result;renderNodes();const node=nodes.find(n=>n.id===id);
    if(node){await jumpTo(node.time);notice(`节点已保存：${precise(node.time)}`);}render();
  }
  async function flush(){
    if(!buffer?.ranges.length)return;
    const pending=buffer;buffer=null;
    try{await send({type:'RECORD',event:pending});lastSave=Date.now();savedAt=lastSave;}
    catch(e){if(!buffer)buffer=pending;else if(buffer.lessonId===pending.lessonId&&buffer.sessionId===pending.sessionId&&buffer.protectCursor===pending.protectCursor)buffer.ranges.unshift(...pending.ranges);else notice('有片段未保存，请保持页面打开后重试');throw e;}
  }
  async function jumpTo(time,{play=video&&!video.paused}={}){
    if(!video||!item)throw Error('请先打开视频');
    await flush();rewindFrontier=Math.max(rewindFrontier,video.currentTime);previous=null;
    const target=Math.min(time,video.duration||item.duration);
    Listening.seekLoop(loop,target);video.currentTime=target;
    if(play)await video.play().catch(()=>{});render();
  }
  const captureMark=()=>video&&item?{lessonId:item.id,time:video.currentTime,duration:video.duration||item.duration}:null;
  async function mark(snapshot){
    if(!snapshot)throw Error('请先打开视频');
    const result=await send({type:'NODE',action:'add',...snapshot});
    if(snapshot.lessonId!==item?.id)return;
    nodes=result;renderNodes();notice(`已标记 ${precise(snapshot.time)}`);render();
  }
  async function back(){
    const chain=backChain&&performance.now()-backChain.at<2200?backChain.time:null;
    const n=Listening.previous(nodes,video?.currentTime||0,chain);
    if(!n)throw Error('前面没有节点了');
    backChain={time:n.time,at:performance.now()};await jumpTo(n.time);
  }
  async function toggleLoop(){
    if(loop){loop=null;render();return;}
    if(!video)throw Error('请先打开视频');
    const a=$('#start').value,b=$('#end').value;
    if((a||b)&&(!a||!b||a===b))throw Error('请选择两个不同的起止节点，或都选自动');
    if(a&&b&&nodes.find(n=>n.id===b)?.time<=nodes.find(n=>n.id===a)?.time)throw Error('终点必须在起点之后');
    const selected=Listening.segment(nodes,video.currentTime,a,b);
    if(!selected)throw Error('请先标记至少两个节点');
    if(a&&b&&selected.start.id!==a)throw Error('终点必须在起点之后');
    await flush();rewindFrontier=Math.max(rewindFrontier,video.currentTime);loop={...selected,inside:true,lastTime:selected.start.time};previous=null;
    video.currentTime=loop.start.time;await video.play().catch(()=>{});render();
  }
  async function setup(){const bvid=item?.bvid||location.pathname.match(/\/video\/(BV\w+)/)?.[1];if(!bvid)return;await flush();await send({type:'SETUP',bvid,cid:item?.cid,courseId:course?.id,position:video?.currentTime||0});}
  $('#expand').onclick=()=>{expanded=true;render();};
  $('#widget-back').onclick=()=>{widgetView='menu';render();};
  $('#nav-course').onclick=()=>{widgetView='course';render();};
  $('#nav-listening').onclick=()=>{widgetView='listening';render();};
  $('#open-full-page').onclick=()=>run(()=>send({type:'PANEL'}));
  $('#collapse').onclick=()=>{expanded=false;render();};
  $('#hide-full').onclick=()=>{fullscreenHidden=true;render();};
  $('#track').onclick=()=>run(setup);$('#edit').onclick=()=>run(()=>course?send({type:'PANEL',view:'course',courseId:course.id}):send({type:'PANEL'}));
  $('#retry').onclick=()=>{retryAt=0;route='';identityError='';tick();};
  function paintInlineNotes(){
    const relevant=inlineNotes.filter(n=>!n.deletedAt&&!n.done&&(course?n.courseId===course.id||course.items.some(i=>i.id===n.video?.id):item&&n.video?.id===item.id)).sort((a,b)=>(b.updatedAt||b.createdAt)-(a.updatedAt||a.createdAt)).slice(0,12);
    const signature=JSON.stringify(relevant);if(signature===inlineSignature)return;inlineSignature=signature;
    $('#inline-list').replaceChildren();
    if(!relevant.length){const empty=document.createElement('p');empty.className='hint';empty.textContent='还没有备注';$('#inline-list').append(empty);}
    for(const n of relevant){
      const row=document.createElement('article');row.className='inline-note';
      const category=document.createElement('small');category.textContent=n.category;
      const text=document.createElement('p');text.textContent=n.text;row.append(category,text);
      if(n.video){const jump=document.createElement('button');jump.textContent=`${n.video.title} · ${precise(n.position)}`;jump.onclick=()=>run(()=>n.video.id===item?.id?jumpTo(n.position):send({type:'OPEN_NOTE',id:n.id}));row.append(jump);}
      $('#inline-list').append(row);
    }
    layout();
  }
  $('#open-notes').onclick=()=>{widgetView='notes';render();run(async()=>{const db=await send({type:'GET'});inlineNotes=db.notes||[];paintInlineNotes();});};
  $('#all-notes').onclick=()=>run(()=>send({type:'PANEL',view:'notes',courseId:course?.id}));
  $('#inline-new').onclick=()=>{
    if(!noteContext){noteContext={video:item?{...item}:null,position:video?.currentTime||0,courseId:course?.id||null};$('#inline-context').textContent=noteContext.video?`${noteContext.video.title} · ${precise(noteContext.position)}`:'独立备注';$('#inline-link').checked=!!noteContext.video;}
    $('#inline-form').hidden=false;$('#inline-new').hidden=true;$('#inline-text').focus();layout();
  };
  $('#inline-fold').onclick=()=>{$('#inline-form').hidden=true;$('#inline-new').hidden=false;layout();};
  $('#inline-form').onsubmit=e=>{
    e.preventDefault();if($('#inline-save').disabled)return;
    const context=noteContext||{video:null,position:0,courseId:null},related=$('#inline-link').checked?context.video:null;
    const snapshot={type:'NOTE',action:'save',text:$('#inline-text').value,category:$('#inline-category').value||'其他',courseId:context.courseId,video:related,position:related?context.position:0};
    const controls=['#inline-save','#inline-text','#inline-category','#inline-link'];for(const id of controls)$(id).disabled=true;
    run(async()=>{try{await send(snapshot);$('#inline-text').value='';noteContext=null;$('#inline-form').hidden=true;$('#inline-new').hidden=false;notice('备注已保存');render();}finally{for(const id of controls)$(id).disabled=false;}});
  };
  for(const [id,category]of [['#flag-relisten','待回听'],['#flag-knowledge','知识点']])$(id).onclick=()=>{
    const snapshot=item?{video:{...item},position:video?.currentTime||0,courseId:course?.id,category}:null;
    run(async()=>{if(!snapshot)throw Error('正在识别当前章节');const result=await send({type:'NOTE',action:'flag',...snapshot});notice(result.done?'已取消章节标记':'已标记，可在备注里查看');});
  };
  $('#mark').onclick=()=>{const snapshot=captureMark();run(()=>mark(snapshot));};$('#back').onclick=()=>run(back);$('#loop').onclick=()=>run(toggleLoop);
  $('#start').onchange=$('#end').onchange=()=>{loop=null;render();};
  $('#keys').onclick=()=>run(()=>send({type:'PANEL',view:'listening'}));
  $('#fullscreen').onchange=()=>run(async()=>{settings.fullscreen=$('#fullscreen').checked;await send({type:'SETTINGS',settings:{fullscreen:settings.fullscreen}});render();});
  $('#mode').onchange=()=>run(async()=>{await flush();requestedMode=$('#mode').value;await send({type:'MODE',courseId:course.id,mode:requestedMode});notice('已切换本标签页的记录方式');});
  for(const [id,mode] of [['#study','study'],['#review','review']])$(id).onclick=()=>run(async()=>{await flush();if(!course?.[`${mode}Cursor`]&&mode==='study')throw Error('先在课程设置中填写这个断点');await send({type:'OPEN',courseId:course.id,mode,...(!course.reviewCursor&&mode==='review'?{lessonId:course.items[0].id,position:0}:{})});});
  window.addEventListener('message',e=>{
    if(e.source!==window||e.origin!==location.origin||e.data?.source!=='bili-study-player-v2'||!/^\d+$/.test(e.data.cid))return;
    probe={cid:e.data.cid,bvid:e.data.bvid,at:Date.now()};
  });
  document.addEventListener('keydown',e=>{
    const path=e.composedPath(),target=path[0];
    if(!item||document.hidden||e.repeat||path.some(n=>n?.isContentEditable)||['INPUT','TEXTAREA','SELECT'].includes(target?.tagName))return;
    const key=Listening.keyOf(e),action=Object.keys(settings.keys).find(k=>settings.keys[k]===key);if(!action)return;
    e.preventDefault();e.stopImmediatePropagation();
    const snapshot=action==='mark'?captureMark():null;run(action==='mark'?()=>mark(snapshot):{back,loop:toggleLoop}[action]);
  },true);
  document.addEventListener('fullscreenchange',()=>{
    stopResize(true);
    const target=document.fullscreenElement;
    if(!target){fullscreenHidden=false;forceFullscreen=false;}
    if(target&&target.tagName!=='VIDEO')target.append(host);else document.documentElement.append(host);
    render();
  });
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area==='local'&&changes.wordHistory)wordUI.setHistory((changes.wordHistory.newValue||[]).map(r=>r.query));
    if(area!=='local'||!changes.db?.newValue)return;
    const db=Study.migrate(changes.db.newValue),stepChanged=settings.nodeStep!==db.settings.nodeStep;settings=db.settings;inlineNotes=db.notes;paintInlineNotes();
    if(meta&&item){course=db.courses[course?.id||meta.id]||Object.values(db.courses).find(c=>c.items.some(i=>i.id===item.id))||null;nodes=db.nodes[item.id]||[];flags=db.notes.filter(n=>n.kind==='flag'&&!n.done&&!n.deletedAt&&n.video?.id===item.id).map(n=>n.category);savedAt=course?.current?.at||savedAt;renderNodes(stepChanged);}render();
  });
  function bindVideo(next){
    if(video===next)return;
    if(video){video.removeEventListener('pause',saveOnPause);video.removeEventListener('ended',saveOnPause);video.removeEventListener('timeupdate',checkLoop);video.removeEventListener('seeking',onSeek);video.removeEventListener('seeked',onSeeked);}
    video=next;previous=null;
    if(video){video.addEventListener('pause',saveOnPause);video.addEventListener('ended',saveOnPause);video.addEventListener('timeupdate',checkLoop);video.addEventListener('seeking',onSeek);video.addEventListener('seeked',onSeeked);}
  }
  function saveOnPause(){flush().catch(e=>notice(e.message));}
  function onSeek(){previous=null;Listening.seekLoop(loop,video.currentTime);flush().catch(e=>notice(e.message));render();}
  function onSeeked(){previous=null;Listening.seekLoop(loop,video.currentTime);render();}
  function checkLoop(){
    if(loop&&video&&!video.seeking&&Listening.stepLoop(loop,video.currentTime)){previous=null;video.currentTime=loop.start.time;video.play().catch(()=>{});}
    if(performance.now()-lastClockRender>80){lastClockRender=performance.now();render();}
  }
  chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
    if(msg.type==='SHOW_WIDGET'){
      if(document.fullscreenElement?.tagName==='VIDEO'){reply({ok:false,error:'系统原生视频全屏无法叠加浮窗，请退出全屏后重试'});return;}
      expanded=true;fullscreenHidden=false;forceFullscreen=!!document.fullscreenElement;render();reply({ok:true,data:true});return;
    }
    if(msg.type!=='PLAYER_ACTION')return;
    const snapshot=msg.action==='mark'?captureMark():null;
    actions=actions.catch(()=>{}).then(async()=>{
      if(!item||!video)throw Error('这个标签页没有可控制的视频');
      if(msg.action==='mark')await mark(snapshot);
      else if(msg.action==='back')await back();
      else if(msg.action==='loop')await toggleLoop();
      else if(msg.action==='jump'){const n=nodes.find(n=>n.id===msg.nodeId);if(!n)throw Error('未找到节点');await jumpTo(n.time);}
      else if(msg.action==='adjust')await editNode(msg.nodeId,'adjust',msg.delta);
      else if(msg.action==='time')await editNode(msg.nodeId,'time',msg.time);
      else if(msg.action!=='status')throw Error('未知播放器操作');
      return {title:`${course?.nickname||meta.title} / ${item.title}`,position:video.currentTime,nodes,loop:!!loop};
    });
    actions.then(data=>reply({ok:true,data}),e=>reply({ok:false,error:e.message}));return true;
  });
  async function tick(){
    if(loading)return;loading=true;
    try{
      const url=new URL(location.href),bvid=url.pathname.match(/\/video\/(BV\w+)/)?.[1];
      if(!bvid){
        await flush();if(route)widgetView='menu';
        item=null;meta=null;course=null;route='';nodes=[];flags=[];identityError='';visit=null;rewindFrontier=-1;backChain=null;bindVideo(null);loop=null;
        if(Date.now()-lastState>15000){const state=await send({type:'STATE'});settings=state.settings;lastState=Date.now();}
        renderNodes();render();return;
      }
      const fresh=probe&&Date.now()-probe.at<2500?probe:null;
      if(fresh?.bvid&&fresh.bvid!==bvid){previous=null;return;}
      const page=Number(url.searchParams.get('p')||1),cid=fresh?.cid||null,key=`${bvid}:${page}:${cid||''}`;
      if(key!==route){
        if(Date.now()<retryAt)return;
        await flush();
        if(item&&(item.bvid!==bvid||cid&&item.cid!==cid||!cid&&item.page!==page)){visit=null;item=null;course=null;meta=null;nodes=[];flags=[];previous=null;loop=null;rewindFrontier=-1;backChain=null;renderNodes();}
        identityError='';render();
        const result=await send({type:'RESOLVE',bvid,page,cid});
        if(location.href!==url.href)return;
        if(result.item.id!==item?.id){visit=null;previous=null;loop=null;rewindFrontier=-1;backChain=null;}
        ({meta,item,course,settings,nodes}=result);flags=result.flags||[];requestedMode=result.mode||'auto';$('#mode').value=requestedMode;savedAt=result.savedAt||0;route=key;nodeSignature='';renderNodes();render();
      }
      const next=document.querySelector('.bpx-player-video-wrap video, .bilibili-player-video video')||document.querySelector('video');bindVideo(next);
      if(!video||!item){render();return;}
      const now=performance.now(),position=video.currentTime,duration=video.duration;
      if(rewindFrontier>=0&&!loop&&position>rewindFrontier+.2)rewindFrontier=-1;
      const protect=!!loop?.inside||rewindFrontier>=0;
      if(course?.enabled&&(course.studyEnabled||course.reviewEnabled)&&previous&&previous.itemId===item.id&&!video.paused&&!video.seeking&&!previous.paused&&Number.isFinite(duration)){
        const delta=position-previous.position,elapsed=(now-previous.time)/1000;
        if(elapsed>0&&elapsed<4&&delta>0&&delta<=elapsed*Math.max(video.playbackRate,previous.rate)+.6){
          const at=Date.now(),key=`${course.id}|${item.id}|${requestedMode}|${new Date(at).toDateString()}`;
          if(!visit||visit.key!==key||at-visit.lastAt>300000){
            if(buffer)await flush();
            visit={key,id:crypto.randomUUID(),startedAt:at-Math.round(elapsed*1000),startPosition:previous.position,total:0,lastAt:at};
          }
          if(buffer&&buffer.protectCursor!==protect)await flush();
          visit.total+=delta;visit.lastAt=at;
          buffer ||= {courseId:course.id,lessonId:item.id,ranges:[],duration,position,protectCursor:protect,sessionId:visit.id,startedAt:visit.startedAt,startPosition:visit.startPosition};
          buffer.ranges.push([previous.position,position]);buffer.position=position;buffer.endedAt=at;buffer.playedTotal=visit.total;
        }
      }
      previous={itemId:item.id,time:now,position,paused:video.paused,rate:video.playbackRate};
      checkLoop();
      if(Date.now()-lastSave>=5000)await flush();
      if(Date.now()-lastState>15000){const state=await send({type:'STATE',courseId:course?.id,lessonId:item.id});course=state.course;const stepChanged=settings.nodeStep!==state.settings.nodeStep;settings=state.settings;nodes=state.nodes;flags=state.flags||[];renderNodes(stepChanged);lastState=Date.now();}
      render();
    }catch(e){identityError=e.message;notice(e.message);expanded=true;render();retryAt=Date.now()+10000;}
    finally{loading=false;}
  }
  const wordUI=WordUI.mount($('#dictionary'),{send,onLayout:()=>{$('section').classList.toggle('word-open',!wordUI.details.hidden&&wordUI.details.open);layout();}});
  setInterval(tick,1000);
  Appearance.watch(render);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)saveOnPause();});
  window.addEventListener('pagehide',saveOnPause);
  tick();
})();
