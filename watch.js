(function(root){
  'use strict';
  const Study=root.Study||(typeof require==='function'?require('./core.js'):null);
  const modes=['study','review','reference','unknown'];
  const LIMIT=50;
  function prune(db){
    const records=db.watchSessions||[];
    if(records.length<=LIMIT)return 0;
    const keep=new Set([...records].sort((a,b)=>b.endedAt-a.endedAt||b.startedAt-a.startedAt||a.id.localeCompare(b.id)).slice(0,LIMIT));
    db.watchSessions=records.filter(s=>keep.has(s));
    return records.length-db.watchSessions.length;
  }
  function record(db,event,now=Date.now()){
    const course=db.courses[event.courseId],video=course?.items.find(i=>i.id===event.lessonId);
    if(!course?.enabled||!video||(!course.studyEnabled&&!course.reviewEnabled))return null;
    // Older content scripts may still send progress without a viewing-session identity.
    if(typeof event.sessionId!=='string'||!event.sessionId||event.sessionId.length>160)return null;
    const end=Number(event.endedAt),start=Number(event.startedAt),total=Number(event.playedTotal),position=Number(event.position),first=Number(event.startPosition);
    if(![end,start,total,position,first].every(Number.isFinite)||start<=0||end<start||end>now+60000||total<=0||position<0||position>video.duration||first<0||first>video.duration)return null;
    const ranges=Study.merge(event.ranges||[]).map(([a,b])=>[Math.min(a,video.duration),Math.min(b,video.duration)]).filter(([a,b])=>b>a);
    if(!ranges.length||Study.length(ranges)>95||total>(end-start)/1000*16+100)return null;
    const id=`local:${event.sessionId}`,mode=event.mode==='review'&&course.reviewCursor?.lessonId!==video.id&&!event.explicitMode?'unknown':event.mode;
    db.watchSessions ||= [];
    let entry=db.watchSessions.find(s=>s.id===id);
    if(entry&&(entry.courseId!==course.id||entry.video.id!==video.id))return null;
    if(!entry){entry={id,source:'local',courseId:course.id,video:{...video},mode:modes.includes(mode)?mode:'unknown',startedAt:start,endedAt:end,startPosition:first,position,playedSeconds:0,ranges:[]};db.watchSessions.push(entry);}
    entry.ranges=Study.merge([...entry.ranges,...ranges]);
    entry.playedSeconds=Math.max(entry.playedSeconds,total);
    if(end>=entry.endedAt){entry.endedAt=end;entry.position=position;}
    prune(db);
    return entry;
  }
  function importHistory(db,rows,courseId){
    let added=0,matched=0;
    db.watchSessions ||= [];
    const courses=Object.values(db.courses).filter(c=>(!courseId||c.id===courseId)&&c.enabled&&(c.studyEnabled||c.reviewEnabled));
    const seen=new Set(db.watchSessions.map(s=>s.id));
    const seenBefore=new Set(seen);
    for(const row of rows){
      const h=row?.history||{};
      if(h.business&&h.business!=='archive')continue;
      const at=Number(row.view_at)*1000,progress=Number(row.progress);
      if(!Number.isFinite(at)||at<=0||!Number.isFinite(progress)||progress< -1||row.progress===null||row.progress===undefined)continue;
      for(const course of courses){
        const matches=course.items.filter(i=>i.bvid===h.bvid);
        const video=matches.find(i=>i.cid===String(h.cid))||(!h.cid?(matches.find(i=>i.page===Number(h.page))||(matches.length===1?matches[0]:null)):null);
        if(!video)continue;matched++;
        const position=progress===-1?video.duration:Math.min(video.duration,Math.max(0,progress));
        const id=`bilibili:${course.id}:${video.id}:${at}:${position}`;
        if(seen.has(id))continue;seen.add(id);
        db.watchSessions.push({id,source:'bilibili',courseId:course.id,video:{...video},mode:'unknown',startedAt:at,endedAt:at,startPosition:position,position,playedSeconds:null,ranges:[]});added++;
      }
    }
    prune(db);
    added=db.watchSessions.filter(s=>!seenBefore.has(s.id)).length;
    return {added,matched};
  }
  function reconcile(db,courseId){
    let updated=0,pending=0;
    if(db.settings.watchSyncMode!=='auto')return {updated,pending};
    const entries=db.watchSessions.filter(s=>s.source==='bilibili'&&(!courseId||s.courseId===courseId)).sort((a,b)=>a.endedAt-b.endedAt||a.id.localeCompare(b.id));
    for(const s of entries){
      const c=db.courses[s.courseId];if(!c?.enabled)continue;
      const index=c.items.findIndex(i=>i.id===s.video.id);if(index<0)continue;
      const candidates=[];
      for(const mode of ['study','review']){
        const cursor=c[`${mode}Cursor`];if(!c[`${mode}Enabled`]||!cursor||s.endedAt<=cursor.at)continue;
        const current=c.items.findIndex(i=>i.id===cursor.lessonId);
        if(current<0)continue;
        if(index===current&&s.position>=cursor.position||mode==='study'&&index>current)candidates.push(mode);
      }
      // A snapshot has no learning intent. Conflicting or backwards positions need a choice.
      if(candidates.length!==1){
        if(s.endedAt>Math.max(c.studyCursor?.at||0,c.reviewCursor?.at||0)&&s.syncStatus!=='adopted'){s.syncStatus='pending';pending++;}
        continue;
      }
      const mode=candidates[0],cursor=c[`${mode}Cursor`];
      // A later review cursor on the same chapter makes intent ambiguous even if its time is newer.
      if(c.studyEnabled&&c.reviewEnabled&&c.studyCursor?.lessonId===s.video.id&&c.reviewCursor?.lessonId===s.video.id){s.syncStatus='pending';pending++;continue;}
      if(cursor.lessonId===s.video.id&&cursor.position===s.position)continue;
      Study.setProgress(db,c.id,{nickname:c.nickname,reviewCount:c.reviewCount,[`${mode}Cursor`]:{lessonId:s.video.id,position:s.position}},s.endedAt);
      s.syncStatus='adopted';s.syncMode=mode;updated++;
    }
    return {updated,pending};
  }
  function validate(db){
    if(!Array.isArray(db.watchSessions))throw Error('观看记录不正确');
    const ids=new Set();
    for(const s of db.watchSessions){
      if(!s||typeof s.id!=='string'||s.id.length>500||ids.has(s.id)||typeof s.courseId!=='string'||!Study.validVideo(s.video)||!['local','bilibili'].includes(s.source)||!modes.includes(s.mode)||![s.startedAt,s.endedAt,s.startPosition,s.position].every(Number.isFinite)||s.startedAt<=0||s.endedAt<s.startedAt||s.startPosition<0||s.startPosition>s.video.duration||s.position<0||s.position>s.video.duration||!Array.isArray(s.ranges)||s.ranges.some(r=>!Array.isArray(r)||r.length!==2||!r.every(Number.isFinite)||r[0]<0||r[1]<=r[0]||r[1]>s.video.duration)||s.source==='local'&&(!Number.isFinite(s.playedSeconds)||s.playedSeconds<=0)||s.source==='bilibili'&&(s.playedSeconds!==null||s.ranges.length))throw Error('观看记录不正确');
      ids.add(s.id);
    }
    return db;
  }
  const api={record,importHistory,reconcile,validate,prune,LIMIT};root.WatchLog=api;
  if(typeof module!=='undefined')module.exports=api;
})(globalThis);
