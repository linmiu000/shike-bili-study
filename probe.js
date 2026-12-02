(() => {
  'use strict';
  function report(){
    try {
      const player=window.player||window.bilibiliPlayer;
      const info=typeof player?.getVideoInfo==='function'?player.getVideoInfo():null;
      const cid=info?.cid||info?.videoData?.cid,bvid=info?.bvid||info?.videoData?.bvid;
      if(cid&&/^\d+$/.test(String(cid)))window.postMessage({source:'bili-study-player-v2',cid:String(cid),bvid:/^BV\w+$/.test(bvid||'')?bvid:null},location.origin);
    }catch{}
  }
  setInterval(report,800);report();
})();
