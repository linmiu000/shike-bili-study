(function(root){
  'use strict';
  function mount(container,{db:initial,courseId='',send}){
    let db=initial,limit=30;const opened=new Set(),el=Forms.element;
    const heading=el('div','heading'),title=el('h2','','观看记录'),refresh=el('button','secondary','刷新B站历史');refresh.type='button';heading.append(title,refresh);
    const intro=el('label','watch-sync'),sync=el('input'),syncText=el('strong','','自动更新课程进度');sync.type='checkbox';sync.setAttribute('aria-label','自动更新课程进度');
    intro.append(sync,syncText);const syncHint=el('p','hint','自动采用较新的接续位置；旧章回看或位置倒退时，仍可手动选择。');
    const feedback=el('p','form-message');feedback.setAttribute('role','status');feedback.setAttribute('aria-live','polite');
    const filters=el('div','note-filters'),course=el('select'),group=el('select'),search=el('input'),count=el('p','hint'),list=el('div','watch-list'),more=el('button','secondary','显示更早记录');more.type='button';
    course.setAttribute('aria-label','观看记录课程');group.setAttribute('aria-label','观看记录显示方式');search.type='search';search.placeholder='搜索章节名称';search.setAttribute('aria-label','搜索观看记录');
    const option=(s,value,label)=>{const o=el('option','',label);o.value=value;s.append(o);};
    option(group,'latest','每章最近位置');option(group,'date','全部播放记录');option(group,'chapter','按章节查看');filters.append(course,group,search);
    container.replaceChildren(heading,intro,syncHint,filters,feedback,count,list,more);
    function choices(){const value=course.options.length?course.value:courseId;course.replaceChildren();option(course,'','全部课程');for(const c of Object.values(db.courses))option(course,c.id,c.nickname||c.title);course.value=db.courses[value]?value:'';}
    function action(label,fn,cls='quiet'){
      const b=el('button',cls,label);b.type='button';b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){feedback.textContent=e.message;}finally{b.disabled=false;}};return b;
    }
    const time=t=>Listening.formatTime(t),when=at=>new Date(at).toLocaleString('zh-CN',{hour12:false});
    const mode=s=>({study:'新学',review:'复习',reference:'定位回放',unknown:'回看／待确认'})[s.mode];
    function expandable(key,label){const details=el('details','watch-details'),summary=el('summary','',label);details.append(summary);details.open=opened.has(key);details.ontoggle=()=>{details.open?opened.add(key):opened.delete(key);};return details;}
    function card(s){
      const box=el('article','watch-card'),c=db.courses[s.courseId];
      const details=expandable(`record:${s.id}`,s.video.title);details.classList.add('watch-record');
      const meta=el('p','hint',`${c?.nickname||c?.title||'原课程'} · ${when(s.endedAt)} · ${mode(s)}`);
      const source=el('span','watch-source',s.source==='local'?'电脑播放':'B站历史 · 设备不详');meta.append(document.createTextNode(' · '),source);details.append(meta);
      if(s.source==='local'){
        details.append(el('p','hint',`本次播放 ${Study.formatTime(s.playedSeconds)}（含重复）`));
        const spans=el('div','watch-ranges');for(const [start,end]of s.ranges)spans.append(action(`${time(start)} → ${time(end)}`,()=>send({type:'OPEN_WATCH',id:s.id,position:start}),'secondary'));details.append(spans);
      }else details.append(el('p','hint','B站仅返回此次停止位置。'));
      const top=el('div','watch-row'),stop=el('strong','watch-position',time(s.position));
      stop.title='停止位置';top.append(details,stop);box.append(top);
      if(s.syncStatus==='pending'&&db.settings.watchSyncMode==='auto')box.append(el('small','hint','待选择新学或复习'));
      const actions=el('div','actions');actions.append(action('继续播放',()=>send({type:'OPEN_WATCH',id:s.id}),'secondary'));
      for(const [target,label]of [['study','新学'],['review','复习']])if(c?.enabled&&c[`${target}Enabled`])actions.append(action(`设为${label}`,async()=>{
        const current=db.courses[s.courseId],cursor=current?.[`${target}Cursor`],old=current?.items.find(i=>i.id===cursor?.lessonId);
        const expectedCursor=JSON.stringify(cursor||null);
        if(!confirm(`将「${current.nickname}」的${label}位置从\n${old?old.title+' · '+time(cursor.position):'尚未设置'}\n更改为\n${s.video.title} · ${time(s.position)}？\n另一项进度保持不变。`))return;
        await send({type:'USE_WATCH_POSITION',id:s.id,mode:target,expectedCursor});db=Study.migrate(await send({type:'GET'}));feedback.textContent=`${label}位置已更新`;paint();
      }));
      box.append(actions);return box;
    }
    function paint(){
      const query=search.value.trim().toLowerCase();
      sync.checked=db.settings.watchSyncMode==='auto';
      let records=db.watchSessions.filter(s=>(!course.value||s.courseId===course.value)&&(!query||s.video.title.toLowerCase().includes(query))).sort((a,b)=>b.endedAt-a.endedAt||b.startedAt-a.startedAt||a.id.localeCompare(b.id));
      if(group.value==='latest'){const seen=new Set();records=records.filter(s=>{const key=`${s.courseId}|${s.video.id}`;if(seen.has(key))return false;seen.add(key);return true;});}
      count.textContent=`${records.length} ${group.value==='latest'?'个章节':'条记录'} · 合计保留最新50条`;
      list.replaceChildren();more.hidden=true;
      if(!records.length){list.append(el('p','empty','还没有符合条件的观看记录。从更新后实际播放的课程开始记录，也可主动刷新B站历史。'));return;}
      if(group.value!=='chapter'){
        let lastDay='';for(const s of records.slice(0,limit)){const day=new Date(s.endedAt).toLocaleDateString('zh-CN');if(group.value==='date'&&day!==lastDay){list.append(el('h3','watch-day',day));lastDay=day;}list.append(card(s));}
        more.hidden=records.length<=limit;
      }else{
        const groups=new Map();for(const s of records){const key=`${s.courseId}|${s.video.id}`;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(s);}
        const sorted=[...groups.entries()].sort(([,a],[,b])=>{
          if(a[0].courseId!==b[0].courseId)return (db.courses[a[0].courseId]?.nickname||a[0].courseId).localeCompare(db.courses[b[0].courseId]?.nickname||b[0].courseId,'zh-CN');
          const items=db.courses[a[0].courseId]?.items||[];return items.findIndex(i=>i.id===a[0].video.id)-items.findIndex(i=>i.id===b[0].video.id);
        });
        for(const [key,entries]of sorted.slice(0,limit)){
          const latest=entries[0],c=db.courses[latest.courseId],details=expandable(`chapter:${key}`,`${c?.nickname||'原课程'} · ${latest.video.title}`),summary=el('p','hint',`${entries.length} 条记录 · 上次位置 ${time(latest.position)} · ${when(latest.endedAt)}`);
          const contents=el('div');let visible=30;
          const fill=()=>{contents.replaceChildren(...entries.slice(0,visible).map(card));if(entries.length>visible)contents.append(action('显示此章节更早记录',()=>{visible+=30;fill();},'secondary'));};
          const onToggle=details.ontoggle;details.ontoggle=()=>{onToggle();if(details.open&&!contents.children.length)fill();};
          details.append(summary,contents);if(details.open)fill();list.append(details);
        }
        more.hidden=sorted.length<=limit;
      }
      more.textContent=group.value==='chapter'?'显示更多章节':'显示更早记录';
    }
    refresh.onclick=async()=>{refresh.disabled=true;feedback.textContent='正在读取B站最近60条历史…';try{
      const result=await send({type:'REFRESH_WATCH_HISTORY',courseId:course.value||undefined});db=Study.migrate(await send({type:'GET'}));paint();
      feedback.textContent=`已刷新：检查 ${result.scanned} 条历史，匹配 ${result.matched} 条，新增 ${result.added} 条。${db.settings.watchSyncMode==='auto'?`自动更新 ${result.updated} 处${result.pending?`，${result.pending} 条待选择`:''}。`:'当前手动更新，断点未自动更改。'}`;
    }catch(e){feedback.textContent=e.message;}finally{refresh.disabled=false;}};
    sync.onchange=async()=>{const value=sync.checked;sync.disabled=true;try{await send({type:'SETTINGS',settings:{watchSyncMode:value?'auto':'manual'}});db=Study.migrate(await send({type:'GET'}));paint();feedback.textContent=value?'已开启，已检查现有B站记录；以后刷新时自动更新。':'已改为手动更新';}catch(e){sync.checked=!value;feedback.textContent=e.message;}finally{sync.disabled=false;}};
    course.onchange=group.onchange=()=>{limit=30;paint();};search.oninput=()=>{limit=30;paint();};more.onclick=()=>{limit+=30;paint();};
    choices();paint();return {update(data){db=data;choices();paint();}};
  }
  root.WatchUI={mount};
})(globalThis);
