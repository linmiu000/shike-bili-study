(function(root){
  'use strict';
  const array=v=>Array.isArray(v)?v:v==null?[]:[v];
  function clean(value,max=6000){
    return String(value??'').replace(/<\/?(?:b|i|em|strong|span|br|p|div|font|a|sup|sub)(?:\s[^>]*)?\s*\/?>/gi,'').replace(/&(?:nbsp|amp|quot|apos|lt|gt);/g,x=>({'&nbsp;':' ','&amp;':'&','&quot;':'"','&apos;':"'",'&lt;':'<','&gt;':'>'})[x]).replace(/\s+/g,' ').trim().slice(0,max);
  }
  function normalize(value){
    const word=String(value??'').trim().replace(/[’‘]/g,"'").replace(/\s+/g,' ').toLowerCase();
    if(!word||word.length>80||!/^[a-z\u3400-\u9fff]+(?:[-' ·][a-z\u3400-\u9fff]+)*$/.test(word))throw Error('请输入中文或英文词语，最多80个字符');
    return word;
  }
  function parse(raw,query){
    const meanings=[],etymologies=[],candidates=[],seen=new Set(),chinese=/[\u3400-\u9fff]/.test(query);
    function meaning(pos,text,source){
      text=clean(text);pos=clean(pos,80);if(!text)return;
      const key=`${pos}|${text}`;if(seen.has(key))return;seen.add(key);meanings.push({pos:pos||'—',text,source});
    }
    function example(english,chinese,source,sense=''){
      english=clean(english,1800);chinese=clean(chinese,1800);
      if(english)candidates.push({english,chinese,source:clean(source,120),sense:clean(sense,300)});
    }
    if(chinese){
      const inline=value=>array(value).map(v=>typeof v==='object'?v?.['#text']||'':String(v)).join('').trim();
      for(const w of array(raw?.ce?.word))for(const tr of array(w.trs))for(const line of array(tr.tr)){
        const english=clean(inline(line.l?.i));if(!english)continue;
        meaning(line.l?.pos,english,'有道汉英词典');
        const row=meanings.find(m=>m.text===english);if(row){row.english=english;row.translation=clean(line.l?.['#tran']);}
      }
      if(!meanings.length)for(const w of array(raw?.ce_new?.word))for(const tr of array(w.trs))for(const line of array(tr.tr)){
        for(const text of clean(inline(line.l?.i)).split(/[;；]/).filter(Boolean)){meaning('',text.trim(),'新汉英大辞典');meanings[meanings.length-1].english=text.trim();}
      }
    }
    for(const w of array(raw?.ec?.word))for(const tr of array(w.trs))for(const line of array(tr.tr))for(const text of array(line.l?.i)){
      const value=clean(text),m=value.match(/^([a-z]+(?:\.[a-z]+)?\.)\s*(.+)$/i);meaning(m?.[1]||'',m?.[2]||value,'有道词典');
    }
    for(const w of array(raw?.expand_ec?.word))for(const tr of array(w.transList)){
      const pos=tr.content?.detailPos||w.pos;meaning(pos,tr.trans,'有道详细释义');
      for(const sent of array(tr.content?.sents))example(sent.sentOrig||sent.sentSpeech,sent.sentTrans,sent.source,tr.trans);
    }
    for(const group of array(raw?.collins?.collins_entries))for(const entry of array(group.entries?.entry))for(const tr of array(entry.tran_entry)){
      meaning(tr.pos_entry?.pos_tips||tr.pos_entry?.pos,tr.tran,'柯林斯');
      for(const sent of array(tr.exam_sents?.sent))example(sent.eng_sent,sent.chn_sent,'柯林斯');
    }
    for(const sent of array(raw?.blng_sents_part?.['sentence-pair'])){
      const original=sent.sentence||sent['sentence-eng'],translation=sent['sentence-translation'];
      if(chinese)example(translation,original,sent.source);else example(original,translation,sent.source);
    }
    if(chinese)for(const w of array(raw?.ce_new?.word))for(const tr of array(w.trs))for(const line of array(tr.tr))for(const sent of array(line.exam)){
      const inline=value=>array(value).map(v=>typeof v==='object'?v?.['#text']||'':String(v)).join('').trim();
      example(inline(sent.i?.f?.l?.i),inline(sent.i?.n?.l?.i),'新汉英大辞典');
    }
    for(const lang of ['zh','en'])for(const etym of array(raw?.etym?.etyms?.[lang])){
      const text=clean(etym.value,5000);if(text&&!etymologies.some(e=>e.text===text))etymologies.push({text,source:clean(etym.source,120)});
    }
    // WordNet is a supplemental fallback for entries without Chinese dictionary coverage.
    if(!meanings.length)for(const group of array(raw?.ee?.word?.trs))for(const tr of array(group.tr))for(const text of array(tr.l?.i))meaning(group.pos,text,'WordNet（英文释义）');
    if(!meanings.length)throw Error('未查到这个词，请检查输入后重试');
    const examples=[],sentences=new Set();for(const e of candidates){const key=e.english.toLowerCase();if(sentences.has(key))continue;sentences.add(key);examples.push(e);if(examples.length===3)break;}
    // Prefer detailed Chinese senses, supplement missing senses without repeating the summary.
    const posGroup=pos=>/名词|^(?:n\.|cn\.|un\.|N-)/i.test(pos)?'n':/动词|^v/i.test(pos)?'v':/形容词|^adj|^a\./i.test(pos)?'adj':/副词|^adv/i.test(pos)?'adv':pos;
    const comparable=text=>text.replace(/[（(][^）)]*[）)]/g,'').replace(/[\s,，；;。．.、…<>《》“”"'\/\-]/g,'');
    const concise=[];
    function supplement(m){const text=comparable(m.text);if(!concise.some(old=>posGroup(old.pos)===posGroup(m.pos)&&comparable(old.text).includes(text)))concise.push(m);}
    for(const m of meanings.filter(m=>m.source==='有道详细释义'))supplement(m);
    for(const m of meanings.filter(m=>m.source==='有道词典'))for(const text of m.text.split(/[；;]/).filter(Boolean))supplement({...m,text:text.trim()});
    for(const m of meanings.filter(m=>m.source==='柯林斯')){
      const start=m.text.search(/[\u3400-\u9fff]/);if(start<0)continue;
      for(const text of m.text.slice(start).split(/[；;]/).filter(Boolean))supplement({...m,text:text.trim()});
    }
    const entry=array(raw.ec?.word)[0];
    return {word:chinese?query:clean(entry?.['return-phrase']?.l?.i||raw.expand_ec?.['return-phrase']||query,100),query,direction:chinese?'ce':'ec',meanings:chinese?meanings:concise.length?concise:meanings,etymologies,relatives:[],examples,source:'有道词典',url:`https://dict.youdao.com/result?word=${encodeURIComponent(query)}&lang=en`};
  }
  function familyCandidates(raw,query){
    const found=new Map();
    for(const group of array(raw?.rel_word?.rels))for(const item of array(group.rel?.words)){
      const word=clean(item.word,80).toLowerCase();
      if(!/^[a-z]+(?:[-'][a-z]+)*$/.test(word)||word===query)continue;
      const pos=clean(group.rel.pos,80),text=clean(item.tran,500),old=found.get(word);
      if(!old)found.set(word,{word,pos,text,source:'有道同根词'});
      else{if(pos&&!old.pos.split(' / ').includes(pos))old.pos+=' / '+pos;if(text&&!old.text.includes(text))old.text+='；'+text;}
    }
    return [...found.values()].slice(0,10);
  }
  function commonScore(raw){
    const labels=array(raw?.ec?.exam_type);
    return labels.some(x=>/初中|高中/.test(x))?3:labels.includes('CET4')?2:labels.includes('CET6')?1:0;
  }
  const sources=['youdao','oxford','wordnet'];
  function validSource(source='youdao'){if(!sources.includes(source))throw Error('请选择可用的词典来源');return source;}
  function decodeHTML(value){
    const entities={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',ndash:'–',mdash:'—',lsquo:'‘',rsquo:'’',ldquo:'“',rdquo:'”',hellip:'…',thinsp:' ',shy:'',copy:'©',reg:'®'};
    return String(value).replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi,(all,key)=>{
      if(key[0]!=='#')return entities[key]??all;const n=key[1].toLowerCase()==='x'?parseInt(key.slice(2),16):Number(key.slice(1));return n>0&&n<=0x10ffff?String.fromCodePoint(n):'';
    });
  }
  // Read the public entry as text only. No provider HTML, scripts or event attributes reach the page.
  function parseOxford(html,query,url){
    const tree={children:[]},stack=[tree];
    html=String(html).slice(0,2000000).replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,'');
    for(const token of html.match(/<!--[\s\S]*?-->|<![^>]*>|<\/?[a-z][^>]*>|[^<]+|</gi)||[]){
      if(token.startsWith('<!'))continue;
      if(token.startsWith('</')){const tag=token.match(/^<\/([\w-]+)/)?.[1].toLowerCase();for(let i=stack.length-1;i>0;i--)if(stack[i].tag===tag){stack.length=i;break;}continue;}
      if(token.startsWith('<')&&/^<[a-z]/i.test(token)){
        const tag=token.match(/^<([\w-]+)/)[1].toLowerCase(),attrs={};
        for(const m of token.matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g))if(['class','id','href','title','unbox'].includes(m[1]))attrs[m[1]]=decodeHTML(m[2]??m[3]??m[4]);
        const node={tag,attrs,children:[],parent:stack.at(-1)};stack.at(-1).children.push(node);
        if(!/^(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/.test(tag)&&!token.endsWith('/>'))stack.push(node);
      }else stack.at(-1).children.push(decodeHTML(token));
    }
    const has=(n,c)=>typeof n==='object'&&n.attrs?.class?.split(/\s+/).includes(c);
    function all(node,test){const found=[];function visit(n){if(typeof n!=='object')return;if(test(n))found.push(n);for(const c of n.children||[])visit(c);}visit(node);return found;}
    const text=n=>typeof n==='string'?n:(n?.children||[]).map(text).join(n?.tag==='br'?' ':'');
    const value=n=>clean(text(n),10000).replace(/[\u200b\u00ad]/g,'');
    const entry=all(tree,n=>n.attrs?.id==='entryContent')[0],head=entry&&all(entry,n=>has(n,'headword'))[0];
    if(!head)throw Error('牛津词典暂时无法读取这个词，请尝试官网或切换词典');
    const word=value(head),pos=value(all(entry,n=>has(n,'pos'))[0]),meanings=[],seen=new Set();
    const senseOf=n=>{for(let p=n.parent;p&&p!==entry;p=p.parent)if(has(p,'sense')||has(p,'subsense'))return p;return entry;};
    for(const def of all(entry,n=>has(n,'def'))){
      const meaning=value(def),sense=senseOf(def),key=pos+'|'+meaning;if(!meaning||seen.has(key))continue;seen.add(key);
      const labels=(sense.children||[]).filter(n=>has(n,'grammar')||has(n,'labels')||has(n,'cf')).map(value).filter(Boolean).join(' ');
      const examples=[...new Set(all(sense,n=>(has(n,'x')||has(n,'unx'))&&senseOf(n)===sense).map(value).filter(Boolean))];
      meanings.push({pos:pos||'—',text:meaning,labels,examples:examples.slice(0,30),source:'Oxford Advanced Learner’s Dictionary'});
    }
    if(!meanings.length)throw Error('牛津词典未返回可用释义，请尝试官网或切换词典');
    const etymologies=all(entry,n=>n.attrs?.unbox==='wordorigin').map(n=>({text:value(all(n,c=>has(c,'body'))[0]||n),source:'Oxford Advanced Learner’s Dictionary'}));
    const phonetics=[...new Set(all(entry,n=>has(n,'phon')).map(value).filter(Boolean))].join(' · ');
    const links=[];
    for(const a of all(tree,n=>n.tag==='a'&&n.attrs?.href&&n.attrs?.title)){
      if(!a.attrs.title.toLowerCase().startsWith(word.toLowerCase()+' '))continue;
      try{const link=new URL(a.attrs.href,url);if(link.origin==='https://www.oxfordlearnersdictionaries.com'&&link.pathname.startsWith('/definition/english/')&&link.href!==url&&/ definition$/i.test(a.attrs.title))links.push(link.href);}catch{}
    }
    return {word,query,direction:'ee',native:true,dictionaryId:'oxford',source:'牛津高阶英英词典',url,phonetics,meanings,etymologies,examples:[],relatives:[],relatedURLs:[...new Set(links)].slice(0,3)};
  }
  function parseWordNet(raw,query){
    const entry=raw?.ee?.word,meanings=[];
    for(const group of array(entry?.trs))for(const tr of array(group.tr))for(const line of array(tr.l?.i)){
      const text=clean(line);if(!text)continue;
      const examples=array(tr.exam?.i?.f?.l).flatMap(l=>array(l.i)).map(x=>clean(x)).filter(Boolean);
      const synonyms=array(tr['similar-words']).map(w=>clean(w.similar)).filter(Boolean);
      meanings.push({pos:clean(group.pos,80)||'—',text,examples,synonyms,source:'WordNet（经有道词典）'});
    }
    if(!meanings.length)throw Error('WordNet 未查到这个词，请尝试有道或牛津词典');
    return {word:clean(entry?.['return-phrase']?.l?.i||query),query,direction:'ee',native:true,dictionaryId:'wordnet',source:'WordNet 英英词典（经有道）',url:`https://dict.youdao.com/result?word=${encodeURIComponent(query)}&lang=en`,phonetics:clean(entry.phone,200),meanings,etymologies:[],examples:[],relatives:[]};
  }
  function createLookup(fetcher=(...args)=>root.fetch(...args)){
    const cache=new Map(),pending=new Map(),rawCache=new Map(),rawPending=new Map();
    async function readRaw(word,timeout=10000){
      const old=rawCache.get(word);if(old&&Date.now()-old.at<86400000)return old.raw;
      if(rawPending.has(word))return rawPending.get(word);
      const request=(async()=>{
        let response;try{response=await fetcher(`https://dict.youdao.com/jsonapi?q=${encodeURIComponent(word)}`,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(timeout)});}catch{throw Error('查词连接失败，请检查网络后重试');}
        if(!response.ok)throw Error('词典暂时不可用，请稍后重试');
        let raw;try{raw=await response.json();}catch{throw Error('词典返回异常，请稍后重试');}
        // Keep only dictionary fields used here, not the provider's large HTML/media payloads.
        raw=Object.fromEntries(['ec','ce','ce_new','expand_ec','collins','blng_sents_part','etym','ee','rel_word'].filter(k=>raw?.[k]!==undefined).map(k=>[k,raw[k]]));
        rawCache.delete(word);rawCache.set(word,{at:Date.now(),raw});while(rawCache.size>50)rawCache.delete(rawCache.keys().next().value);return raw;
      })();rawPending.set(word,request);try{return await request;}finally{rawPending.delete(word);}
    }
    async function oxfordPage(word,url,timeout=10000){
      let response;try{response=await fetcher(url,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(timeout)});}catch{throw Error('牛津词典连接失败，请尝试官网或切换词典');}
      if(!response.ok)throw Error('牛津词典暂时不可用，请尝试官网或切换词典');
      return parseOxford(await response.text(),word,response.url||url);
    }
    return async function lookup(input,source='youdao'){
      const word=normalize(input);validSource(source);
      if(source!=='youdao'&&/[\u3400-\u9fff]/.test(word))throw Error('这个词典仅支持英文；请先用有道查中文，再点击对应英文词');
      const key=source+':'+word,old=cache.get(key);if(old&&Date.now()-old.at<86400000)return old.data;
      if(pending.has(key))return pending.get(key);
      const request=(async()=>{
        let raw,data;
        if(source==='oxford'){
          data=await oxfordPage(word,`https://www.oxfordlearnersdictionaries.com/definition/english/${encodeURIComponent(word.replace(/ /g,'-'))}`);
          const more=await Promise.allSettled(data.relatedURLs.map(url=>oxfordPage(word,url,5000)));
          for(const result of more){if(result.status==='fulfilled'&&result.value.word.toLowerCase()===data.word.toLowerCase()){
            for(const m of result.value.meanings)if(!data.meanings.some(x=>x.pos===m.pos&&x.text===m.text))data.meanings.push(m);
            for(const e of result.value.etymologies)if(!data.etymologies.some(x=>x.text===e.text))data.etymologies.push(e);
          }else data.notice='部分词性暂未载入，可在官网查看。';}delete data.relatedURLs;
        }else{
          raw=await readRaw(word);try{data=source==='wordnet'?parseWordNet(raw,word):{...parse(raw,word),dictionaryId:'youdao'};}catch(e){rawCache.delete(word);throw e;}
        }
        const family=source==='youdao'&&data.direction==='ec'?familyCandidates(raw,word):[],matches=[];
        // Optional family enrichment has a single short deadline and never fails the definition.
        let index=0;const deadline=Date.now()+3500;
        const enrichment=Promise.all(Array.from({length:Math.min(3,family.length)},async()=>{
          while(index<family.length&&Date.now()<deadline){
            const item=family[index++];try{
              const other=await readRaw(item.word,Math.max(1,deadline-Date.now()));
              const score=commonScore(other),head=clean(array(other?.ec?.word)[0]?.['return-phrase']?.l?.i||item.word).toLowerCase();
              if(score&&head===item.word)matches.push({...item,score});
            }catch{}
          }
        }));
        if(family.length){let timer;try{await Promise.race([enrichment,new Promise(resolve=>{timer=setTimeout(resolve,3500);})]);}finally{clearTimeout(timer);}}
        data.relatives=matches.sort((a,b)=>b.score-a.score||family.findIndex(i=>i.word===a.word)-family.findIndex(i=>i.word===b.word)).slice(0,5);
        cache.delete(key);cache.set(key,{at:Date.now(),data});while(cache.size>50)cache.delete(cache.keys().next().value);return data;
      })();pending.set(key,request);try{return await request;}finally{pending.delete(key);}
    };
  }
  const api={normalize,clean,parse,createLookup,familyCandidates,commonScore,validSource,parseOxford,parseWordNet};root.Dictionary=api;if(typeof module!=='undefined')module.exports=api;
})(globalThis);
