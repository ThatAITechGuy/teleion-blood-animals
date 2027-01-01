import {openLibrary} from './index.mjs';
import {clamp} from './common.mjs';
import {encounter} from './encounter.mjs';
import {observation,census,chart,clocks} from './opening.mjs';
import {windowAt,session} from './headshot.mjs';
import {referenceVideo} from './reference.mjs';

const id=name=>document.getElementById(name);
const say=s=>{id('status').textContent=s};
const put=(name,s)=>{id(name).textContent=s};
const read=name=>id(name).value;
const query=new URLSearchParams(location.search);
const list=attr=>Array.from(document.querySelectorAll('[data-'+attr+']'));
function select(name,fallback){
 return [...id(name).options].some(o=>o.value===query.get(name))?query.get(name):fallback;
}
function choose(items,key,fallback){
 const value=query.get(key);
 return items.includes(value)?value:fallback;
}
function number(name,lo,hi,ordinary){
 const value=query.get(name);
 return value==null||value.trim()===''||!Number.isFinite(Number(value))?ordinary:clamp(Number(value),lo,hi);
}
function pressed(name,value){
 for(const node of list(name))node.setAttribute('aria-pressed',String(node.dataset[name]===value));
}
function track(input){
 input.style.setProperty('--fraction',(100*(Number(input.value)-input.min)/(input.max-input.min))+'%');
}
function save(blob,file){
 if(!blob)return say('This frame could not be encoded.');
 const a=document.createElement('a');
 a.href=URL.createObjectURL(blob);a.download=file;
 a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}

