importScripts('core.js','watch.js','dictionary.js');
let queue=Promise.resolve();
const cache=new Map();
const lookupWord=globalThis.Dictionary?.createLookup();
let wordHistoryQueue=Promise.resolve(),wordQueryTime=0;
let wordSourceQueue=Promise.resolve();
function validWordHistory(value){
  const rows=[];
  for(const row of Array.isArray(value)?value:[]){
    try{const query=Dictionary.normalize(row?.query),at=Number(row.at);if(Number.isFinite(at)&&at>0)rows.push({query,at});}catch{}
  }
  return rows.sort((a,b)=>b.at-a.at).filter((r,i,all)=>all.findIndex(x=>x.query===r.query)===i).slice(0,5);
}
async function wordHistory(){await wordHistoryQueue.catch(()=>{});return validWordHistory((await chrome.storage.local.get('wordHistory')).wordHistory).map(r=>r.query);}
function rememberWord(query,at){
  return wordHistoryQueue=wordHistoryQueue.catch(()=>{}).then(async()=>{
    const old=(await chrome.storage.local.get('wordHistory')).wordHistory;
    const rows=validWordHistory([{query,at},...(Array.isArray(old)?old:[])]);
    await chrome.storage.local.set({wordHistory:rows});return rows.map(r=>r.query);
  });
}
async function saveDB(db){WatchLog.prune(db);await chrome.storage.local.set({db});}
async function api(path,credentials='omit') {
  const response=await fetch(`https://api.bilibili.com${path}`,{credentials,signal:AbortSignal.timeout(6500)});
  if(!response.ok)throw Error('B站接口暂时不可用，请稍后重试');
  const body=await response.json();
  if(body.code!==0)throw Error(credentials==='include'?'历史读取失败，请在本浏览器登录B站；也可直接手动设置':'无法读取视频目录');
  return body.data;
}
async function metadata(bvid) {
  if(!/^BV[\w]+$/.test(bvid))throw Error('无法识别视频编号');
  if(cache.has(bvid)&&Date.now()-cache.get(bvid).at<60000)return cache.get(bvid).meta;
  const d=await api(`/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`);
  if(!d?.pages?.length)throw Error('视频没有可读取的章节目录');
  const make=(bv,p,title)=>({id:`${bv}:${p.cid}`,bvid:bv,cid:String(p.cid),page:p.page||1,title:p.part||title,duration:p.duration||0});
  const pages=d.pages.map(p=>make(d.bvid,p,d.title));
  let items=pages,id=`video:${d.bvid}`,title=d.title;
  if(d.ugc_season?.sections) {
    const all=[];
    for(const e of d.ugc_season.sections.flatMap(s=>s.episodes||[])) {
      const bv=e.bvid||e.arc?.bvid;if(!bv)continue;
      const ps=e.pages?.length?e.pages:[{cid:e.cid,page:1,part:e.title,duration:e.arc?.duration}];
      for(const p of ps)if(p.cid&&p.duration>0)all.push(make(bv,p,e.title));
    }
    if(all.length){
      const first=all.findIndex(i=>i.bvid===d.bvid);
      items=all.filter(i=>i.bvid!==d.bvid);items.splice(first<0?items.length:first,0,...pages);
      items=[...new Map(items.map(i=>[i.id,i])).values()];
      id=`season:${d.ugc_season.id}`;title=d.ugc_season.title||title;
    }
  }
  const meta={id,title,items,pages,bvid:d.bvid,seasonId:d.ugc_season?.id?String(d.ugc_season.id):null};
  cache.set(bvid,{at:Date.now(),meta});return meta;
}
function findCourse(db,meta,itemId) {
  return db.courses[meta.id]||Object.values(db.courses).find(c=>c.items.some(i=>i.id===itemId)||(meta.seasonId&&c.seasonId===meta.seasonId));
}
function refreshCourse(course,meta) {
  const start=course.items.findIndex(i=>i.bvid===meta.bvid);
  if(start>=0){course.items=course.items.filter(i=>i.bvid!==meta.bvid);course.items.splice(start,0,...meta.pages);}
  else course.items.push(...meta.pages);
  for(const item of meta.items)if(!course.items.some(i=>i.id===item.id))course.items.push(item);
  course.seasonId ||= meta.seasonId;
}
function view(db,course,itemId) {return {course:course||null,settings:db.settings,nodes:db.nodes[itemId]||[],flags:db.notes.filter(n=>n.kind==='flag'&&!n.done&&!n.deletedAt&&n.video?.id===itemId).map(n=>n.category),savedAt:course?.current?.at||null};}
async function fetchHistory(meta) {
  let cursor='';
  for(let page=0;page<2;page++) {
    const d=await api(`/x/web-interface/history/cursor?type=archive&ps=30${cursor}`,'include');
    for(const row of d?.list||[]) {
      const h=row.history||{},matches=meta.items.filter(i=>i.bvid===h.bvid);
      const item=matches.find(i=>i.cid===String(h.cid))||(!h.cid?matches.find(i=>i.page===Number(h.page))||(matches.length===1?matches[0]:null):null);
      if(item)return {lessonId:item.id,position:row.progress===-1?item.duration:Math.min(item.duration,Math.max(0,Number(row.progress)||0)),at:Number(row.view_at)*1000};
    }
    if(!d?.cursor?.max)break;
    cursor=`&max=${d.cursor.max}&view_at=${d.cursor.view_at||0}&business=archive`;
  }
  return null;
}
async function recentHistory(){
  let cursor='';const rows=[];
  for(let page=0;page<2;page++){
    const data=await api(`/x/web-interface/history/cursor?type=archive&ps=30${cursor}`,'include');
    rows.push(...(Array.isArray(data?.list)?data.list:[]).slice(0,30));
    if(!data?.cursor?.max)break;
    cursor=`&max=${encodeURIComponent(data.cursor.max)}&view_at=${encodeURIComponent(data.cursor.view_at||0)}&business=archive`;
  }
  return rows;
}
async function handle(msg,sender) {
  if(msg.type==='GET_WORD_SOURCE'){
    await wordSourceQueue.catch(()=>{});const {wordSource}=await chrome.storage.local.get('wordSource');
    try{return Dictionary.validSource(wordSource);}catch{return 'youdao';}
  }
  if(msg.type==='SET_WORD_SOURCE'){
    const source=Dictionary.validSource(msg.source);return wordSourceQueue=wordSourceQueue.catch(()=>{}).then(async()=>{await chrome.storage.local.set({wordSource:source});return source;});
  }
  if(msg.type==='GET_WORD_HISTORY')return wordHistory();
  if(msg.type==='LOOKUP_WORD'){
    const at=wordQueryTime=Math.max(Date.now(),wordQueryTime+1),data=await lookupWord(msg.word,msg.source);
    try{return {...data,history:await rememberWord(data.query,at)};}catch{return {...data,historyError:'查询成功，但查词记录未能保存'};}
  }
  if(msg.type==='SHOW_WIDGET'){
    const active=(await chrome.tabs.query({active:true,currentWindow:true}))[0];
    const isBili=tab=>/^https:\/\/www\.bilibili\.com\//.test(tab?.url||'');
    let tab=isBili(active)?active:null;
    if(!tab){
      const tabs=await chrome.tabs.query({url:'https://www.bilibili.com/*'}),{lastPlayerTab}=await chrome.storage.session.get('lastPlayerTab');
      tab=tabs.find(t=>t.id===lastPlayerTab)||tabs.sort((a,b)=>(b.lastAccessed||0)-(a.lastAccessed||0))[0];
    }
    if(!tab)throw Error('请先打开一个B站网页，再点击显示浮窗');
    let reply;try{reply=await chrome.tabs.sendMessage(tab.id,{type:'SHOW_WIDGET'});}catch{}
    if(!reply){
      try{
        await chrome.scripting.executeScript({target:{tabId:tab.id},files:['widget-guard.js','widget-layout.js','core.js','appearance.js','listening.js','word-ui.js','widget-view.js','content.js']});
        reply=await chrome.tabs.sendMessage(tab.id,{type:'SHOW_WIDGET'});
      }catch{throw Error('该页面暂时无法加载浮窗，请刷新B站页面后重试');}
    }
    if(!reply?.ok)throw Error(reply?.error||'请刷新B站页面后重试');
    await chrome.tabs.update(tab.id,{active:true});return true;
  }
  if(msg.type==='META')return metadata(msg.bvid);
  if(msg.type==='HISTORY')return fetchHistory(await metadata(msg.bvid));
  if(msg.type==='REFRESH_WATCH_HISTORY'){
    const rows=await recentHistory();
    // Fetch outside the write queue so network delays do not block player saves.
    return queue=queue.catch(()=>{}).then(async()=>{
      const {db:stored}=await chrome.storage.local.get('db'),db=Study.migrate(stored||Study.empty());
      if(msg.courseId&&!db.courses[msg.courseId])throw Error('未找到课程');
      const result=WatchLog.importHistory(db,rows,msg.courseId);db.historyRefreshedAt=Date.now();const sync=WatchLog.reconcile(db,msg.courseId);
      await saveDB(db);return {...result,...sync,scanned:rows.length,at:db.historyRefreshedAt};
    });
  }
  if(msg.type==='CONTROL') {
    const active=(await chrome.tabs.query({active:true,currentWindow:true}))[0];
    const {lastPlayerTab}=await chrome.storage.session.get('lastPlayerTab');
    for(const id of [...new Set([active?.id,lastPlayerTab].filter(Number.isInteger))]) {
      try{const r=await chrome.tabs.sendMessage(id,{type:'PLAYER_ACTION',action:msg.action,nodeId:msg.nodeId,time:msg.time,delta:msg.delta});if(r?.ok)return r.data;if(r?.error)throw Error(r.error);}
      catch(e){if(!/Receiving end does not exist|Could not establish connection/.test(e.message))throw e;}
    }
    throw Error('请先打开B站视频页，升级后需刷新该页面');
  }
  const {db:stored}=await chrome.storage.local.get('db');
  const db=Study.migrate(stored||Study.empty());
  if(WatchLog.prune(db))await saveDB(db);
  if(msg.type==='GET')return db;
  if(msg.type==='RESOLVE') {
    const meta=await metadata(msg.bvid),item=meta.pages.find(i=>i.cid===String(msg.cid))||meta.pages.find(i=>i.page===msg.page)||meta.pages[0];
    const course=findCourse(db,meta,item.id);
    if(course){refreshCourse(course,meta);await saveDB(db);}
    if(sender.tab?.id&&sender.tab.active!==false)await chrome.storage.session.set({lastPlayerTab:sender.tab.id});
    const modes=await chrome.storage.session.get(`mode:${sender.tab?.id}`),intent=modes[`mode:${sender.tab?.id}`];
    return {meta,item,...view(db,course,item.id),mode:intent&&(intent.courseId===course?.id||intent.lessonId===item.id)&&Date.now()-intent.at<12*3600000?intent.mode:'auto'};
  }
  if(msg.type==='STATE')return view(db,db.courses[msg.courseId],msg.lessonId);
  if(msg.type==='SETUP') {
    const known=db.courses[msg.courseId]||Object.values(db.courses).find(c=>c.items.some(i=>i.bvid===msg.bvid));
    if(known){await chrome.tabs.create({url:chrome.runtime.getURL(`panel.html?view=course&courseId=${encodeURIComponent(known.id)}`)});return true;}
    const qs=new URLSearchParams({setup:msg.bvid,cid:String(msg.cid||''),position:String(Math.max(0,Number(msg.position)||0))});
    await chrome.tabs.create({url:chrome.runtime.getURL(`panel.html?${qs}`)});return true;
  }
  if(msg.type==='ENROLL') {
    const meta=await metadata(msg.bvid),old=findCourse(db,meta,meta.pages[0].id),id=old?.id||meta.id;
    if(old){refreshCourse(old,meta);old.enabled=true;}else Study.enroll(db,meta);
    if(msg.values)Study.setProgress(db,id,msg.values);
    await saveDB(db);return id;
  }
  else if(msg.type==='PROGRESS')Study.setProgress(db,msg.courseId,msg.values);
  else if(msg.type==='RECORD') {
    const key=`mode:${sender.tab?.id}`,modes=await chrome.storage.session.get(key),intent=modes[key];
    const event={...msg.event};
    event.mode=(intent?.courseId===event.courseId||intent?.lessonId===event.lessonId)&&Date.now()-intent.at<12*3600000?intent.mode:'auto';
    const course=db.courses[event.courseId],item=course?.items.find(i=>i.id===event.lessonId);
    if(item)WatchLog.record(db,{...event,mode:Study.modeFor(db,course,item,event.mode),explicitMode:event.mode!=='auto'});
    Study.record(db,event);
    if(sender.tab?.id&&sender.tab.active!==false)await chrome.storage.session.set({lastPlayerTab:sender.tab.id});
  }
  else if(msg.type==='MODE') {
    if(!['auto','study','review','reference'].includes(msg.mode))throw Error('无效播放模式');
    await chrome.storage.session.set({[`mode:${sender.tab?.id}`]:{courseId:msg.courseId,mode:msg.mode,at:Date.now()}});return true;
  }
  else if(msg.type==='NODE') {
    Study.mutateNode(db,msg,msg.action==='add'?crypto.randomUUID():undefined);
    await saveDB(db);return db.nodes[msg.lessonId];
  }
  else if(msg.type==='NOTE') {
    const result=Study.mutateNote(db,msg,crypto.randomUUID());await saveDB(db);return result;
  }
  else if(msg.type==='SETTINGS') {
    const settings={...db.settings,...msg.settings,keys:{...db.settings.keys,...msg.settings?.keys},widgetPositions:{...db.settings.widgetPositions,...msg.settings?.widgetPositions},widgetSizes:{...db.settings.widgetSizes,...msg.settings?.widgetSizes},courseCollapsed:{...db.settings.courseCollapsed,...msg.settings?.courseCollapsed}};
    settings.listening=true;
    Study.validateSettings(settings);const enableSync=db.settings.watchSyncMode!=='auto'&&settings.watchSyncMode==='auto';db.settings=settings;
    if(enableSync)WatchLog.reconcile(db);
    if(settings.renumberNodes)for(const id of Object.keys(db.nodes))Study.normalizeNodes(db,id);
  }
  else if(msg.type==='MOVE_COURSE')Study.moveCourse(db,msg.courseId,msg.beforeId);
  else if(msg.type==='SEED')Study.seed(db,msg.courseId,msg.ids);
  else if(msg.type==='TOGGLE'){if(db.courses[msg.courseId])db.courses[msg.courseId].enabled=!!msg.enabled;}
  else if(msg.type==='IMPORT'){await saveDB(Study.validate(msg.db));return true;}
  else if(msg.type==='OPEN') {
    const course=db.courses[msg.courseId],cursor=msg.mode==='review'?course?.reviewCursor:course?.studyCursor;
    if(course?.[msg.mode==='review'?'reviewEnabled':'studyEnabled']===false)throw Error('此课程已关闭这项进度记录，可在课程设置中开启');
    const item=course?.items.find(i=>i.id===(msg.lessonId||cursor?.lessonId));
    if(!item)throw Error('请先设置这项播放进度');
    const position=Math.floor(msg.position!==undefined?msg.position:cursor?.lessonId===item.id?cursor.position:0);
    const tab=await chrome.tabs.create({url:`https://www.bilibili.com/video/${item.bvid}/?p=${item.page}&t=${Math.max(0,position)}`});
    await chrome.storage.session.set({[`mode:${tab.id}`]:{courseId:course.id,mode:msg.mode==='review'?'review':'study',at:Date.now()}});return true;
  }
  else if(msg.type==='OPEN_NOTE') {
    const note=db.notes.find(n=>n.id===msg.id&&!n.deletedAt);if(!note?.video)throw Error('这条备注没有关联视频');
    const v=note.video,tab=await chrome.tabs.create({url:`https://www.bilibili.com/video/${v.bvid}/?p=${v.page}&t=${Math.max(0,note.position||0)}`});
    const course=db.courses[note.courseId]||Object.values(db.courses).find(c=>c.items.some(i=>i.id===v.id));
    await chrome.storage.session.set({[`mode:${tab.id}`]:{courseId:course?.id||null,lessonId:v.id,mode:'reference',at:Date.now()}});return true;
  }
  else if(msg.type==='OPEN_WATCH'){
    const entry=db.watchSessions.find(s=>s.id===msg.id);if(!entry)throw Error('未找到观看记录');
    const v=entry.video,position=msg.position===undefined?entry.position:Number(msg.position);
    if(!Study.validVideo(v)||!Number.isFinite(position)||position<0||position>v.duration)throw Error('观看位置不正确');
    const tab=await chrome.tabs.create({url:`https://www.bilibili.com/video/${v.bvid}/?p=${v.page}&t=${position}`});
    await chrome.storage.session.set({[`mode:${tab.id}`]:{courseId:entry.courseId,lessonId:v.id,mode:'reference',at:Date.now()}});return true;
  }
  else if(msg.type==='USE_WATCH_POSITION'){
    const entry=db.watchSessions.find(s=>s.id===msg.id),course=db.courses[entry?.courseId],mode=msg.mode;
    if(!entry||!course||!['study','review'].includes(mode))throw Error('未找到可用的课程记录');
    if(!course.enabled||!course[`${mode}Enabled`])throw Error('请先在课程设置中启用这项进度记录');
    if(JSON.stringify(course[`${mode}Cursor`]||null)!==msg.expectedCursor)throw Error('播放进度刚刚发生变化，请重新查看后再确认');
    Study.setProgress(db,course.id,{nickname:course.nickname,reviewCount:course.reviewCount,[`${mode}Cursor`]:{lessonId:entry.video.id,position:entry.position}});
  }
  else if(msg.type==='PANEL'){
    const qs=new URLSearchParams();if(['course','notes','listening','appearance','watch'].includes(msg.view))qs.set('view',msg.view);
    if(msg.courseId&&db.courses[msg.courseId])qs.set('courseId',msg.courseId);
    if(msg.video&&Study.validVideo(msg.video)){qs.set('bvid',msg.video.bvid);qs.set('cid',msg.video.cid);qs.set('page',String(msg.video.page));qs.set('position',String(Math.max(0,Number(msg.position)||0)));}
    if(msg.category)qs.set('category',String(msg.category).slice(0,30));
    await chrome.tabs.create({url:chrome.runtime.getURL(`panel.html${qs.size?'?'+qs:''}`)});return true;
  }
  else throw Error('未知操作');
  await saveDB(db);return true;
}
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  const readOnly=['META','HISTORY','CONTROL','REFRESH_WATCH_HISTORY','LOOKUP_WORD','GET_WORD_HISTORY','GET_WORD_SOURCE','SET_WORD_SOURCE','SHOW_WIDGET'].includes(msg.type);
  const result=readOnly?handle(msg,sender):(queue=queue.catch(()=>{}).then(()=>handle(msg,sender)));
  result.then(data=>reply({ok:true,data}),error=>reply({ok:false,error:error.message}));return true;
});
chrome.tabs.onRemoved.addListener(id=>chrome.storage.session.remove(`mode:${id}`));
