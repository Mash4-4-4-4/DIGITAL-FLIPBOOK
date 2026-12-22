const $=s=>document.querySelector(s),book=$('#book'),ov=$('#ov');
const THEMES=[['#6f6c8a','#6489c4','#f6cfe0','#f0cd6a'],['#e7dcc6','#8a3b3b','#fbeedb','#e8b96a'],['#33453c','#c8b08a','#2c3a2f','#6b3f2a'],['#d9a7b0','#4f6b52','#fde6c8','#f5c1cc']];
let art={},items=[],k=0,side=1,single=false,leaves=[],N=4,target=0,cfg={title:'Your Photobook',t:0},db,swiped=false;
try{Object.assign(cfg,JSON.parse(localStorage.getItem('book-cfg')))}catch(e){}
const saveCfg=()=>{try{localStorage.setItem('book-cfg',JSON.stringify(cfg))}catch(e){}};
function theme(){['bg','cover','title','accent'].forEach((n,i)=>document.documentElement.style.setProperty('--'+n,THEMES[cfg.t][i]));if(cfg.color)document.documentElement.style.setProperty('--cover',cfg.color)}
function el(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e}
function btn(text,fn,cls){const b=el('button',cls,text);b.onclick=e=>{e.stopPropagation();fn(e)};return b}