async function main(){
 const lib=await (window.fieldworkBundle?window.fieldworkBundle():openLibrary());
 const settings=lib.settings,{gaze,blinks:data}=settings;
 const c=gaze.portrait,v=gaze.viewer,limits=v.limits;
 const matched=f=>put('sourceFrame','Video · F '+f+' · '+study.point(f).state);
 const video=referenceVideo(id('clip'),v.reference,say,matched);
 const options=['coat','finish','light','layer','speed','shape'];
 const switches=['depth','fixed','left','rays','tracked','paired'];
 const selected=['undercoat','down','guards','vibrissae'];
 const flags={};
 for(const {label,id:key} of settings.visibility.passes){
   if(!selected.includes(key))continue;
   const field=document.createElement('label'),box=document.createElement('input');
   box.type='checkbox';box.id=key;
   box.checked=flags[key]=query.get(key)!=='0';
   field.append(box,label);id('passes').append(field);
 }
 settings.profiles.fox.styles.forEach(({name},i)=>id('coat').add(new Option(name,i)));
 for(const [key,spec] of Object.entries(settings.finish.coats))id('finish').add(new Option(spec.title,key));
 id('finish').value=Object.hasOwn(settings.finish.coats,'hyperreal')?'hyperreal':'field';
 const speed=id('speed');
 speed.value=[...speed.options].find(q=>Number(q.value)===v.rate).value;
 for(const k of options)id(k).value=select(k,read(k));
 for(const k of switches)if(query.has(k))id(k).checked=query.get(k)==='1';
 const earlier=()=>read('shape')==='prior';
 const quality=choose(['compact','studio','cinema'],'quality','studio');
 const lab=await encounter(lib,{prior:earlier(),quality});
 const screen=id('screen'),viewer=screen.parentElement.parentElement,scrub=id('scrub');
 const canvas=lab.canvas,zoom=id('zoom');
 canvas.setAttribute('aria-label','Animated red fox portrait. Drag to turn the camera.');
 screen.append(canvas);
 let angle=choose(Object.keys(gaze.aim),'view','face');
 let study=observation(settings,choose(Object.keys(data.events),'take','turn'));
 let clock=choose(clocks,'clock','fitted'),plot;
 let playing=false,request=0,then=0,stamp=0,drag=null,pending=0;
 let frame=Math.round(number('frame',study.first,study.last,study.name==='turn'?v.frame:study.first));
 let yaw=number('yaw',-limits.yaw,limits.yaw,0),pitch=number('pitch',-limits.pitch,limits.pitch,0);
 [zoom.min,zoom.max]=c.magnify;
 zoom.value=number('zoom',...c.magnify,1);
 let fx=0,fy=0;
 function camera(){
   const base=session(settings,study.name).calibration.side;
   const other=(angle!=='match'&&id('left').checked)!==(base<0),primary=gaze.aim[angle].angle;
   const side=other?-1:1;
   const aim=angle==='eye'?Math.max(v.barrier,primary+yaw):primary+yaw;
   return {take:study.name,clock,angle,yaw:angle==='match'?yaw:side*aim-primary,pitch,zoom:+zoom.value,coat:+read('coat'),material:read('finish'),
     light:read('light'),lighting:other?{azimuth:-c.light.azimuth}:{},layer:read('layer'),
     fixed:id('fixed').checked,tracked:id('tracked').checked,paired:id('paired').checked,depth:id('depth').checked,rays:!playing&&id('rays').checked?'face':'off'};
 }
 function stateUrl(){
   const url=new URL(location.href);
   const config={take:study.name,clock,view:angle,frame,quality,yaw,pitch,zoom:zoom.value};
   for(const k of switches)if(id(k).checked!==id(k).defaultChecked)config[k]=+id(k).checked;
   for(const k of selected)if(!flags[k])config[k]=0;
   for(const k of options)config[k]=read(k);
   url.search=new URLSearchParams(config);
   if(window.fieldworkBundle)url.hash='portrait';
   return url;
 }
 function size(){
   const w=screen.clientWidth,h=screen.clientHeight;
   if(!(w&&h))return;
   const ratio=Math.min(c.scale,Math.max(1,devicePixelRatio),c.maxWidth/w,Math.sqrt(settings.woods.render.maxPixels/(w*h)));
   const width=Math.floor(w*ratio),height=Math.floor(h*ratio);
   if(width===fx&&height===fy)return;
   lab.resize(width,height);fx=width;fy=height;
   const clip=id('clip');
   clip.width=width;clip.height=height;
   if(plot)draw();
 }
 function draw(){
   if(!fx||!fy)return;
   const f=Math.round(clamp(frame,study.first,study.last));
   const r=study.point(f),opts=camera();
   lab.frame(frame,opts);
   const stats=lab.animal.passes.stats;
   const trace=stats.rays?stats.rays.toLocaleString('en-US')+' rays · '+stats.hits.toLocaleString('en-US')+' hits':
     playing?'Pausing enables face rays.':opts.layer!=='fur'?'Available on the fur layer.':!stats.available?'Requires the surface module.':'';
   put('trace',id('rays').checked?trace:'');
   put('counter','F '+f);
   scrub.value=String(f);
   scrub.setAttribute('aria-valuetext','Frame '+f);
   track(scrub);track(zoom);
   const prediction=study.point(frame).predicted[clock].toFixed(1);
   const label=r.observed===null?(r.state==='repeat'?'Repeat':'Obscured'):r.observed;
   put('gap',label+' / '+prediction+' px');
   id('gap').title='Measured / estimated';
   id('chart').setAttribute('aria-label','Frame '+f+'. '+(r.observed===null?label:'Measured '+r.observed+' pixels')+'. Estimated '+prediction+' pixels.');
   plot.show(study.point(frame));
   if(!id('mirror').hidden){
     const aspect=fx/fy;
     const span=windowAt(settings,study.name,aspect,angle==='match'?opts.zoom:1);
     const patch=angle==='eye'?{x:r.x,y:r.y,width:v.reference.macro*Math.max(aspect,gaze.portrait.minHeight)/opts.zoom}:span;
     video.render(study.reference,f,'lids',patch);
     if(video.current===f)matched(f);else put('sourceFrame','Video · seeking F '+f);
   }
 }
 function paint(){
   if(pending)return;
   pending=requestAnimationFrame(()=>{pending=0;draw()});
 }
 function controls(){
   const {samples,name,record,scores,first,last}=study;
   if(name==='turn'&&clock==='turn')clock='fitted';
   pressed('take',name);pressed('view',angle);pressed('clock',clock);
   for(const node of list('clock')){
     const k=node.dataset.clock;
     node.hidden=k==='turn'&&name==='turn';
     node.querySelector('span').textContent=scores[k].toFixed(v.chart.digits)+' px';
   }
   put('count',samples.length+' observations');
   const info={
     turn:'This blink set the first timing curve. Try it on the two later blinks to see where it transfers.',
     shift:'The glance closes faster. Using the head turn here increased the error compared with the original timing.',
     rest:'The other eye stayed open during six frames of closure. Choose Front or Match to see both sides.'
   };
   put('interpretation',info[name]);
   put('description','Frames '+first+'–'+last+' of one recording. '+samples.length+' marks count toward the mean absolute error. '+record.excluded.length+' frames are excluded.');
   put('sourceInfo',data.credit+' · '+study.fps.toFixed(2)+' fps · Frames '+first+'–'+last+'. Use the exact 1080p file identified below.');
   const a=id('sourceLink');
   a.textContent=data.title+' ↗';
   a.href=data.url+'&t='+Math.floor(first/study.fps)+'s';
   put('digest',data.source);
   scrub.min=first;scrub.max=last;
   plot=chart(id('chart'),v.chart,study,clock);
   document.querySelector('.legend .base').parentElement.hidden=clock==='prior';
   lab.animal.passes.set(lab.camera,flags);
   for(const key of selected)id(key).disabled=read('layer')!=='fur';
   id('coat').disabled=read('layer')!=='fur';
   id('paired').disabled=!settings.attention.windows[name];
   id('left').disabled=angle==='match';
   draw();
 }
 function run(time){
   if(!playing)return;
   const dt=then?Math.min(limits.delta,(time-then)/1000):0;
   then=time;
   stamp+=dt*study.fps*Number(speed.value);
   const end=study.last+v.cooldown*study.fps*Number(speed.value);
   if(stamp>end)stamp=study.first;
   const next=Math.min(study.last,stamp);
   if(frame!==next){frame=next;draw()}
   request=requestAnimationFrame(run);
 }
 function play(value,refresh=true){
   if(playing===value)return;
   playing=value;
   const button=id('play');
   button.querySelector('use').setAttribute('href',playing?'#stop':'#start');
   button.setAttribute('aria-label',playing?'Pause':'Play');
   if(playing){
     then=0;stamp=frame>=study.last?study.first:frame;
     request=requestAnimationFrame(run);
   }else{
     cancelAnimationFrame(request);
     frame=Math.round(frame);
     if(refresh)draw();
   }
 }
 function seek(f){
   if(!Number.isFinite(f))throw RangeError('Choose a finite frame');
   play(false,false);frame=clamp(f,study.first,study.last);draw();
 }
 function reset(){yaw=pitch=0;zoom.value=1;draw()}
 function step(d){seek(Math.round(frame)+d)}
 for(const node of list('take'))node.onclick=()=>{
   const name=node.dataset.take;
   if(name===study.name){seek(study.first);return}
   study=observation(settings,name);frame=stamp=study.first;
   if(clock==='turn'&&name==='turn')clock='fitted';
   controls();
 };
 for(const node of list('view'))node.onclick=()=>{
   angle=node.dataset.view;id('left').disabled=angle==='match';pressed('view',angle);reset();
 };
 for(const node of list('clock'))node.onclick=()=>{
   clock=node.dataset.clock;controls();
 };
 for(const k of ['light','coat','finish','layer',...switches,...selected])id(k).onchange=()=>{
   if(selected.includes(k))flags[k]=id(k).checked;
   if(k==='rays'&&id(k).checked)play(false,false);
   controls();
 };
 id('shape').onchange=async()=>{
   const prior=earlier();id('shape').disabled=true;
   try{await lab.shape(prior);controls()}
   catch(e){id('shape').value=prior?'measured':'prior';say(e.message)}
   finally{id('shape').disabled=false}
 };
 id('play').onclick=()=>play(!playing);
 id('prev').onclick=()=>step(-1);id('next').onclick=()=>step(1);
 scrub.oninput=()=>seek(+scrub.value);
 zoom.oninput=paint;
 id('reset').onclick=canvas.ondblclick=reset;
 id('chart').onpointerdown=e=>{
   e.currentTarget.setPointerCapture(e.pointerId);seek(plot.hit(e));
 };
 id('chart').onpointermove=e=>{
   if(e.currentTarget.hasPointerCapture(e.pointerId))seek(plot.hit(e));
 };
 canvas.onpointerdown=e=>{
   if(e.button!==0||drag)return;
   canvas.setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY,yaw,pitch,pointer:e.pointerId};
 };
 canvas.onpointermove=e=>{
   if(drag?.pointer!==e.pointerId)return;
   const rate=limits.drag/Math.max(1,canvas.clientWidth);
   const dir=angle==='match'?1:(id('left').checked?-1:1)*session(settings,study.name).calibration.side;
   yaw=clamp(drag.yaw-dir*(e.clientX-drag.x)*rate,-limits.yaw,limits.yaw);
   pitch=clamp(drag.pitch+(e.clientY-drag.y)*rate,-limits.pitch,limits.pitch);
   paint();
 };
 canvas.onlostpointercapture=()=>{drag=null};
 canvas.onwheel=e=>{
   if(document.fullscreenElement!==viewer&&!e.ctrlKey)return;
   e.preventDefault();zoom.value=clamp(+zoom.value*Math.exp(-Math.sign(e.deltaY)*limits.control),...c.magnify);paint();
 };
 id('full').onclick=async()=>{
   try{if(document.fullscreenElement)await document.exitFullscreen();else await viewer.requestFullscreen()}
   catch{say('Full screen is unavailable here.')}
 };
 id('save').onclick=()=>{
   play(false);draw();
   const filename='Fieldwork-'+study.name+'-'+angle+'-'+Math.round(frame)+'.png';
   canvas.toBlob(blob=>save(blob,filename));
 };
 id('copy').onclick=async()=>{
   play(false);
   const url=stateUrl().href;
   try{await navigator.clipboard.writeText(url);say('Copied a link to frame '+Math.round(frame)+'. Local video stays private.')}
   catch{say(url)}
 };
 id('csv').onclick=()=>save(new Blob([census(settings)],{type:'text/csv'}),'Fieldwork-blinks.csv');
 for(const [key,drawer] of [['inspect','details'],['compare','source']])id(key).onclick=()=>{
   const el=id(drawer);el.hidden=!el.hidden;
   id(key).setAttribute('aria-expanded',String(!el.hidden));
   if(!el.hidden)el.scrollIntoView({block:'nearest'});
 };
 function clear(){
   video.detach();id('file').value='';id('unlink').hidden=true;say('');
 }
 id('unlink').onclick=clear;
 id('file').onchange=async e=>{
   play(false);
   const file=e.target.files[0];id('unlink').hidden=true;
   try{
     await video.attach(file,study.reference.c);
     if(file){
       id('unlink').hidden=false;say('Video matched. Step a frame to compare the lid marks.');
       if(angle!=='eye'){angle='match';yaw=pitch=0;zoom.value=1}
       controls();
       viewer.scrollIntoView({block:'nearest'});
     }
   }catch(e){clear();say(e.message)}
 };
 document.addEventListener('keydown',e=>{
   if(e.ctrlKey||e.altKey||e.metaKey||e.target.matches('input,select,textarea'))return;
   if(e.code==='Space'&&!e.target.matches('button,a')){e.preventDefault();play(!playing)}
   if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();step(e.key==='ArrowLeft'?-1:1)}
 });
 document.addEventListener('visibilitychange',()=>{if(document.hidden)play(false)});
 window.addEventListener('pagehide',e=>{if(!e.persisted){clear();lab.dispose()}});
 const resize=new ResizeObserver(size);resize.observe(screen);
 size();controls();
 id('loading').hidden=true;
 window.portrait={lab,canvas,play,seek,stateUrl,get study(){return study},get clock(){return clock},get frame(){return frame},get playing(){return playing},get video(){return video.current}};
 if(query.get('play')==='1'&&!matchMedia('(prefers-reduced-motion: reduce)').matches)play(true);
}

main().catch(e=>{
 put('loading','Could not open this portrait. Check WebGL 2 and the local mesh files.');
 console.error(e);
});
