(function(root){
  'use strict';
  const margin=12,minWidth=260,minHeight=240;
  const clamp=(v,low,high)=>Math.max(low,Math.min(high,v));
  function limits(vw,vh){return {width:Math.max(1,vw-2*margin),height:Math.max(1,vh-2*margin)};}
  function fit(size,vw,vh){const max=limits(vw,vh);return {width:clamp(size.width,Math.min(minWidth,max.width),max.width),height:clamp(size.height,Math.min(minHeight,max.height),max.height)};}
  function resize(rect,edge,dx,dy,vw,vh){
    const max=limits(vw,vh),minW=Math.min(minWidth,max.width),minH=Math.min(minHeight,max.height);
    let {left,top,width,height}=rect;const right=left+width,bottom=top+height;
    if(edge.includes('w')){left=clamp(rect.left+dx,margin,right-minW);width=right-left;}
    if(edge.includes('e'))width=clamp(rect.width+dx,minW,vw-margin-left);
    if(edge.includes('n')){top=clamp(rect.top+dy,margin,bottom-minH);height=bottom-top;}
    if(edge.includes('s'))height=clamp(rect.height+dy,minH,vh-margin-top);
    return {left,top,width,height};
  }
  function position(rect,vw,vh){return {x:clamp((rect.left-margin)/Math.max(1,vw-rect.width-2*margin),0,1),y:clamp((rect.top-margin)/Math.max(1,vh-rect.height-2*margin),0,1)};}
  const api={margin,minWidth,minHeight,fit,resize,position};root.WidgetLayout=api;if(typeof module!=='undefined')module.exports=api;
})(globalThis);
