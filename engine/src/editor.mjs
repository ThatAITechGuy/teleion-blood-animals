import {openLibrary,T} from './index.mjs';
import {clamp,vec} from './common.mjs';
import {cinema} from './cinema.mjs';
import {inspect,initialStory,editHistory,copy,cameraControl} from './edits.mjs';
import {fillPanel} from './inspector.mjs';
import {makeVideo,available} from './movie.mjs';

const $=id=>document.getElementById(id),all=s=>Array.from(document.querySelectorAll(s));
const on=(id,event,f)=>$(id).addEventListener(event,f),click=(id,f)=>on(id,'click',f);
const text=(id,t)=>{$(id).textContent=t};
const pressed=(id,active)=>$(id).setAttribute('aria-pressed',String(active));
const pad=v=>String(v).padStart(2,'0');
const label=t=>pad(Math.floor(t/60))+':'+pad(Math.floor(t%60));
const uri=new URLSearchParams(location.search);
const match=x=>matchMedia(x).matches;
const afterPaint=()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
const fits=(doc,other)=>JSON.stringify([doc.props,doc.cast.map(a=>[a.id,a.species])])===
   JSON.stringify([other.props,other.cast.map(a=>[a.id,a.species])]);
const filename=s=>s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'-').replace(/^-+|-+$/g,'').slice(0,74)||'fieldwork';

