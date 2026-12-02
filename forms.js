(function(root){
  'use strict';
  function element(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;}
  function chapterPicker(items,{label='选择章节',value='',optional=true,onChange=()=>{}}={}) {
    const wrap=element('div','chapter-picker'),search=element('input'),select=element('select');
    search.type='search';search.placeholder='搜索标题或目录序号';search.setAttribute('aria-label',`${label}搜索`);
    select.setAttribute('aria-label',label);let selected=value;
    function paint(){
      const query=search.value.trim().toLowerCase();select.replaceChildren();
      if(optional){const o=element('option','','尚未设置');o.value='';select.append(o);}
      for(const [index,item] of items.entries())if(!query||item.id===selected||String(index+1)===query||item.title.toLowerCase().includes(query)){
        const o=element('option','',`${index+1} · ${item.title}`);o.value=item.id;select.append(o);
      }
      select.value=selected;
    }
    search.oninput=paint;select.onchange=()=>{selected=select.value;onChange(selected);};
    wrap.append(select,search);paint();
    return {wrap,select,search,get value(){return selected;},set(value){selected=value;search.value='';paint();}};
  }
  function courseForm(course,{onSave,onHistory,initialize=false}={}) {
    const form=element('form','course-form'),message=element('p','form-message');
    const field=(label,input)=>{const wrap=element('label','field');wrap.append(element('span','',label),input);return wrap;};
    const name=element('input');name.value=course.nickname||course.title;name.maxLength=60;name.required=true;form.append(field('课程简称',name));
    function toggle(label,value){const input=element('input');input.type='checkbox';input.checked=value;const wrap=element('label','check');wrap.append(input,document.createTextNode(label));form.append(wrap);let changed=false;input.addEventListener('change',()=>changed=true);return {input,get changed(){return changed;},commit(){changed=false;}};}
    const studyOn=toggle('记录新学进度',course.studyEnabled!==false),reviewOn=toggle('启用复习',course.reviewEnabled!==false);
    const noteOnly=element('p','hint','两项都关闭时，仅用于备注；已有进度保留。');form.append(noteOnly);
    function cursorField(label,cursor){
      const row=element('div','cursor-fields'),time=element('input');time.placeholder='分:秒';time.value=Listening.formatTime(cursor?.position||0);let changed=false;
      const picker=chapterPicker(course.items,{label,value:cursor?.lessonId||'',onChange(){changed=true;time.value='0:00.000';}});
      row.append(field(label,picker.wrap),field('时间位置',time));form.append(row);time.addEventListener('input',()=>changed=true);
      return {row,commit(){changed=false;},set(c){picker.set(c.lessonId);time.value=Listening.formatTime(c.position);changed=true;},read(){
        if(!initialize&&!changed)return undefined;if(!picker.value)return null;
        const item=course.items.find(i=>i.id===picker.value),position=Study.parseTime(time.value);
        if(!item||position>item.duration)throw Error(`「${label}」时间超过视频长度`);return {lessonId:item.id,position};
      }};
    }
    const study=cursorField('新学章节',course.studyCursor),review=cursorField('复习章节',course.reviewCursor);
    const seed=element('input');seed.type='checkbox';const seedLabel=element('label','check');seedLabel.append(seed,document.createTextNode('新学位置之前的章节都已学过（仅顺序学习时勾选）'));form.append(seedLabel);
    const actions=element('div','actions'),save=element('button','','保存课程设置');save.type='submit';actions.append(save);
    let touched=false;form.addEventListener('input',()=>touched=true);form.addEventListener('change',()=>touched=true);
    let historyButton;
    if(onHistory){historyButton=element('button','secondary','读取B站历史预填新学');historyButton.type='button';historyButton.onclick=async()=>{historyButton.disabled=true;try{await loadHistory(false);}finally{historyButton.disabled=false;}};actions.append(historyButton);}
    function visibility(){study.row.hidden=!studyOn.input.checked;review.row.hidden=!reviewOn.input.checked;seedLabel.hidden=!studyOn.input.checked;if(historyButton)historyButton.hidden=!studyOn.input.checked;noteOnly.textContent=!studyOn.input.checked&&!reviewOn.input.checked?'仅用于备注，原进度保留。':'关闭某项只停止记录与展示，不删除已有进度。';}
    studyOn.input.addEventListener('change',visibility);reviewOn.input.addEventListener('change',visibility);visibility();
    form.append(message,actions);
    async function loadHistory(auto){
      if(auto&&!studyOn.input.checked)return;message.textContent='正在尝试读取B站历史，可随时手动设置。';
      try{const result=await onHistory();if(result&&(!auto||!touched)){study.set(result);message.textContent='已预填最近观看位置，请确认它属于新学。';}else message.textContent=result?'保留你正在编辑的位置，未自动覆盖。':'最近60条历史里未找到此课程，请手动选择。';}
      catch(e){message.textContent=e.message;}
    }
    form.onsubmit=async e=>{e.preventDefault();save.disabled=true;try{
      await onSave({nickname:name.value,studyEnabled:initialize||studyOn.changed?studyOn.input.checked:undefined,reviewEnabled:initialize||reviewOn.changed?reviewOn.input.checked:undefined,studyCursor:studyOn.input.checked?study.read():undefined,reviewCursor:reviewOn.input.checked?review.read():undefined,seedEarlier:studyOn.input.checked&&seed.checked});study.commit();review.commit();studyOn.commit();reviewOn.commit();message.textContent='已保存';
    }catch(error){message.textContent=error.message;}finally{save.disabled=false;}};
    return {form,loadHistory};
  }
  root.Forms={courseForm,chapterPicker,element};
})(globalThis);
