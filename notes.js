(function(root){
  'use strict';
  function mount(container,{db:initial,context={},send}){
    let db=initial,editingId=null,dirty=false,video=context.video||null;
    const el=Forms.element,form=el('form','note-form'),feedback=el('p','form-message'),list=el('div','note-list');
    const field=(label,input)=>{const wrap=el('label','field');wrap.append(el('span','',label),input);return wrap;};
    const toolbar=el('div','heading'),title=el('h2','','备注'),fresh=el('button','secondary','新建备注');fresh.type='button';toolbar.append(title,fresh);
    form.id='note-editor';form.hidden=true;fresh.setAttribute('aria-controls',form.id);feedback.setAttribute('role','status');feedback.setAttribute('aria-live','polite');
    function showEditor(open){form.hidden=!open;fresh.textContent=open?'收起添加框':'新建备注';fresh.setAttribute('aria-expanded',String(open));}
    const course=el('select'),chapterWrap=el('div'),category=el('select'),custom=el('input'),text=el('textarea'),position=el('input'),link=el('input');
    link.type='checkbox';custom.placeholder='输入自定义分类';custom.maxLength=30;custom.hidden=true;text.rows=4;text.maxLength=5000;text.required=true;text.placeholder='知识点、需要回听的原因，或待办事项';position.placeholder='分:秒';
    const categoryRow=el('div','cursor-fields'),customWrap=field('自定义分类',custom);categoryRow.append(field('分类',category),customWrap);
    const linkLabel=el('label','check');linkLabel.append(link,document.createTextNode('关联视频位置（定位时保留学习断点）'));
    const save=el('button','','保存备注'),cancel=el('button','quiet','取消编辑');save.type='submit';cancel.type='button';cancel.hidden=true;
    const actions=el('div','actions');actions.append(save,cancel);
    form.append(field('所属课程（可不关联）',course),chapterWrap,categoryRow,field('内容',text),linkLabel,field('视频时间',position),actions);
    const filters=el('div','note-filters'),filterCourse=el('select'),filterCategory=el('select'),query=el('input'),showDone=el('input');query.type='search';query.placeholder='搜索备注内容';showDone.type='checkbox';const doneLabel=el('label','check');doneLabel.append(showDone,document.createTextNode('显示已完成'));filters.append(filterCourse,filterCategory,query,doneLabel);
    const sort=el('select');sort.setAttribute('aria-label','备注排序');
    for(const [value,label]of [['updated-desc','最近修改在前'],['created-desc','创建时间：从新到旧'],['created-asc','创建时间：从旧到新']])option(sort,value,label);
    sort.value=db.settings.noteSort;filters.append(sort);
    container.replaceChildren(toolbar,form,feedback,filters,list);
    function option(select,value,label){const o=el('option','',label);o.value=value;select.append(o);}
    function choices(){
      for(const [select,all] of [[course,'不关联课程'],[filterCourse,'全部课程']]){const prev=select.value;select.replaceChildren();option(select,'',all);for(const c of Object.values(db.courses))option(select,c.id,c.nickname||c.title);select.value=prev;}
      const prevFilter=filterCategory.value;filterCategory.replaceChildren();option(filterCategory,'','全部分类');for(const c of db.noteCategories)option(filterCategory,c,c);filterCategory.value=prevFilter;
      if(!dirty){const prev=category.value;category.replaceChildren();for(const c of db.noteCategories)option(category,c,c);option(category,'__custom__','自定义分类');category.value=db.noteCategories.includes(prev)?prev:db.noteCategories[0];}
    }
    let picker;
    function chapters(selected){
      const c=db.courses[course.value],items=(c?.items||video)?[...(c?.items||[video])]:[];
      picker=Forms.chapterPicker(items,{label:'关联章节',value:selected||video?.id||'',onChange(id){video=items.find(i=>i.id===id)||null;link.checked=!!video;position.value='0:00.000';dirty=true;}});
      chapterWrap.replaceChildren(field('关联章节',picker.wrap));chapterWrap.hidden=!items.length;
    }
    function reset(note){
      editingId=note?.id||null;dirty=false;choices();course.value=note?.courseId||context.courseId||'';
      video=note?.video||context.video||null;if(course.value&&video&&!db.courses[course.value]?.items.some(i=>i.id===video.id))video=null;
      chapters(video?.id);const cat=note?.category||context.category||'其他';category.value=db.noteCategories.includes(cat)?cat:'__custom__';custom.hidden=category.value!=='__custom__';customWrap.hidden=custom.hidden;categoryRow.style.gridTemplateColumns=custom.hidden?'1fr':'1fr 1fr';custom.value=custom.hidden?'':cat;
      text.value=note?.text||'';position.value=Listening.formatTime(note?.position??context.position??0);link.checked=!!video;cancel.hidden=!editingId;save.textContent=editingId?'保存修改':'保存备注';feedback.textContent='';
    }
    function action(label,fn,cls='quiet'){const b=el('button',cls,label);b.type='button';b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){feedback.textContent=e.message;}finally{b.disabled=false;}};return b;}
    async function reload(){db=Study.migrate(await send({type:'GET'}));choices();paint();}
    function paint(){
      list.replaceChildren();const search=query.value.trim().toLowerCase();
      const belongs=(n,id)=>n.courseId===id||!n.courseId&&db.courses[id]?.items.some(i=>i.id===n.video?.id);
      const by=sort.value==='updated-desc'?'updatedAt':'createdAt',direction=sort.value==='created-asc'?1:-1;
      const notes=db.notes.filter(n=>!n.deletedAt&&(showDone.checked||!n.done)&&(!filterCourse.value||belongs(n,filterCourse.value))&&(!filterCategory.value||n.category===filterCategory.value)&&(!search||`${n.text} ${n.video?.title||''}`.toLowerCase().includes(search))).sort((a,b)=>direction*((a[by]||a.createdAt||0)-(b[by]||b.createdAt||0))||String(a.id).localeCompare(String(b.id)));
      if(!notes.length)list.append(el('p','empty','这里还没有符合条件的备注。'));
      for(const note of notes){
        const card=el('article','note-card'),head=el('div','heading'),date=el('span','muted',`${by==='createdAt'?'创建':'修改'} ${new Date(note[by]||note.createdAt).toLocaleDateString('zh-CN')}`);date.title=`创建：${new Date(note.createdAt).toLocaleString('zh-CN')}；修改：${new Date(note.updatedAt).toLocaleString('zh-CN')}`;head.append(el('strong','',`${note.done?'已完成 · ':''}${note.category}`),date);
        const c=db.courses[note.courseId]||Object.values(db.courses).find(c=>c.items.some(i=>i.id===note.video?.id)),label=[c?.nickname||'',note.video?.title||'',note.video?Listening.formatTime(note.position):''].filter(Boolean).join(' · ');
        card.append(head,el('p','note-body',note.text));if(label)card.append(el('p','hint',label));
        const buttons=el('div','actions');if(note.video)buttons.append(action('定位视频',()=>send({type:'OPEN_NOTE',id:note.id}),'secondary'));
        buttons.append(action('编辑',()=>{if(dirty&&!confirm('放弃尚未保存的备注修改？'))return;reset(note);showEditor(true);form.scrollIntoView({block:'center'});}),action(note.done?'标为未完成':'标为完成',async()=>{await send({type:'NOTE',action:'done',id:note.id,done:!note.done});await reload();}),action('移除',async()=>{
          await send({type:'NOTE',action:'remove',id:note.id});await reload();feedback.replaceChildren(document.createTextNode('已移除，可撤销。'),action('撤销',async()=>{await send({type:'NOTE',action:'restore',id:note.id});await reload();feedback.textContent='已恢复备注';}));
        }));card.append(buttons);list.append(card);
      }
    }
    course.onchange=()=>{video=db.courses[course.value]?.items[0]||null;chapters(video?.id);link.checked=!!video;position.value='0:00.000';dirty=true;};
    category.onchange=()=>{custom.hidden=category.value!=='__custom__';customWrap.hidden=custom.hidden;categoryRow.style.gridTemplateColumns=custom.hidden?'1fr':'1fr 1fr';dirty=true;};form.addEventListener('input',()=>dirty=true);form.addEventListener('change',()=>dirty=true);
    for(const control of [filterCourse,filterCategory,showDone])control.onchange=paint;query.oninput=paint;
    sort.onchange=async()=>{paint();try{await send({type:'SETTINGS',settings:{noteSort:sort.value}});}catch(e){feedback.textContent=e.message;sort.value=db.settings.noteSort;paint();}};
    fresh.onclick=()=>{showEditor(form.hidden);if(!form.hidden)text.focus();};
    cancel.onclick=()=>{if(dirty&&!confirm('放弃尚未保存的备注修改？'))return;reset();showEditor(false);};
    form.onsubmit=async e=>{e.preventDefault();save.disabled=true;try{
      const related=link.checked?video:null;await send({type:'NOTE',action:'save',id:editingId||undefined,text:text.value,category:category.value==='__custom__'?custom.value:category.value,courseId:course.value||null,video:related,position:related?Study.parseTime(position.value):0});dirty=false;await reload();reset();showEditor(false);feedback.textContent='备注已保存';
    }catch(error){feedback.textContent=error.message;}finally{save.disabled=false;}};
    reset();showEditor(false);paint();return {update(data){db=data;sort.value=db.settings.noteSort;choices();paint();},get dirty(){return dirty;}};
  }
  root.NotesUI={mount};
})(globalThis);
