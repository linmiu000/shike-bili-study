(function(root){
  'use strict';
  const sorted=nodes=>[...nodes].sort((a,b)=>a.time-b.time);
  function previous(nodes,position,chainTarget=null) {
    const limit=chainTarget===null?position-.7:chainTarget-.05;
    return sorted(nodes).filter(n=>n.time<limit).at(-1)||null;
  }
  function segment(nodes,position,a,b) {
    const ns=sorted(nodes),start=ns.find(n=>n.id===a),end=ns.find(n=>n.id===b);
    if(a||b)return start&&end&&end.time-start.time>.2?{start,end}:null;
    if(ns.length<2)return null;
    let index=ns.findLastIndex(n=>n.time<=position+.1);
    index=Math.max(0,Math.min(ns.length-2,index));
    return {start:ns[index],end:ns[index+1]};
  }
  function keyOf(event) {
    const key=/^Key[A-Z]$/.test(event.code||'')?event.code.slice(3):/^Digit\d$/.test(event.code||'')?event.code.slice(5):event.key?.toUpperCase();
    if(!/^[A-Z0-9]$/.test(key)||event.metaKey)return '';
    return [event.ctrlKey?'Ctrl':null,event.altKey?'Alt':null,event.shiftKey?'Shift':null,key].filter(Boolean).join('+');
  }
  function formatTime(seconds) {
    const ms=Math.max(0,Math.round((Number(seconds)||0)*1000)),s=Math.floor(ms/1000);
    return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}.${String(ms%1000).padStart(3,'0')}`;
  }
  const contains=(loop,time)=>time>=loop.start.time&&time<loop.end.time;
  function seekLoop(loop,time) {if(loop){loop.inside=contains(loop,time);loop.lastTime=time;}return loop;}
  function stepLoop(loop,time) {
    if(!loop)return false;
    const crossed=Number.isFinite(loop.lastTime)&&loop.lastTime<loop.end.time&&time>=loop.end.time;
    const jump=crossed&&(loop.inside||loop.lastTime<=loop.start.time);
    if(jump){loop.inside=true;loop.lastTime=loop.start.time;return true;}
    loop.inside=contains(loop,time);loop.lastTime=time;return false;
  }
  const api={sorted,previous,segment,keyOf,formatTime,contains,seekLoop,stepLoop};root.Listening=api;
  if(typeof module!=='undefined')module.exports=api;
})(globalThis);
