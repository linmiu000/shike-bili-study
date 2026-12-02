(function(root){
  'use strict';
  const fonts={system:'system-ui,sans-serif',yahei:'"Microsoft YaHei",system-ui,sans-serif',song:'SimSun,"Songti SC",serif',kai:'KaiTi,STKaiti,serif'};
  const palettes={
    light:{'page-bg':'#f3f6ee',surface:'#edf3e8',soft:'#e2ecda',selected:'#d6e6cf',text:'#264238',muted:'#596e60',border:'#cbd8c1',accent:'#2c694f','on-accent':'#ffffff','button-bg':'#2c694f','course-divider':'#2c694f','input-bg':'#f5f8f0',focus:'#71a270','notice-bg':'#fff0d8','notice-text':'#7b581e','orb-bg':'#e6eee0',shadow:'#173b3026'},
    dark:{'page-bg':'#1d211f',surface:'#252b27',soft:'#2e3730',selected:'#334037',text:'#c5cdc6',muted:'#a0aba3',border:'#3c4740',accent:'#91ac9a','on-accent':'#d4ded6','button-bg':'#385343','course-divider':'#526459','input-bg':'#202522',focus:'#849c8d','notice-bg':'#363329','notice-text':'#c2b08a','orb-bg':'#2d3931',shadow:'#00000040'}
  };
  const applied=new WeakMap();
  function apply(target,settings,{widget=false,fullscreen=false}={}){
    const selected=settings.theme||'light',theme=selected==='auto'?(root.matchMedia?.('(prefers-color-scheme: dark)').matches?'dark':'light'):selected;
    const size=widget?(fullscreen?settings.fullscreenFontSize||16:(settings.fontSize||16)-2):settings.fontSize||16;
    const family=fonts[settings.fontFamily]||fonts.yahei,key=[theme,size,family,widget].join('|');
    if(applied.get(target)===key)return;applied.set(target,key);
    for(const [name,value]of Object.entries(palettes[theme]||palettes.light))target.style.setProperty(`--${name}`,value);
    target.style.setProperty('--ui-font',family);target.style.setProperty('--ui-size',`${size}px`);
    target.style.colorScheme=theme;target.dataset.theme=theme;
    if(!widget)target.style.fontSize=`${size}px`;
  }
  function watch(callback){root.matchMedia?.('(prefers-color-scheme: dark)').addEventListener('change',callback);}
  root.Appearance={apply,watch};
})(globalThis);
