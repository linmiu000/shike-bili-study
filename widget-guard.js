(function(root){
  'use strict';
  if(root.WidgetGuard)return;
  let host=null;
  // Register before the site's player shortcuts, including capture listeners.
  for(const type of ['keydown','keypress','keyup'])root.addEventListener(type,e=>{
    const path=e.composedPath();
    if(!host||!path.includes(host))return;
    const target=path[0],dictionary=host.shadowRoot?.querySelector('#dictionary');
    if(!dictionary?.contains(target))return;
    e.stopImmediatePropagation();
    if(type==='keydown'&&e.key==='Enter'&&target.matches('input[type=search]')){
      if(e.isComposing||e.keyCode===229||target.dataset.composing==='true')return;
      e.preventDefault();if(!e.repeat)target.form?.requestSubmit();
    }
  },true);
  root.addEventListener('wheel',e=>{
    const path=e.composedPath();if(!host||!path.includes(host))return;
    e.stopImmediatePropagation();if(e.ctrlKey)return;
    // Consume the gesture even at the edge, so the page/player never receives it.
    e.preventDefault();
    const scroller=path.find(n=>{
      if(n===host||n?.nodeType!==1)return false;
      const style=root.getComputedStyle(n);
      return /auto|scroll/.test(style.overflowY)&&n.scrollHeight>n.clientHeight;
    });
    if(!scroller)return;
    const unit=e.deltaMode===1?16:e.deltaMode===2?scroller.clientHeight:1;
    scroller.scrollTop=Math.max(0,Math.min(scroller.scrollHeight-scroller.clientHeight,scroller.scrollTop+e.deltaY*unit));
    scroller.scrollLeft+=e.deltaX*unit;
  },{capture:true,passive:false});
  root.WidgetGuard={attach(value){host=value;}};
})(globalThis);
