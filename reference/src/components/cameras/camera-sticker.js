// A camera shows its attached photo or video inside the screen, behind the transparent cut-out.
const CameraSticker={
  screen(d,m){
    const [left,top,width,height]=findSticker(m.cd).screen,box=el('div','screen');
    Object.assign(box.style,{left:left+'%',top:top+'%',width:width+'%',height:height+'%'});
    const video=m.pairType.startsWith('video'),x=el(video?'video':'img');x.src=m.pairUrl;x.draggable=false;box.append(x);d.append(box);
    if(!video)return;
    x.playsInline=true;x.loop=true;x.onplay=()=>d.classList.add('playing');x.onpause=()=>d.classList.remove('playing');
    const p=btn('▶',()=>{if(!swiped)x.paused?x.play():x.pause()},'play');p.setAttribute('aria-label','Play or pause');d.append(p);
  }
};
