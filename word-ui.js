(function(root){
  'use strict';
  function mount(container,{send,onLayout=()=>{}}){
    const doc=container.ownerDocument,el=(tag,cls,text)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
    const form=el('form','word-search'),input=el('input'),submit=el('button','word-submit','查词'),history=el('nav','word-history'),feedback=el('p','word-feedback'),details=el('details','word-result'),summary=el('summary'),scroll=el('div','word-content');
    input.type='search';input.placeholder='中文 / 英文 / 短语';input.autocomplete='off';input.maxLength=80;input.spellcheck=false;input.setAttribute('aria-label','查中文或英文词语');input.title='按回车查询下方选定的词典';submit.type='submit';history.setAttribute('aria-label','最近5次查词');history.hidden=true;feedback.setAttribute('role','status');feedback.setAttribute('aria-live','polite');details.hidden=true;details.append(summary,scroll);form.append(input,submit);
    const picker=el('div','word-dictionary'),label=el('label'),sourceSelect=el('select'),official=el('a','word-source','官网 ↗');
    sourceSelect.setAttribute('aria-label','词典来源');for(const [value,text]of [['youdao','有道词典'],['oxford','牛津高阶 · 英英'],['wordnet','WordNet · 英英']]){const option=el('option','',text);option.value=value;sourceSelect.append(option);}label.append(doc.createTextNode('词典 '),sourceSelect);official.target='_blank';official.rel='noopener noreferrer';picker.append(label,official);container.replaceChildren(form,history,feedback,details,picker);
    let generation=0,historyVersion=0,sourceVersion=0;
    function updateOfficial(){const word=input.value.trim();official.href=sourceSelect.value==='oxford'?`https://www.oxfordlearnersdictionaries.com/definition/english/${encodeURIComponent(word.toLowerCase().replace(/\s+/g,'-'))}`:`https://dict.youdao.com/result?word=${encodeURIComponent(word)}&lang=en`;}
    function setSource(value){if(!['youdao','oxford','wordnet'].includes(value))return;sourceSelect.value=value;updateOfficial();}
    setSource('youdao');input.addEventListener('input',updateOfficial);
    sourceSelect.onchange=()=>{
      const version=++sourceVersion,source=sourceSelect.value;++generation;details.hidden=true;feedback.textContent='';submit.textContent='查词';updateOfficial();onLayout();
      send({type:'SET_WORD_SOURCE',source}).catch(()=>{if(version===sourceVersion&&!feedback.textContent)feedback.textContent='词典选择未能记住，下次可重新选择';});
      if(input.value.trim())form.requestSubmit();
    };
    function search(word){input.value=word;form.requestSubmit();}
    function wordButton(word,cls='word-link'){const button=el('button',cls,word);button.type='button';button.onclick=()=>search(word);return button;}
    function setHistory(words){
      historyVersion++;history.replaceChildren();
      const recent=[...new Set((Array.isArray(words)?words:[]).filter(w=>typeof w==='string'&&w.length<=80))].slice(0,5);
      for(const word of recent){const button=wordButton(word,'word-recent');button.title=`重新查询：${word}`;history.append(button);}
      history.hidden=!recent.length;onLayout();
    }
    input.addEventListener('compositionstart',()=>{input.dataset.composing='true';});
    input.addEventListener('compositionend',()=>{delete input.dataset.composing;});
    // Fallback for standalone mounts; the early window guard handles the video page.
    form.addEventListener('keydown',e=>{
      e.stopPropagation();if(e.key!=='Enter'||e.target!==input||e.isComposing||e.keyCode===229||input.dataset.composing==='true')return;
      e.preventDefault();if(!e.repeat)form.requestSubmit();
    });
    for(const type of ['keypress','keyup'])form.addEventListener(type,e=>e.stopPropagation());
    function section(title){const n=el('section','word-section');n.append(el('h3','',title));scroll.append(n);return n;}
    function paint(data){
      summary.textContent=data.word;scroll.replaceChildren();
      if(data.phonetics)scroll.append(el('p','word-muted',data.phonetics));
      const defs=section(data.direction==='ce'?'英文对应词':'词性与释义');
      for(const m of data.meanings){
        const row=el('p','word-meaning'),pos=el('strong','',m.pos);row.append(pos,doc.createTextNode(' '));
        if(m.english){row.append(wordButton(m.english));if(m.translation)row.append(el('span','word-gloss',' '+m.translation));}
        else row.append(doc.createTextNode(m.text));row.title=m.source;defs.append(row);
        if(data.native){
          if(m.labels)defs.append(el('small','word-muted',m.labels));
          if(m.examples?.length){const list=el('ul','word-native-examples');for(const text of m.examples)list.append(el('li','',text));defs.append(list);}
          if(m.synonyms?.length)defs.append(el('p','word-muted','近义词：'+m.synonyms.join(', ')));
        }
      }
      if(data.direction==='ce')defs.append(el('small','word-muted','点击英文词查看释义、词根和例句'));
      else if(!data.native){
        const roots=section('词根与词源');
        if(!data.etymologies.length)roots.append(el('p','word-muted','词典暂无词根或词源资料'));
        for(const e of data.etymologies){roots.append(el('p','',e.text));if(e.source)roots.append(el('small','word-muted',e.source));}
        const relatives=el('div','word-relatives');relatives.append(el('h3','','常用同根词'));
        relatives.title='来源：有道同根词；优先基础、四级及六级词汇，并非语料词频排名';
        if(!data.relatives?.length)relatives.append(el('p','word-muted','暂无可核实的常用同根词'));
        for(const r of data.relatives||[]){const row=el('p');row.append(wordButton(r.word),doc.createTextNode(` ${r.pos} ${r.text}`));row.title=r.source;relatives.append(row);}
        roots.append(relatives);
      }
      if(data.native&&data.etymologies?.length){const origin=section('词源');for(const e of data.etymologies)origin.append(el('p','',e.text));}
      if(!data.native){const examples=section('例句');
        if(!data.examples.length)examples.append(el('p','word-muted','词典暂无例句'));
        else{const list=el('ol');for(const e of data.examples){const item=el('li');item.append(el('p','',e.english));if(e.chinese)item.append(el('p','word-muted',e.chinese));item.title=[e.sense,e.source].filter(Boolean).join(' · ');list.append(item);}examples.append(list);if(data.examples.length<3)examples.append(el('small','word-muted',`词典仅返回 ${data.examples.length} 条可用例句`));}
      }
      if(data.notice)scroll.append(el('p','word-muted',data.notice));
      const source=el('a','word-source',`来源：${data.source||'有道词典'} ↗`);source.href=data.url;source.target='_blank';source.rel='noopener noreferrer';scroll.append(source);scroll.scrollTop=0;details.hidden=false;details.open=true;onLayout();
    }
    form.onsubmit=async e=>{e.preventDefault();e.stopPropagation();if(input.dataset.composing==='true')return;const request=++generation,word=input.value.trim();if(!word){feedback.textContent='请输入中文或英文词语';input.focus();return;}feedback.textContent='查询中…';submit.textContent='查询中';details.hidden=true;onLayout();
      updateOfficial();try{const result=await send({type:'LOOKUP_WORD',word,source:sourceSelect.value});if(request!==generation)return;paint(result);if(result.history)setHistory(result.history);feedback.textContent=result.historyError||'';}
      catch(error){if(request===generation){feedback.textContent=error.message;details.hidden=true;onLayout();}}
      finally{if(request===generation)submit.textContent='查词';}
    };
    details.ontoggle=onLayout;
    const version=historyVersion;Promise.resolve().then(()=>send({type:'GET_WORD_HISTORY'})).then(words=>{if(version===historyVersion)setHistory(words);}).catch(()=>{});
    Promise.resolve().then(()=>send({type:'GET_WORD_SOURCE'})).then(value=>{if(sourceVersion===0&&generation===0)setSource(value);}).catch(()=>{});
    return {form,input,details,setHistory,sourceSelect};
  }
  root.WordUI={mount};
})(globalThis);
