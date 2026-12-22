// One CD on a page. Moving, resizing, pinching and layering come from the shared item code.
const Sticker={
  decorate(d,m){
    const kind=m.cd.split('-')[0];d.classList.add('cd','k-'+kind);if(findSticker(m.cd).screen)d.classList.add('has-screen');
    if(m.label)d.append(el('span','track',m.label));
    if(!m.pairUrl)return;
    if(findSticker(m.cd).screen&&!m.pairType.startsWith('audio'))return CameraSticker.screen(d,m);
    if(m.pairType.startsWith('image')){const t=el('img','pair');t.src=m.pairUrl;t.draggable=false;d.append(t);return}
    const a=el(m.pairType.startsWith('video')?'video':'audio');a.src=m.pairUrl;a.hidden=true;
    a.onplay=()=>d.classList.add('playing');a.onpause=a.onended=()=>d.classList.remove('playing');
    const p=btn('▶',()=>{if(!swiped)a.paused?a.play():a.pause()},'play');p.setAttribute('aria-label','Play or pause');d.append(a,p);
  },
  open(m,from){
    document.querySelectorAll('video,audio').forEach(v=>v.pause());
    const disc=el('img',m.cd.startsWith('cd')?'full disc':'full');disc.src=m.url;
    const label=el('input');label.type='text';label.maxLength=40;label.placeholder=m.cd.startsWith('cd')?'Track label':'Caption';label.value=m.label||'';
    label.onchange=()=>{m.label=label.value.trim();save(m)};
    const kids=[disc,label];
    if(m.pairUrl){const tag=m.pairType.split('/')[0],x=el(tag=='image'?'img':tag);x.src=m.pairUrl;x.controls=true;
      x.onplay=()=>disc.classList.add('spin');x.onpause=()=>disc.classList.remove('spin');kids.push(x)}
    if(m.note){const q=btn('',()=>showNote(m),'quote');q.append(el('span','',m.note),el('small','',when(m)));kids.push(q)}
    const setPair=f=>{if(m.pairUrl)URL.revokeObjectURL(m.pairUrl);m.pair=f;m.pairType=f&&f.type;m.pairUrl=f&&URL.createObjectURL(f);save(m);Sticker.open(m)};
    kids.push(row(btn(m.pair?'Swap media':'Attach media',()=>choose('image/*,video/*,audio/*',setPair)),
      ...(m.pair?[confirmBtn('Remove media',()=>setPair(null))]:[]),
      ...(m.note?[]:[btn('Add a note',()=>editNote(m))]),
      confirmBtn('Delete',()=>{items=items.filter(i=>i!==m);store('delete',m.id);build();hide()})));
    show(sheet(...kids),from);
  }
};