const place=i=>({x:[36,64,50][i%3],y:26+(i*19)%52,w:56,angle:[-3,3,-1][i%3]});
function itemEl(m,i){
  const d=el('div','item'),v=m.type.startsWith('video'),media=el(v?'video':'img'),def=place(i);
  for(const key in def)if(m[key]==null)m[key]=def[key];
  const paint=()=>Object.assign(d.style,{left:m.x+'%',top:m.y+'%',width:m.w+'%',rotate:m.angle+'deg'});
  paint();media.src=m.url;media.draggable=false;d.append(media);
  d.onclick=e=>e.stopPropagation();
  media.onclick=()=>{if(!swiped)openMedia(m,d)};
  if(v){media.playsInline=true;media.loop=true;media.preload='metadata';
    const p=btn('▶',()=>{if(!swiped)media.paused?media.play():media.pause()},'play');p.setAttribute('aria-label','Play or pause');d.append(p);
    media.onplay=()=>d.classList.add('playing');media.onpause=()=>d.classList.remove('playing')}
  if(m.note){const t=btn(m.hidden?'little note':'',()=>{if(!swiped)showNote(m,t)},m.hidden?'tag':'sticky');
    if(!m.hidden)t.append(el('span','',m.note));d.append(t)}
  for(const c of ['tl','tr','bl','br'])d.append(el('span','h '+c));
  d.onpointerdown=e=>gesture(e,m,d,paint);
  if(m.type=='cd')Sticker.decorate(d,m);
  return d;
}
// one finger or mouse: move (or drag a corner to resize and rotate). Two fingers: pinch and twist.
function gesture(e,m,d,paint){
  if(!e.isPrimary||e.button)return;e.stopPropagation();swiped=false;
  const page=d.parentElement,pr=page.getBoundingClientRect(),corner=e.target.classList.contains('h');
  const pts=new Map([[e.pointerId,e]]);let from,moved=false;
  const read=()=>{
    const [a,b]=[...pts.values()];
    let cx=a.clientX,cy=a.clientY,dist=0,ang=0,ox=cx,oy=cy;
    if(b){ox=(a.clientX+b.clientX)/2;oy=(a.clientY+b.clientY)/2;dist=Math.hypot(b.clientX-a.clientX,b.clientY-a.clientY);ang=Math.atan2(b.clientY-a.clientY,b.clientX-a.clientX)}
    else if(corner){const r=d.getBoundingClientRect();ox=r.x+r.width/2;oy=r.y+r.height/2;dist=Math.hypot(cx-ox,cy-oy);ang=Math.atan2(cy-oy,cx-ox)}
    return {ox,oy,dist,ang:ang*180/Math.PI,two:!!b};
  };
  const start=()=>{from={...read(),x:m.x,y:m.y,w:m.w,angle:m.angle}};
  start();
  const down=ev=>{if(pts.size<2){pts.set(ev.pointerId,ev);moved=swiped=true;start()}};
  const move=ev=>{
    if(!pts.has(ev.pointerId))return;pts.set(ev.pointerId,ev);
    if(!moved&&Math.hypot(ev.clientX-e.clientX,ev.clientY-e.clientY)<6)return;
    if(!moved){moved=swiped=true;page.insertBefore(d,page.querySelector('.num'))}
    const now=read();
    if(now.two||corner){
      m.w=Math.min(100,Math.max(5,from.w*now.dist/(from.dist||1)));
      m.angle=Math.round(from.angle+now.ang-from.ang);
    }
    if(now.two||!corner){
      m.x=Math.min(96,Math.max(4,from.x+(now.ox-from.ox)/pr.width*100));
      m.y=Math.min(96,Math.max(4,from.y+(now.oy-from.oy)/pr.height*100));
    }
    paint();
  };
  const up=ev=>{
    if(!pts.delete(ev.pointerId))return;
    if(pts.size)return start();
    for(const [n,f] of on)removeEventListener(n,f);
    if(moved){m.order=Date.now();
      const f=!corner&&ev.type=='pointerup'&&document.elementsFromPoint(ev.clientX,ev.clientY).map(x=>x.closest('.face')).find(Boolean);
      if(f&&f!==page&&f.dataset.page){const r=f.getBoundingClientRect();m.page=+f.dataset.page;m.x=(ev.clientX-r.x)/r.width*100;m.y=(ev.clientY-r.y)/r.height*100}save(m);setTimeout(()=>swiped=false,50)}
  };
  const on=[['pointerdown',down],['pointermove',move],['pointerup',up],['pointercancel',up]];
  setTimeout(()=>{for(const [n,f] of on)addEventListener(n,f)});
}
function face(n){
  if(n==0){const f=el('div','face cover'),ph=el('div','photo'),first=items.find(m=>m.type.startsWith('image')),src=art.photo||(first&&first.url);
    if(src){const i=el('img');i.src=src;i.draggable=false;ph.append(i)}else ph.textContent='your photo here';
    if(art.wall){f.style.background=`url(${art.wall}) center/cover`;f.style.textShadow='0 1px 6px #000a'}
    f.append(el('h1','',cfg.title),ph,el('p','',cfg.tag||'Tap to open'));return f}
  if(n==1){const f=el('div','face back page end');f.append(el('div','','This book belongs to the memories inside.'));return f}
  const p=n-1,f=el('div','face page'+(n%2?' back':'')),here=items.filter(m=>m.page==p).sort((a,b)=>(a.order||a.id)-(b.order||b.id));
  f.dataset.page=p;here.forEach((m,i)=>f.append(itemEl(m,i)));
  if(!here.length)f.append(btn('+ Add a photo or video',()=>pick(p),'add'));
  else f.append(btn('+ one more',()=>pick(p),'add small'));
  f.append(el('span','num',p));return f;
}
function build(){
  const last=Math.max(0,...items.map(m=>m.page));
  N=Math.max(4,Math.ceil((last+2)/2)+2);
  book.replaceChildren(el('div','stack l'),el('div','stack r'));
  leaves=[...Array(N)].map((_,i)=>{const l=el('div','leaf'),a=face(2*i),b=face(2*i+1);if(!a.classList.contains('cover'))a.classList.remove('back');b.classList.add('back');l.append(a,b);book.append(l);return l});
  layout();
}
function layout(){
  single=innerWidth<720;
  const w=Math.min(innerWidth*(single?.86:.43),(innerHeight-150)*.7,430);
  document.documentElement.style.setProperty('--w',w+'px');document.documentElement.style.setProperty('--h',w/.7+'px');
  if(closing)return;
  leaves.forEach((l,i)=>{if(!l.dataset.wait)l.style.transform=`rotateY(${i<k?-180:0}deg)`;if(!l.dataset.busy)l.style.zIndex=i<k?i+1:N-i});
  const x=single?(side?-w/2:w/2):(k?0:-w/2);
  book.style.transform=`translateX(${x}px)`;
  $('.stack.l').style.display=k?'':'none';
  $('#prev').disabled=!k;$('#close').style.visibility=k?'':'hidden';
}
function turn(i){const l=leaves[i];l.dataset.busy=1;l.style.zIndex=100;clearTimeout(l.t);clearTimeout(l.s);delete l.dataset.wait;l.t=setTimeout(()=>{delete l.dataset.busy;layout()},870)}
function go(d){
  if(closing){if(d>0)reopen();return}
  document.querySelectorAll('video,audio').forEach(v=>v.pause());
  if(single&&k&&d>0&&!side){side=1;return layout()}
  if(single&&k&&d<0&&side){side=0;return layout()}
  if(d>0&&k<N-1){turn(k);k++;side=k==1?1:0}
  else if(d<0&&k==1)return closeBook();
  else if(d<0&&k){k--;turn(k);side=1}
  layout();
}
addEventListener('resize',layout);
$('#next').onclick=()=>go(1);$('#prev').onclick=()=>go(-1);
let closing=null;
const rot=(deg,z=0)=>`translateZ(${z}px) rotateY(${deg}deg)`;
// inner pages riffle back first, then the front cover shuts over them
function closeBook(){
  if(!k||closing)return;
  document.querySelectorAll('video,audio').forEach(v=>v.pause());
  if(matchMedia('(prefers-reduced-motion:reduce)').matches){k=0;side=1;return layout()}
  const inner=k-1,step=Math.min(70,420/Math.max(1,inner)),pagesDone=inner?(inner-1)*step+360:0,coverAt=pagesDone+320;
  const c=closing={timers:[],anims:[]};
  // the cream layer turns back like a page, and lands before the cover moves
  const st=$('.stack.l');
  c.timers.push(setTimeout(()=>{st.style.zIndex=99;st.style.transformOrigin='right';
    c.stack=st.animate([{transform:'rotateY(0deg)'},{transform:'rotateY(180deg)'}],{duration:320,fill:'forwards',easing:'ease-in-out'})},pagesDone));
  if(single)book.style.transform='translateX(0px)';
  for(let i=k-1;i>=0;i--){
    const l=leaves[i],cover=i==0,wait=cover?coverAt:(k-1-i)*step;
    clearTimeout(l.t);l.getAnimations().forEach(a=>a.cancel());l.dataset.busy=1;
    c.timers.push(setTimeout(()=>{
      const from=parseFloat((l.style.transform.match(/rotateY\((.+?)deg/)||[0,-180])[1]);
      l.style.transition='none';l.style.zIndex=100-i;l.style.transform=rot(0);
      c.anims.push({l,a:l.animate([{transform:rot(from)},{transform:rot(from/2,cover?36:14+i%3*6)},{transform:rot(0)}],
        {duration:cover?780:360,fill:'backwards',easing:cover?'cubic-bezier(.45,0,.1,1)':'cubic-bezier(.4,0,.4,1)'})});
      if(cover){book.style.transitionDuration='.78s';book.style.transform=`translateX(${-leaves[0].offsetWidth/2}px)`}
    },wait));
  }
  c.timers.push(setTimeout(()=>{
    closing=null;k=0;side=1;book.style.transitionDuration='';c.stack&&c.stack.cancel();st.style.zIndex='';
    leaves.forEach(l=>{delete l.dataset.busy;l.style.transition=''});layout();
  },coverAt+800));
}
// tap during a close: every page in motion turns around from where it is
function reopen(){
  const c=closing;closing=null;c.timers.forEach(clearTimeout);c.stack&&c.stack.cancel();$('.stack.l').style.zIndex='';book.style.transitionDuration='';
  c.anims.forEach(({l,a})=>{l.style.transform=rot(-180);a.effect.updateTiming({fill:'both'});a.reverse()});
  layout();
  setTimeout(()=>{if(closing)return;c.anims.forEach(({a})=>a.cancel());leaves.forEach(l=>{delete l.dataset.busy;l.style.transition=''});layout()},800);
}
book.addEventListener('click',e=>{if(closing){e.stopPropagation();reopen()}},true);
$('#close').onclick=closeBook;
book.onclick=e=>{
  if(swiped)return;const f=e.target.closest('.face');if(!f)return;
  if(f.classList.contains('cover'))return go(1);
  const r=f.getBoundingClientRect(),x=(e.clientX-r.left)/r.width,back=f.classList.contains('back');
  if(x<.14&&(back||single))closeBook();else if(!back&&x>.86)go(1);
  else if(f.dataset.page&&!items.some(m=>m.page==f.dataset.page))pick(+f.dataset.page);
};
// swipe or drag: the page follows the finger, then finishes or springs back
$('#stage').onpointerdown=e=>{
  swiped=false;if(closing||!e.isPrimary||e.target.closest('.top,.bar'))return;
  const x0=e.clientX,y0=e.clientY,t0=performance.now(),baseX=parseFloat(book.style.transform.slice(11))||0;
  let dx=0,dir,i,leaf,pan;
  const move=ev=>{
    dx=ev.clientX-x0;
    if(!swiped){
      if(Math.abs(dx)<8||Math.abs(dx)<Math.abs(ev.clientY-y0))return;
      swiped=true;dir=dx<0?1:-1;pan=single&&k&&(dir>0?!side:side);
      if(pan)book.style.transition='none';
      else{i=dir>0?k:k-1;if(i>=0&&i<N-1){leaf=leaves[i];clearTimeout(leaf.t);leaf.dataset.busy=1;leaf.style.transition='none';leaf.style.zIndex=100}}
    }
    const w=book.offsetWidth/2,p=Math.max(0,Math.min(1,-dx*dir/(w*1.2)));
    if(pan)book.style.transform=`translateX(${baseX-dir*p*w}px)`;
    else if(leaf)leaf.style.transform=`rotateY(${dir>0?-180*p:-180+180*p}deg)`;
  };
  const up=ev=>{
    removeEventListener('pointermove',move);removeEventListener('pointerup',up);removeEventListener('pointercancel',up);
    if(!swiped)return;
    book.style.transition='';if(leaf){leaf.style.transition='';turn(i)}
    const far=-dx*dir,flick=far>20&&far/(performance.now()-t0)>.4;
    if(ev.type=='pointerup'&&(far>50||flick))go(dir);else layout();
    setTimeout(()=>swiped=false,50);
  };
  addEventListener('pointermove',move);addEventListener('pointerup',up);addEventListener('pointercancel',up);
};
// two-finger swipe on a laptop touchpad: one swipe turns one page
let sum=0,locked=false,rest;
$('#stage').addEventListener('wheel',e=>{
  if(Math.abs(e.deltaX)<=Math.abs(e.deltaY))return;
  e.preventDefault();clearTimeout(rest);rest=setTimeout(()=>{sum=0;locked=false},180);
  if(locked)return;sum+=e.deltaX;
  if(Math.abs(sum)>40){locked=true;go(sum>0?1:-1)}
},{passive:false});
addEventListener('keydown',e=>{if(e.key=='Escape')hide();else if(!ov.className){if(e.key=='ArrowRight')go(1);if(e.key=='ArrowLeft')go(-1)}});

function show(node,from){
  ov.replaceChildren(node);ov.className='on';
  if(from&&node.animate){const a=from.getBoundingClientRect(),b=node.getBoundingClientRect();
    node.animate([{transform:`translate(${a.x+a.width/2-b.x-b.width/2}px,${a.y+a.height/2-b.y-b.height/2}px) scale(${a.width/b.width})`,opacity:.4},{transform:'none',opacity:1}],{duration:420,easing:'cubic-bezier(.3,1.3,.4,1)'})}
}
function hide(){ov.className='';ov.replaceChildren()}
ov.onclick=e=>{if(e.target===ov)hide()};
function sheet(...kids){const s=el('div','sheet');s.append(...kids);show(s);return s}
function row(...kids){const r=el('div','row');r.append(...kids);return r}
function store(op,val){try{db&&db.transaction('m','readwrite').objectStore('m')[op](val)}catch(e){}}
function save(m){const {url,pairUrl,...rest}=m;store('put',rest);build()}
const when=m=>new Date(m.at||m.id).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'});
function confirmBtn(label,fn){const b=btn(label,()=>{if(b.dataset.sure)return fn();b.dataset.sure=1;b.textContent='Tap again to delete'},'danger');return b}

function showNote(m,from){
  const n=el('div','note');
  n.append(el('div','',m.note),el('small','',when(m)),row(
    btn('Edit text',()=>editNote(m)),
    btn(m.hidden?'Show on page':'Hide into little note',()=>{m.hidden=!m.hidden;save(m);hide()}),
    confirmBtn('Delete note',()=>{m.note='';m.hidden=false;save(m);hide()})));
  show(n,from);
}
function editNote(m,done){
  const t=el('textarea');t.rows=4;t.maxLength=400;t.value=m.note||'';t.placeholder='What happened here?';
  sheet(t,row(btn('Save note',()=>{m.note=t.value.trim();m.at=Date.now();done?done():(save(m),m.note?showNote(m):hide())})));
  t.focus();
}
function openMedia(m,from){
  if(m.type=='cd')return Sticker.open(m,from);
  document.querySelectorAll('video,audio').forEach(v=>v.pause());
  const v=m.type.startsWith('video'),x=el(v?'video':'img','full');x.src=m.url;if(v){x.controls=true;x.playsInline=true;x.autoplay=true}
  const kids=[x];
  if(m.note){const p=btn('',()=>showNote(m),'quote');p.append(el('span','',m.note),el('small','',when(m)));kids.push(p)}
  const swap=blob=>{URL.revokeObjectURL(m.url);m.blob=blob;m.type=blob.type;m.url=URL.createObjectURL(blob);save(m);openMedia(m)};
  kids.push(row(btn('Replace',()=>choose(v?'video/*':'image/*',swap)),...(m.note?[]:[btn('Add a note',()=>editNote(m))]),
    confirmBtn('Delete',()=>{items=items.filter(i=>i!==m);store('delete',m.id);build();hide()})));
  show(sheet(...kids),from);
}
function choose(accept,cb){const f=$('#file');f.accept=accept;f.value='';f.onchange=()=>f.files[0]&&cb(f.files[0]);f.click()}
function pick(page){choose('image/*,video/*',file=>{
  const m={id:Date.now(),page,type:file.type,blob:file,url:URL.createObjectURL(file),note:''};
  const prev=el(file.type.startsWith('video')?'video':'img','full');prev.src=m.url;prev.muted=true;
  const add=()=>{Object.assign(m,place(items.filter(i=>i.page==page).length));items.push(m);save(m);hide()};
  sheet(prev,row(btn('Add a note',()=>editNote(m,add)),btn('Add as-is',add)));
})}
function setArt(key,blob){
  if(art[key])URL.revokeObjectURL(art[key]);
  if(blob){art[key]=URL.createObjectURL(blob);store('put',{id:key,blob})}else{delete art[key];store('delete',key)}
  build();
}
function field(name,key,fallback){const l=el('label','',name),t=el('input');t.type='text';t.maxLength=40;t.value=cfg[key]||fallback;
  t.oninput=()=>{cfg[key]=t.value||fallback;saveCfg();build()};l.append(t);return l}
$('#theme').onclick=()=>{
  const dots=THEMES.map((c,i)=>{const b=btn('',()=>{cfg.t=i;delete cfg.color;saveCfg();theme()},'sw');b.style.background=`linear-gradient(135deg,${c[0]} 50%,${c[1]} 50%)`;b.setAttribute('aria-label','Theme '+(i+1));return b});
  const color=el('input');color.type='color';color.value=cfg.color||THEMES[cfg.t][1];color.oninput=()=>{cfg.color=color.value;saveCfg();theme()};
  const cl=el('label','','Cover color ');cl.append(color);
  sheet(field('Book title','title','Your Photobook'),field('Cover line','tag','Tap to open'),row(...dots),cl,
    row(btn('Cover photo',()=>choose('image/*',f=>setArt('photo',f))),btn('Full cover picture',()=>choose('image/*',f=>setArt('wall',f))),
      btn('Reset pictures',()=>{setArt('photo');setArt('wall')})));
};
$('#share').onclick=()=>{
  const msg=el('div','','Choose what to share.');
  const soon=what=>()=>msg.textContent=`Sharing ${what} isn’t connected yet. It needs a server to host your photos.`;
  sheet(msg,row(btn('Entire book',soon('the book')),btn('This page',soon('a page')),btn('One memory',soon('a memory'))));
};
theme();build();
try{const q=indexedDB.open('photobook',1);
  q.onupgradeneeded=()=>q.result.createObjectStore('m',{keyPath:'id'});
  q.onsuccess=()=>{db=q.result;db.transaction('m').objectStore('m').getAll().onsuccess=e=>{
    for(const r of e.target.result){
      const url=r.type=='cd'?findSticker(r.cd).src:URL.createObjectURL(r.blob);
      if(typeof r.id=='number')items.push({...r,url,pairUrl:r.pair&&URL.createObjectURL(r.pair)});else art[r.id]=url}
    build()}}}catch(e){}
