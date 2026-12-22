// Tray of all discs: tap to add to the page in view, or drag one onto any page. Tap outside to dismiss.
const CdPicker={
  add(cd,page,x,y){
    const n=items.filter(i=>i.page==page).length,now=Date.now();
    const m={id:now,order:now,page,type:'cd',cd:cd.id,url:cd.src,note:'',x:x??[36,64,50][n%3],y:y??25+n*19%52,w:32,angle:0};
    const [a,b]=cd.aspect.split(':');m.w=cd.w||(b/a>2.5)?cd.w||8:STICKER_SETS.find(s=>s.items.includes(cd)).w;
    items.push(m);save(m);
  },
  pageInView(){
    if(!k)go(1);
    if(single&&k==1&&!side)go(1);
    return single&&!side?2*k-2:2*k-1;
  },
  mount(){
    const tray=el('div','tray'),toggle=btn('Stickers',()=>tray.classList.toggle('on'));
    $('.top').prepend(toggle);document.body.append(tray);
    const tabs=el('div','row'),grid=el('div','grid');tray.append(tabs,grid);
    const fill=(set,tab)=>{grid.replaceChildren();grid.scrollLeft=0;[...tabs.children].forEach(b=>b.classList.toggle('sel',b==tab));
    for(const cd of set.items){
      const t=el('img');t.src=cd.src;t.alt=cd.label;t.tabIndex=0;t.draggable=false;grid.append(t);
      t.onkeydown=e=>{if(e.key=='Enter')this.add(cd,this.pageInView())};
      t.onpointerdown=e=>{
        let ghost;
        const move=ev=>{
          if(!ghost){if(Math.hypot(ev.clientX-e.clientX,ev.clientY-e.clientY)<8)return;ghost=el('img','ghost');ghost.src=cd.src;document.body.append(ghost)}
          ghost.style.left=ev.clientX+'px';ghost.style.top=ev.clientY+'px';
        };
        const up=ev=>{
          removeEventListener('pointermove',move);removeEventListener('pointerup',up);removeEventListener('pointercancel',up);
          const dragged=!!ghost;ghost&&ghost.remove();
          if(ev.type!='pointerup')return;
          if(!dragged)return this.add(cd,this.pageInView());
          const f=document.elementsFromPoint(ev.clientX,ev.clientY).map(x=>x.closest('.face')).find(Boolean);
          if(f&&f.dataset.page){const r=f.getBoundingClientRect();this.add(cd,+f.dataset.page,(ev.clientX-r.x)/r.width*100,(ev.clientY-r.y)/r.height*100)}
        };
        addEventListener('pointermove',move);addEventListener('pointerup',up);addEventListener('pointercancel',up);
      };
    }
    };
    STICKER_SETS.forEach(set=>tabs.append(btn(set.name,e=>fill(set,e.target))));
    fill(STICKER_SETS[0],tabs.firstChild);
    addEventListener('pointerdown',e=>{if(!tray.contains(e.target)&&e.target!==toggle)tray.classList.remove('on')},true);
    addEventListener('keydown',e=>{if(e.key=='Escape')tray.classList.remove('on')});
  }
};