async function start(){
 const lib=window.fieldworkBundle?await window.fieldworkBundle():await openLibrary();
 const cfg=lib.settings,c=cfg.acting.edit;
 const original=lib.story??await fetch(new URL('../stories/a-small-return.json',import.meta.url)).then(r=>r.json());
 const screen=$('screen'),matte=$('matte'),strip=$('strip'),panel=$('panel'),history=editHistory(cfg);
 const renderer=new T.WebGLRenderer({antialias:false,powerPreference:'high-performance',preserveDrawingBuffer:true});
 const state={rate:1,loop:true,captions:uri.has('cc'),quality:['compact','studio','cinema'].includes(uri.get('quality'))?uri.get('quality'):'compact',
   depth:!uri.has('flat'),titles:!uri.has('clean'),tab:'shot',actor:null,rays:'off'};
 const [width,ratio]=[c.previewWidth,c.aspect[0]/c.aspect[1]];
 const frameRate=c.fps;
 let playing=false,ready=false,busy=true,film,doc,at=0,override=null,index=-1,last=0;
 let dirty=false,timer,fullTimer,abort=null,track=new Map(),pending=new Set(),previewAt=0;
 const thumb=document.createElement('canvas'),ink=thumb.getContext('2d');
 [thumb.width,thumb.height]=c.thumbnail;
 const statuses=new Map();
 function tell(value){
   clearTimeout(timer);$('message').hidden=false;text('message',value);
   timer=setTimeout(()=>$('message').hidden=true,c.warningMs);
 }
 function resize(){
   const w=Math.min(matte.clientWidth,matte.clientHeight*ratio);
   screen.style.width=w+'px';screen.style.height=w/ratio+'px';
 }
 new ResizeObserver(resize).observe(matte);
 resize();
 const originalKey=JSON.stringify(original);
 function saveFile(blob,file){
   const link=document.createElement('a');
   link.download=file;link.href=URL.createObjectURL(blob);link.click();
   setTimeout(()=>URL.revokeObjectURL(link.href),c.releaseMs);
 }
 function save(){
   saveFile(new Blob([JSON.stringify(doc,null,2)+'\n'],{type:'application/json'}),filename(doc.title)+'.json');
   dirty=false;tell('Story download requested.');
 }
 function scrollToShot(i){
   const btn=strip.children[i];
   if(!btn||getComputedStyle(strip).display==='grid')return;
   const space=strip.clientWidth;
   const start=btn.offsetLeft-strip.offsetLeft;
   if(start<strip.scrollLeft||start+btn.offsetWidth>strip.scrollLeft+space)
     strip.scrollTo({left:start-(space-btn.offsetWidth)/2,behavior:match('(prefers-reduced-motion:reduce)')?'instant':'smooth'});
 }
 function setThumb(id,image){
   track.set(id,image);
   pending.delete(id);
   const node=Array.from(strip.children).find(b=>b.dataset.shot===id)?.querySelector('img,.placeholder');
   if(!node)return;
   const img=Object.assign(document.createElement('img'),{src:image,alt:'',draggable:false});
   node.replaceWith(img);
 }
 function drawBoard(){
   index=-1;
   text('filmTitle',doc.title);text('total',doc.shots.length+(doc.shots.length===1?' shot':' shots'));
   text('duration',' / '+label(film.clock.duration));
   $('seek').max=film.clock.duration;
   strip.replaceChildren();$('cuts').replaceChildren();
   for(const {shot,start,index:i} of film.clock.shots){
     const b=document.createElement('button');b.className='thumb';b.dataset.shot=shot.id;
     const url=track.get(shot.id);
     const img=document.createElement(url?'img':'div');
     if(url)Object.assign(img,{alt:'',src:url,draggable:false});
     else img.className='placeholder';
     const number=document.createElement('span'),name=document.createElement('strong');
     name.textContent=shot.title;number.textContent=pad(i+1);
     b.title=shot.title+' · '+shot.duration.toFixed(2)+'s';
     b.setAttribute('aria-label','Shot '+(i+1)+', '+shot.title);
     b.append(img,number,name);b.onclick=()=>go(i);
     strip.append(b);
     if(i){
       const tip=document.createElement('i');
       tip.style.left=(100*start/film.clock.duration)+'%';$('cuts').append(tip);
     }
   }
 }
 function refresh(f){
   $('seek').value=f.t;text('time',label(f.t));
   $('seek').setAttribute('aria-valuetext',label(f.t)+' '+f.shot.title);
   $('played').style.transform='scaleX('+(f.t/film.clock.duration)+')';
   if(index!==f.index){
     if(index>=0)strip.children[index]?.removeAttribute('aria-current');
     index=f.index;
     strip.children[index].setAttribute('aria-current','true');
     text('shotNumber',pad(index+1)+' / '+pad(doc.shots.length));text('shotTitle',f.shot.title);
     scrollToShot(index);
   }
   if(!override&&!track.has(f.shot.id)){
     ink.drawImage(film.canvas,0,0,thumb.width,thumb.height);
     setThumb(f.shot.id,thumb.toDataURL('image/webp',c.thumbQuality));
   }
 }
 // Rebuild an invalidated thumbnail only when the player is idle. Render
 // and restore synchronously so an unrelated shot is never presented.
 function preview(){
   if(!pending.size||!ready||busy||playing||abort||override||document.hidden||performance.now()<previewAt)return;
   if(document.querySelector('dialog[open],:active:is(button,input,textarea)'))return;
   const id=pending.values().next().value;
   pending.delete(id);
   const shot=film.clock.shots.find(s=>s.shot.id===id);
   if(!shot)return;
   try{
     film.frame(shot.start+(shot.end-shot.start)*c.sampleAt,{rays:'off',titles:false,depth:state.depth});
     ink.drawImage(film.canvas,0,0,thumb.width,thumb.height);
     setThumb(id,thumb.toDataURL('image/webp',c.thumbQuality));
   }finally{
     display();
     previewAt=performance.now()+c.thumbPause;
   }
 }
 function options(){
   return {captions:state.captions,depth:state.depth,titles:state.titles};
 }
 function display(advance=false){
   if(!film||abort)return;
   const f=film.frame(at,{...options(),continuous:advance,camera:override,rays:playing||override?'off':state.rays});
   $('resetCamera').hidden=!override;
   refresh(f);
 }
 function renderPanel(reset=false){
   $('back').disabled=!history.canUndo;$('ahead').disabled=!history.canRedo;
   if(panel.hidden||!film.now||abort)return;
   fillPanel({film,frame:film.now,doc,state,cfg,change,seek,renderPanel,tell,quality,display,source,save},reset);
 }
 function edit(open){
   if(open&&playing)play(false);
   panel.hidden=!open;
   $('showEditor').setAttribute('aria-expanded',String(open));
   document.body.classList.toggle('editing',open);
   if(open)renderPanel(true);
   resize();
 }
 function play(value){
   if(busy||abort)return;
   if(value&&!panel.hidden)edit(false);
   if(value&&at>=film.clock.duration-c.epsilon)at=0;
   if(value&&override){override=null;display()}
   playing=!!value;last=0;
   $('toggle').setAttribute('aria-label',playing?'Pause':'Play');
   $('toggle').querySelector('use').setAttribute('href',playing?'#pause':'#play');
   if(!value&&state.rays!=='off')display();
 }
 function seek(t,redraw=true){
   if(busy||abort||!Number.isFinite(t))return;
   previewAt=performance.now()+c.thumbDelay;
   play(false);at=clamp(t,0,film.clock.duration);override=null;display();
   if(redraw)renderPanel();
 }
 function go(i){
   const n=film.clock.shots.length;
   const q=film.clock.shots[(i+n)%n];
   seek(q.start+Math.min(c.intro.time,q.shot.duration*c.sampleAt));
 }
 function animate(stamp){
   if(playing&&!busy&&!abort&&!document.hidden){
     const delta=last?clamp((stamp-last)/1000,0,c.maxDelta):0;
     const next=at+state.rate*delta;
     last=stamp;
     if(next>=film.clock.duration){
       if(state.loop)at=next%film.clock.duration;
       else {at=film.clock.duration;play(false)}
     }else at=next;
     display(delta>0);
   }
   if(!playing&&pending.size)preview();
   requestAnimationFrame(animate);
 }
 function indicate(on){
   busy=on;$('loading').hidden=!on;
   for(const n of [document.querySelector('header'),panel,$('board'),$('player')])n.inert=on;
 }
 async function install(next,t,quality=state.quality,{record=true,clean=false}={}){
   const clock=inspect(next,cfg);
   const target=clamp(t,0,clock.duration);
   const replace=!film||!fits(next,doc)||quality!==state.quality;
   const old=film;
   let candidate;
   if(ready)play(false);
   indicate(true);
   try{
     if(replace){
       if(ready)await afterPaint();
       candidate=await cinema(lib,next,{quality,width,height:Math.round(width/ratio),renderer});
     }else{candidate=old;candidate.edit(next)}
     candidate.frame(target,{...options(),finish:true,rays:state.rays});
   }catch(e){
     if(candidate&&candidate!==old)candidate.dispose();
     if(old){old.edit(doc);old.frame(at,options())}
     throw e;
   }finally{indicate(false)}
   if(ready&&record)history.commit(doc,at);
   if(ready&&record)dirty=!clean;
   if(ready&&next!==doc&&!record)dirty=true;
   if(old&&replace){old.labels.remove();old.dispose()}
   const previous=doc;
   film=candidate;override=null;at=target;state.quality=quality;
   if(replace)screen.prepend(film.canvas,film.labels);
   doc=next;
   if(JSON.stringify(doc)===originalKey){
     track=new Map(doc.shots.map(s=>[s.id,lib.thumbs?.[s.id]??new URL('../assets/storyboard/'+s.id+'.webp',import.meta.url).href]));
   }else if(!previous||JSON.stringify([doc.cast,doc.props,doc.light])!==JSON.stringify([previous.cast,previous.props,previous.light])){
     track.clear();
   }else for(const s of doc.shots){
     const prior=previous.shots.find(k=>k.id===s.id);
     if(JSON.stringify(prior)!==JSON.stringify(s))track.delete(s.id);
   }
   pending=new Set(doc.shots.map(s=>s.id).filter(id=>!track.has(id)));
   for(const id of track.keys())if(!doc.shots.some(s=>s.id===id))track.delete(id);
   previewAt=performance.now()+c.thumbDelay;
   ready=true;drawBoard();refresh(film.now);renderPanel();resize();
 }
 async function change(fn){
   if(busy||abort)return;
   const d=copy(doc);
   try{
     const t=fn(d);await install(d,t??at);
   }catch(e){tell(e.message);renderPanel()}
 }
 async function undo(redo=false){
   if(busy||abort)return;
   const item=redo?history.forward(doc,at):history.back(doc,at);
   if(!item)return;
   try{await install(item.doc,item.at,state.quality,{record:false})}
   catch(e){if(redo)history.back(item.doc,item.at);else history.forward(item.doc,item.at);tell(e.message)}
 }
 async function quality(level){
   if(busy||abort)return;
   try{await install(doc,at,level,{record:false})}catch(e){tell(e.message);renderPanel()}
 }
 function source(){
   text('sourceWarning','');$('json').value=JSON.stringify(doc,null,2);
   $('source').showModal();
 }
 function popup(name){
   if(!ready||busy||abort)return;
   play(false);$(name).showModal();
 }
 async function openDoc(next,current=false){
   await install(next,current?at:0);
   edit(true);
 }
 async function snapshot(){
   if(busy||abort)return;
   play(false);display();const frame=film.now;
   const name=filename(doc.title)+'-'+frame.shot.id+'-'+Math.round(frame.t*frameRate)+'.png';
   const data=await new Promise(resolve=>film.combine().toBlob(resolve,'image/png'));
   if(data)saveFile(data,name);else tell('The browser could not save this frame.');
 }
 function sourceActions(){
   click('open',()=>popup('files'));
   click('about',()=>popup('info'));
   click('save',()=>popup('exports'));
   click('newStory',()=>{$('files').close();openDoc(initialStory(cfg)).catch(e=>tell(e.message))});
   click('restore',()=>{$('files').close();openDoc(copy(original)).catch(e=>tell(e.message))});
   click('importStory',()=>{$('files').close();$('file').click()});
   on('file','change',async()=>{
     const file=$('file').files[0];$('file').value='';
     if(!file)return;
     try{
       if(file.size>cfg.acting.limits.maxSource)throw Error('This file is too large.');
       await openDoc(JSON.parse(await file.text()));
     }catch(e){tell('Cannot open this story. '+e.message)}
   });
   click('saveStory',()=>{$('exports').close();save()});
   click('apply',async()=>{
     try{
       await openDoc(JSON.parse($('json').value),true);$('source').close();
     }catch(e){text('sourceWarning',e.message)}
   });
   click('snapshot',snapshot);click('saveStill',()=>{$('exports').close();snapshot()});
   $('saveVideo').disabled=!available();
   if(!available())text('exportHelp','Video export needs WebCodecs on a secure page. You can still save frames and the story.');
   click('saveVideo',()=>{$('exports').close();popup('encode')});
   click('cancel',()=>{if(abort)abort.abort();else $('encode').close()});
   on('encode','cancel',e=>{if(abort){e.preventDefault();abort.abort()}});
   click('begin',async()=>{
     if(busy||abort)return;
     const range=$('portion').value==='shot'?film.clock.shots[index]:{start:0,end:film.clock.duration};
     const width=+$('videoSize').value,fps=+$('videoFps').value;
     const progress=$('encodeProgress');
     const note=$('encodeStatus').textContent;
     abort=new AbortController();$('videoOptions').inert=true;$('begin').disabled=true;progress.hidden=false;
     let error;
     try{
       const result=await makeVideo({film,config:c.export,range,width,height:Math.round(width/ratio),fps,
         options:{...options(),rays:$('videoRays').value},signal:abort.signal,
         progress:(now,total)=>{progress.value=now/total;text('encodeStatus','Frame '+now+' of '+total)}});
       saveFile(result,filename(doc.title)+(range.shot?'-'+range.shot.id:'')+'.webm');
       $('encode').close();tell('Video rendered. Download requested.');
     }catch(e){if(abort.signal.aborted)$('encode').close();else error=e.message}
     finally{
       abort=null;$('videoOptions').inert=false;$('begin').disabled=false;
       progress.hidden=true;text('encodeStatus',error??note);display();renderPanel();
     }
   });
 }
 function hud(){
   document.body.classList.add('show');
   clearTimeout(fullTimer);fullTimer=setTimeout(()=>document.body.classList.remove('show'),c.warningMs);
 }
 async function cinemaMode(value){
   document.body.classList.toggle('cinema',value);
   if(value)edit(false);
   hud();resize();
   try{
     if(value&&!document.fullscreenElement)await document.documentElement.requestFullscreen();
     else if(!value&&document.fullscreenElement)await document.exitFullscreen();
   }catch{} // CSS edge-to-edge mode remains available.
   resize();
 }
 function events(){
   click('showEditor',()=>edit(panel.hidden));click('hideEditor',()=>edit(false));
   click('back',()=>undo());click('ahead',()=>undo(true));
   for(const b of all('#tools button'))b.onclick=()=>{
     state.tab=b.dataset.tab;
     for(const t of all('#tools button'))t.setAttribute('aria-pressed',String(t===b));
     renderPanel(true);
   };
   click('toggle',()=>play(!playing));click('prev',()=>go(index-1));click('next',()=>go(index+1));
   click('repeat',()=>{state.loop=!state.loop;pressed('repeat',state.loop)});
   pressed('captions',state.captions);
   click('captions',()=>{state.captions=!state.captions;pressed('captions',state.captions);display()});
   on('rate','change',()=>{state.rate=+$('rate').value});
   on('seek','input',()=>seek(+$('seek').value,false));on('seek','change',()=>renderPanel());
   for(const [id,sign] of [['scrollLeft',-1],['scrollRight',1]])
     click(id,()=>strip.scrollBy({left:sign*strip.clientWidth*.77,behavior:'smooth'}));
   click('resetCamera',()=>{override=null;display();renderPanel()});
   on('screen','dblclick',()=>{override=null;display();renderPanel()});
   click('full',()=>cinemaMode(true));click('exit',()=>cinemaMode(false));
   document.addEventListener('fullscreenchange',()=>{if(!document.fullscreenElement)document.body.classList.remove('cinema');resize()});
   matte.addEventListener('pointermove',hud);
   document.addEventListener('visibilitychange',()=>last=0);
   document.addEventListener('keydown',e=>{
     if(busy||abort||document.querySelector('dialog[open]')||e.target.closest('select,textarea,input'))return;
     if((e.ctrlKey||e.metaKey)&&e.code==='KeyZ'){e.preventDefault();undo(e.shiftKey);return}
     if(e.ctrlKey||e.metaKey||e.altKey)return;
     if(e.code==='Escape'){
       if(document.body.classList.contains('cinema'))cinemaMode(false);
       else if(override){override=null;display()}else edit(false);
     }else if(e.code==='Space'&&!e.target.closest('button,a')){
       e.preventDefault();play(!playing);
     }else if(e.code==='ArrowLeft'||e.code==='ArrowRight'){
       e.preventDefault();
       const d=e.code==='ArrowLeft'?-1:1;
       if(e.shiftKey)go(index+d);else seek(at+d/frameRate);
     }else if(e.code==='KeyF')cinemaMode(!document.body.classList.contains('cinema'));
   });
   cameraControl(screen,()=>{if(busy||abort)return false;play(false);hud();return true},
     ()=>film?.now?.camera,value=>{override=value;display()},c);
   window.addEventListener('beforeunload',e=>{if(dirty||abort){e.preventDefault();e.returnValue=true}});
   sourceActions();
 }
 await install(copy(original),Math.max(0,Number(uri.get('time'))||0),state.quality,{record:false});
 events();
 const requested=doc.shots.findIndex(s=>s.id===uri.get('shot'));
 if(requested>=0)go(requested);
 if(uri.has('edit'))edit(true);
 else play(!uri.has('paused')&&!match('(prefers-reduced-motion: reduce)'));
 if(uri.has('full')){document.body.classList.add('cinema');resize()}
 window.storyStudio={lib,state,history,play,seek,go,change,edit,quality,undo,display,load:openDoc,
   get previewsLeft(){return pending.size},get film(){return film},get time(){return at},get doc(){return doc},get playing(){return playing},
   get busy(){return busy||!!abort},get camera(){return override}};
 requestAnimationFrame(animate);
}

start().catch(e=>{
 $('loading').hidden=false;
 $('loading').textContent='Could not start the film. Open the complete HTML file with WebGL 2 enabled.';
 console.error(e);
});
