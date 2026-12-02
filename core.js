(function (root) {
  'use strict';
  const DAY = 86400000, intervals = [1, 3, 7, 14, 30, 60];
  const defaults = () => ({listening:true, fullscreen:true, renumberNodes:false, nodeStep:.5, widgetPositions:{},widgetSizes:{},courseOrder:[], courseCollapsed:{}, coursesCollapsed:false, keys:{mark:'Alt+M',back:'Alt+J',loop:'Alt+L'},theme:'light',fontFamily:'yahei',fontSize:16,fullscreenFontSize:16,noteSort:'updated-desc',watchSyncMode:'manual'});
  const empty = () => ({version: 1, courses: {}, lessons: {}, nodes:{}, settings:defaults()});
  function migrate(db) {
    db.watchSessions ||= [];
    db.notes ||= [];
    db.noteCategories ||= ['知识点','待回听','待办','其他'];
    db.nodes ||= {};
    db.settings = {...defaults(),...db.settings,keys:{...defaults().keys,...db.settings?.keys}};
    db.settings.listening=true;
    db.nodeCounters ||= {};
    if(db.nodeSchema!==3) {
      for(const [id,list] of Object.entries(db.nodes)) {
        if(!Array.isArray(list))continue;
        let counter=Math.max(Number(db.nodeCounters[id])||0,...list.map(n=>Number(String(n.title).match(/^节点\s*(\d+)$/)?.[1])||0));
        const used=new Set();
        for(const n of [...list].sort((a,b)=>a.time-b.time)) {
          if(typeof n.autoName!=='boolean')n.autoName=/^节点\s*\d+$/.test(n.title);
          if(n.autoName){if(used.has(n.title))n.title=`节点 ${++counter}`;used.add(n.title);}
        }
        db.nodeCounters[id]=counter;
        normalizeNodes(db,id);
      }
      db.nodeSchema=3;
    }
    for (const c of Object.values(db.courses)) {
      c.nickname ||= c.title;
      c.reviewCount ||= 2;
      if(typeof c.studyEnabled!=='boolean')c.studyEnabled=true;
      if(typeof c.reviewEnabled!=='boolean')c.reviewEnabled=true;
      if (c.cursorVersion!==2 && !c.studyCursor && c.resumeId && db.lessons[c.resumeId]) c.studyCursor={lessonId:c.resumeId,position:db.lessons[c.resumeId].position||0,at:db.lessons[c.resumeId].lastWatchedAt||c.createdAt};
      if (c.cursorVersion!==2 && !c.reviewCursor) {
        const item=c.items.filter(i=>db.lessons[i.id]?.lastReviewAt).sort((a,b)=>db.lessons[b.id].lastReviewAt-db.lessons[a.id].lastReviewAt)[0];
        if(item) c.reviewCursor={lessonId:item.id,position:0,at:db.lessons[item.id].lastReviewAt};
      }
      c.cursorVersion=2;
    }
    return db;
  }
  function merge(ranges) {
    const sorted = ranges.filter(r => Array.isArray(r) && r.length === 2 && r.every(Number.isFinite) && r[1] > r[0] && r[0] >= 0).sort((a,b)=>a[0]-b[0]);
    const out = [];
    for (const [a,b] of sorted) {
      const last = out[out.length-1];
      if (last && a <= last[1] + 0.05) last[1] = Math.max(b,last[1]);
      else out.push([a,b]);
    }
    return out;
  }
  const length = ranges => ranges.reduce((n,[a,b])=>n+b-a,0);
  const date = time => { const d = new Date(time); return `${d.getFullYear()}-${d.getMonth()+1}-${d.getDate()}`; };
  const threshold = duration => Math.min(60, Math.max(5, duration * .25));
  function enroll(db, meta, now = Date.now()) {
    const old = db.courses[meta.id];
    db.courses[meta.id] = {...old, id: meta.id, title: meta.title, items: meta.items, seasonId:meta.seasonId||old?.seasonId, enabled: true, createdAt: old?.createdAt || now};
    migrate(db);
  }
  function modeFor(db,course,item,requested='auto') {
    if(['study','review','reference'].includes(requested))return requested;
    if(course.studyCursor?.lessonId===item.id)return 'study';
    if(course.reviewCursor?.lessonId===item.id)return 'review';
    const currentIndex=course.items.findIndex(i=>i.id===course.studyCursor?.lessonId),index=course.items.findIndex(i=>i.id===item.id);
    if(currentIndex>=0&&index>currentIndex)return 'study';
    if(db.lessons[item.id]?.learnedAt)return 'review';
    if(currentIndex>=0&&index<currentIndex)return 'review';
    return 'study';
  }
  function setProgress(db,courseId,values,now=Date.now()) {
    const c=db.courses[courseId]; if(!c)throw Error('未找到课程');
    const nickname=String(values.nickname||c.title).trim();
    const count=Number(values.reviewCount??c.reviewCount??2);
    if(!nickname || nickname.length>60 || !Number.isInteger(count) || count<1 || count>30)throw Error('简称最多60字，每次复习量为1至30集');
    c.nickname=nickname;c.reviewCount=count;
    for(const flag of ['studyEnabled','reviewEnabled'])if(values[flag]!==undefined){if(typeof values[flag]!=='boolean')throw Error('课程开关不正确');c[flag]=values[flag];}
    for(const key of ['studyCursor','reviewCursor']) {
      if(values[key]===null){delete c[key];if(key==='studyCursor')delete c.resumeId;continue;}
      if(!values[key])continue;
      const item=c.items.find(i=>i.id===values[key].lessonId),pos=Number(values[key].position);
      if(!item || !Number.isFinite(pos) || pos<0 || pos>item.duration)throw Error('请检查集数和时间位置');
      c[key]={lessonId:item.id,position:pos,at:now};
      if(key==='studyCursor') c.resumeId=item.id;
    }
    if(values.seedEarlier && c.studyCursor) {
      const index=c.items.findIndex(i=>i.id===c.studyCursor.lessonId);
      seed(db,c.id,c.items.slice(0,index).map(i=>i.id),now);
    }
  }
  function record(db, event, now = Date.now()) {
    const course = db.courses[event.courseId];
    if (!course?.enabled) return;
    const item = course.items.find(x=>x.id === event.lessonId);
    if (!item) return;
    const mode=modeFor(db,course,item,event.mode);
    if(mode==='reference'||(mode==='study'&&course.studyEnabled===false)||(mode==='review'&&course.reviewEnabled===false))return;
    const pendingMode=mode==='review'&&event.mode!=='review'&&course.reviewCursor?.lessonId!==item.id;
    let lesson = db.lessons[item.id];
    if (!lesson) lesson = db.lessons[item.id] = {id: item.id, ranges: [], days: {}, stage: 0, position: 0};
    const duration = Number(event.duration) || item.duration;
    if (!(duration > 0)) return;
    const spans = merge(event.ranges || []).map(([a,b])=>[Math.min(a,duration),Math.min(b,duration)]).filter(([a,b])=>b>a);
    // A flush represents at most 30 seconds of wall time, including faster playback.
    if (length(spans) > 95) return;
    const before = length(lesson.ranges), afterRanges = merge([...lesson.ranges, ...spans]);
    const novel = length(afterRanges) - before;
    const repeated = Math.max(0,length(spans)-novel);
    lesson.ranges = afterRanges;
    lesson.duration = duration;
    lesson.lastWatchedAt = now;
    if(spans.length) {
      const position=Math.min(duration,item.duration||duration,Math.max(0,Number(event.position)||0));
      course.current={lessonId:item.id,position,mode,pendingMode,at:now};
      if(!event.protectCursor&&!pendingMode) {
        course[mode==='review'?'reviewCursor':'studyCursor']={lessonId:item.id,position,at:now};
        if(mode==='study'){course.resumeId=item.id;lesson.position=position;}
      }
    }
    const key = date(now);
    let day = lesson.days[key];
    if (!day) day = lesson.days[key] = {ranges: [], reviewRanges: []};
    day.ranges = merge([...day.ranges,...spans]);
    // Only already-seen portions are eligible for review, counted once per day.
    if (repeated > 0 && lesson.learnedAt && (date(lesson.learnedAt) !== key || mode === 'review')) {
      const intersections = [];
      for (const [a,b] of spans) for (const [c,d] of lesson.previousRanges || []) {
        if (Math.min(b,d)>Math.max(a,c)) intersections.push([Math.max(a,c),Math.min(b,d)]);
      }
      day.reviewRanges = merge([...day.reviewRanges,...intersections]);
    }
    lesson.previousRanges = afterRanges.map(r=>[...r]);
    if (!lesson.learnedAt && length(lesson.ranges) >= threshold(duration)) {
      lesson.learnedAt = now;
      lesson.dueAt = now + DAY;
    }
    lesson.complete = length(lesson.ranges) >= duration * .85;
    if (lesson.learnedAt && length(day.reviewRanges) >= threshold(duration) && lesson.lastReviewDay !== key) {
      lesson.lastReviewDay = key;
      lesson.lastReviewAt = now;
      lesson.stage = Math.min(intervals.length-1,lesson.stage+1);
      lesson.dueAt = now + intervals[lesson.stage]*DAY;
    }
  }
  function seed(db, courseId, ids, now = Date.now()) {
    const course = db.courses[courseId];
    if (!course) return;
    for (const item of course.items.filter(x=>ids.includes(x.id))) {
      if (db.lessons[item.id]?.learnedAt) continue;
      db.lessons[item.id] = {id:item.id, ranges:[[0,item.duration]], previousRanges:[[0,item.duration]], days:{}, stage:0, position:0, duration:item.duration, learnedAt:now, dueAt:now+DAY, complete:true, imported:true};
    }
  }
  function next(db, course) {
    const current = course.items.find(x=>x.id===course.resumeId);
    if (!current) return course.items.find(x=>!db.lessons[x.id]?.complete) || course.items[0];
    if (!db.lessons[current.id]?.complete) return current;
    const index = course.items.indexOf(current);
    return course.items.slice(index+1).find(x=>!db.lessons[x.id]?.complete) || current;
  }
  function due(db, now = Date.now()) {
    const out = [], seen = new Set();
    for (const course of Object.values(db.courses).filter(x=>x.enabled&&x.reviewEnabled!==false)) for (const item of course.items) {
      const l = db.lessons[item.id];
      if (l?.dueAt <= now && !seen.has(item.id)) {out.push({course,item,lesson:l});seen.add(item.id);}
    }
    return out.sort((a,b)=>a.lesson.dueAt-b.lesson.dueAt);
  }
  function validate(db) {
    if (!db || db.version!==1 || !db.courses || !db.lessons) throw Error('备份格式不正确');
    for (const [id,c] of Object.entries(db.courses)) {
      if (id !== c.id || typeof c.title !== 'string' || !Array.isArray(c.items)) throw Error('课程数据不完整');
      for (const i of c.items) if (!/^BV[\w]+$/.test(i.bvid) || !/^\d+$/.test(String(i.cid)) || i.id!==`${i.bvid}:${i.cid}` || !Number.isInteger(i.page) || i.page<1 || !Number.isFinite(i.duration) || i.duration<=0 || typeof i.title!=='string') throw Error('视频数据不正确');
    }
    for (const l of Object.values(db.lessons)) {
      if (!Array.isArray(l.ranges) || !l.days || !Number.isFinite(l.position) || !Number.isInteger(l.stage) || l.stage<0 || l.stage>=intervals.length) throw Error('学习记录不正确');
      l.ranges = merge(l.ranges);
      l.previousRanges = l.ranges.map(r=>[...r]);
    }
    migrate(db);
    for(const c of Object.values(db.courses)) {
      for(const key of ['studyCursor','reviewCursor']) if(c[key]) {
        const item=c.items.find(i=>i.id===c[key].lessonId);
        if(!item || !Number.isFinite(c[key].position)||c[key].position<0||c[key].position>item.duration)throw Error('断点数据不正确');
      }
    }
    if(typeof db.nodes!=='object'||Array.isArray(db.nodes))throw Error('节点数据不正确');
    for(const list of Object.values(db.nodes)) {
      if(!Array.isArray(list)||list.length>2000||list.some(n=>typeof n.id!=='string'||typeof n.title!=='string'||n.title.length>100||!Number.isFinite(n.time)||n.time<0))throw Error('节点数据不正确');
    }
    validateSettings(db.settings);
    if(!Array.isArray(db.notes)||db.notes.some(n=>typeof n.id!=='string'||typeof n.text!=='string'||n.text.length>5000||typeof n.category!=='string'||n.category.length>30||n.video&&!validVideo(n.video)||n.position!==undefined&&(!Number.isFinite(n.position)||n.position<0||n.position>86400)))throw Error('备注数据不正确');
    if(!Array.isArray(db.noteCategories)||db.noteCategories.some(c=>typeof c!=='string'||!c.trim()||c.length>30))throw Error('备注分类不正确');
    if(root.WatchLog)root.WatchLog.validate(db);
    return db;
  }
  function validateSettings(settings) {
    if(!Array.isArray(settings.courseOrder)||settings.courseOrder.length>10000||new Set(settings.courseOrder).size!==settings.courseOrder.length||settings.courseOrder.some(id=>typeof id!=='string'||!id||id.length>200))throw Error('课程排序不正确');
    if(!settings.widgetSizes||typeof settings.widgetSizes!=='object'||Array.isArray(settings.widgetSizes)||Object.entries(settings.widgetSizes).some(([key,s])=>!['normal','full'].includes(key)||!s||![s.width,s.height].every(n=>Number.isFinite(n)&&n>0&&n<=32768)))throw Error('浮窗尺寸不正确');
    if(typeof settings.coursesCollapsed!=='boolean')throw Error('课程列表折叠设置不正确');
    if(!settings.courseCollapsed||typeof settings.courseCollapsed!=='object'||Array.isArray(settings.courseCollapsed)||Object.entries(settings.courseCollapsed).some(([id,v])=>!id||id.length>200||typeof v!=='boolean'))throw Error('课程折叠设置不正确');
    if(!['manual','auto'].includes(settings.watchSyncMode))throw Error('观看记录同步方式不正确');
    if(!['light','dark','auto'].includes(settings.theme)||!['system','yahei','song','kai'].includes(settings.fontFamily)||![14,16,18,20].includes(settings.fontSize)||![14,16,18,20].includes(settings.fullscreenFontSize))throw Error('显示设置不正确');
    if(!['updated-desc','created-desc','created-asc'].includes(settings.noteSort))throw Error('备注排序不正确');
    if(typeof settings.listening!=='boolean'||typeof settings.fullscreen!=='boolean')throw Error('听力设置不正确');
    const keys=Object.values(settings.keys||{});
    if(keys.length!==3||new Set(keys).size!==3||keys.some(k=>!validKey(k)))throw Error('快捷键须不同，使用 Alt / Ctrl / Shift 加字母或数字；避开浏览器保留键');
    if(typeof settings.renumberNodes!=='boolean'||![.5,1].includes(settings.nodeStep))throw Error('节点设置不正确');
    if(!settings.widgetPositions||typeof settings.widgetPositions!=='object'||Object.values(settings.widgetPositions).some(p=>!p||![p.x,p.y].every(v=>Number.isFinite(v)&&v>=0&&v<=1)))throw Error('悬浮窗位置不正确');
  }
  function validKey(key) {
    if(typeof key!=='string'||!/^(?:(?:Ctrl|Alt|Shift)\+)+[A-Z0-9]$/.test(key))return false;
    const parts=key.split('+'),mods=parts.slice(0,-1);
    if(new Set(mods).size!==mods.length)return false;
    const end=parts.at(-1);
    if(mods.includes('Ctrl')&&'WTRLNPOFJHDUS'.includes(end))return false;
    if(mods.includes('Alt')&&'DF'.includes(end))return false;
    return true;
  }
  const formatTime=s=>{s=Math.max(0,Math.floor(s||0));return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;};
  function parseTime(value) {
    const parts=String(value).trim().split(':');
    if(parts.length>3||parts.some((p,i)=>!(i===parts.length-1?/^\d+(?:\.\d{1,3})?$/:/^\d+$/).test(p)))throw Error('时间填写为 分:秒，秒数可带三位小数，例如 10:23.500');
    if(parts.length>1&&parts.slice(1).some(p=>Number(p)>=60))throw Error('秒数及小时后的分钟须小于60');
    return parts.reduce((n,p)=>n*60+Number(p),0);
  }
  function normalizeNodes(db,id) {
    const list=db.nodes[id]||[];list.sort((a,b)=>a.time-b.time);
    if(db.settings.renumberNodes){let count=0;for(const n of list)if(n.autoName)n.title=`节点 ${++count}`;}
    return list;
  }
  function mutateNode(db,msg,newId) {
    const id=msg.lessonId;
    if(!/^BV\w+:\d+$/.test(id))throw Error('无法识别当前视频');
    const list=db.nodes[id]||[],tracked=Object.values(db.courses).flatMap(c=>c.items).find(i=>i.id===id);
    const maxTime=Math.min(86400,Number(msg.duration)||tracked?.duration||86400);
    const safeTime=value=>{const time=Number(value);if(!Number.isFinite(time)||time<0||time>maxTime)throw Error('节点时间超出视频范围');return Math.round(time*1000)/1000;};
    if(msg.action==='add'){
      const time=safeTime(msg.time);
      if(list.length>=2000)throw Error('节点数量超出范围');
      if(list.some(n=>Math.abs(n.time-time)<.05))throw Error('这里已有节点');
      const serial=(db.nodeCounters[id]||0)+1;db.nodeCounters[id]=serial;
      const custom=typeof msg.title==='string'&&!!msg.title.trim();
      list.push({id:newId,time,title:custom?msg.title.trim().slice(0,100):`节点 ${serial}`,autoName:!custom});
    }else{
      const index=list.findIndex(n=>n.id===msg.id);if(index<0)throw Error('未找到节点');
      const node=list[index];
      if(msg.action==='delete')list.splice(index,1);
      else if(msg.action==='rename'){
        const title=String(msg.title||'').trim();if(!title)throw Error('节点名称不能为空');
        node.title=title.slice(0,100);node.autoName=false;
      }else if(msg.action==='time'||msg.action==='adjust'){
        if(msg.action==='adjust'&&![-1,-.5,.5,1].includes(msg.delta))throw Error('微调步长为0.5秒或1秒');
        const time=safeTime(msg.action==='adjust'?Math.max(0,Math.min(maxTime,node.time+msg.delta)):msg.time);
        if(list.some(n=>n.id!==node.id&&Math.abs(n.time-time)<.05))throw Error('另一个节点已经在这个时间附近');
        node.time=time;
      }else throw Error('未知节点操作');
    }
    db.nodes[id]=list;return normalizeNodes(db,id);
  }
  const validVideo=v=>v&&/^BV\w+$/.test(v.bvid)&&/^\d+$/.test(String(v.cid))&&v.id===`${v.bvid}:${v.cid}`&&Number.isInteger(v.page)&&v.page>=1&&typeof v.title==='string'&&Number.isFinite(v.duration)&&v.duration>0;
  function mutateNote(db,msg,newId,now=Date.now()) {
    db.notes ||= [];db.noteCategories ||= ['知识点','待回听','待办','其他'];
    if(msg.action==='flag') {
      if(!validVideo(msg.video)||!['知识点','待回听'].includes(msg.category))throw Error('请先识别当前章节');
      const existing=db.notes.find(n=>n.kind==='flag'&&!n.deletedAt&&!n.done&&n.video?.id===msg.video.id&&n.category===msg.category);
      if(existing){existing.done=true;existing.updatedAt=now;return existing;}
      msg={...msg,action:'save',kind:'flag',text:msg.category==='待回听'?'此章节需要回听':'此章节有知识点需要记录'};
    }
    let note=msg.id?db.notes.find(n=>n.id===msg.id):null;
    if(msg.action==='save') {
      const text=String(msg.text||'').trim(),category=String(msg.category||'其他').trim();
      if(!text||text.length>5000)throw Error('备注内容为1至5000字');
      if(!category||category.length>30)throw Error('分类为1至30字');
      if(msg.courseId&&!db.courses[msg.courseId])throw Error('未找到关联课程');
      if(msg.video&&!validVideo(msg.video))throw Error('关联视频不正确');
      const position=Number(msg.position)||0;if(position<0||position>86400||msg.video&&position>msg.video.duration)throw Error('关联时间超出范围');
      if(msg.id&&!note)throw Error('未找到备注');
      if(!note){note={id:newId,createdAt:now,done:false,kind:msg.kind==='flag'?'flag':'note'};db.notes.push(note);}
      Object.assign(note,{text,category,courseId:msg.courseId||null,video:msg.video?{...msg.video}:null,position:msg.video?position:0,updatedAt:now});
      if(!db.noteCategories.includes(category))db.noteCategories.push(category);
      return note;
    }
    if(!note)throw Error('未找到备注');
    if(msg.action==='done')note.done=!!msg.done;
    else if(msg.action==='remove')note.deletedAt=now;
    else if(msg.action==='restore')delete note.deletedAt;
    else throw Error('未知备注操作');
    note.updatedAt=now;return note;
  }
  function orderedCourses(db){
    const ranks=new Map((db.settings.courseOrder||[]).map((id,index)=>[id,index]));
    return Object.values(db.courses).sort((a,b)=>(ranks.get(a.id)??Infinity)-(ranks.get(b.id)??Infinity)||b.createdAt-a.createdAt);
  }
  function moveCourse(db,id,beforeId){
    if(!db.courses[id]||(beforeId!==null&&!db.courses[beforeId]))throw Error('课程列表已变化，请重新拖动');
    if(id===beforeId)return;
    const ids=orderedCourses(db).map(c=>c.id).filter(x=>x!==id),index=beforeId===null?ids.length:ids.indexOf(beforeId);
    ids.splice(index,0,id);db.settings.courseOrder=ids;
  }
  const api = {empty,migrate,defaults,merge,length,enroll,record,seed,next,due,validate,threshold,modeFor,setProgress,validateSettings,validKey,formatTime,parseTime,normalizeNodes,mutateNode,validVideo,mutateNote,orderedCourses,moveCourse};
  if (typeof module !== 'undefined') module.exports=api;
  root.Study=api;
})(globalThis);
