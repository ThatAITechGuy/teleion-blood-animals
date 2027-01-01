import {mechanics} from './controls.mjs';
import {T,openLibrary} from './index.mjs';
import {vec,clamp,lerp} from './common.mjs';
import {habitat} from './habitat.mjs';
import {cameraRig} from './camera.mjs';
import {signalAt} from './signals.mjs';

const byId=id=>document.getElementById(id);
const set=(id,v)=>{byId(id).textContent=v};
const on=(id,event,fn)=>byId(id).addEventListener(event,fn);
const list=sel=>Array.from(document.querySelectorAll(sel));
const option=(select,value,label)=>byId(select).add(new Option(label,value));
const pressed=(el,v)=>el.setAttribute('aria-pressed',String(v));
const query=new URLSearchParams(location.search);
const layerInfo={
 organs:'The heart, lungs, digestive tract and other organs move inside the skeleton. Isolate hides the bones. These shapes and their masses are illustrative.',
 bone:'A vertebral chain, ribs, skull, articulated limbs and toes drive the surrounding tissue.',
 ligament:'Turquoise bands connect adjacent bones. They turn gold as tension increases and stiffen nearby tissue.',
 muscle:'The bundles shorten with joint flexion. Recruitment affects the volume under the skin.',
 fat:'The amber layer follows the muscles with damped inertia and local compression.',
 skin:'One connected surface slides tangentially over the fat. The muzzle and paws have tighter attachments.',
 fur:'A short undercoat covers the skin. Each strand follows three points on the moving surface.',
 cut:'From the head toward the tail, each section reveals the next tissue. These are artistic anatomy models.',
 pins:'Gold marks firmer attachments. Blue marks softer areas with more freedom to slide.'
};
function button(target,label,action,id){
 const b=document.createElement('button');
 b.type='button';b.textContent=label;b.id=id;b.onclick=action;
 byId(target).append(b);
 return b;
}
function openError(error){
 const msg='The studio could not start. Check WebGL 2 and open the complete offline HTML file in a current browser.';
 byId('loading').hidden=false;set('loading',msg);console.error(error);
}
async function main(){
 const lib=window.fieldworkBundle?await window.fieldworkBundle():await openLibrary();
 const data=lib.studies??await fetch(new URL('../assets/studies.json',import.meta.url)).then(r=>r.json());
 const cfg=lib.settings,profiles=cfg.profiles,finish=cfg.finish;
 const {timeline,land,presets}=cfg.stage,{studies,clock}=cfg.dynamics;
 const stage=byId('stage'),scene=new T.Scene(),cam=cameraRig(cfg);
 const renderer=new T.WebGLRenderer({antialias:true,powerPreference:'high-performance',preserveDrawingBuffer:true});
 renderer.shadowMap.enabled=true;
 renderer.shadowMap.type=T.PCFShadowMap;
 renderer.toneMapping=T.ACESFilmicToneMapping;
 renderer.toneMappingExposure=1.06;
 const canvas=renderer.domElement;
 canvas.setAttribute('aria-label','Interactive three-dimensional animal');
 stage.prepend(canvas);
 const setDesign=habitat(scene,cfg.display,cfg.stage);
 const level=byId('quality'),notes=byId('notes'),tools=byId('surfacePanel');
 let animal,frame=0,elapsed=0,mode='trot',source=null,layer='fur',coat=0;
 let material=Object.hasOwn(finish.coats,query.get('finish')??'')?query.get('finish'):(Object.hasOwn(finish.coats,'hyperreal')?'hyperreal':'field');
 let busy=true,playing=!query.has('paused')&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
 let rate=timeline.rate,last=0,duration=clock.duration,serial=0;
 const look={x:0,y:0,dx:0,dy:0},inputs=new Map(),stepsByName=Object.fromEntries(studies.map(r=>[r.id,r]));
 const scaleIds=['micro','meso','macro'];
 const stroke=()=>scaleIds.map(k=>+byId(k).checked);
 const contact=list('#pads b');
 const filters=cfg.visibility.passes;
 const rayMode=byId('rayMode');
 const flags={};
 for(const [key,label] of Object.entries(cfg.visibility.trace.focus))option('rayMode',key,label);
 rayMode.value='auto';
 for(const pass of filters){
   const option=document.createElement('label'),box=document.createElement('input');
   box.type='checkbox';box.id='pass-'+pass.id;box.checked=flags[pass.id]=true;
   box.onchange=()=>{flags[pass.id]=box.checked;animal.passes.set(cam.camera,flags);draw()};
   option.append(box,document.createTextNode(pass.label));byId('passes').append(option);
 }
 rayMode.onchange=()=>draw();
 const current=()=>Math.min(frame/clock.fps,duration);
 const limit=()=>Math.round(duration*clock.fps);
 const body=mechanics(cfg,{animal:()=>animal,seek:()=>seek(frame),playing:()=>playing,toggle,layer:changeLayer,aim});
 const settings=()=>({...body.inputs(),signal:source?signalAt(source,current()):null,lookX:look.x,lookY:look.y});
 function refresh(){
   const caption=byId('caption');
   byId('muscleView').hidden=layer!=='muscle';
   byId('muscleView').firstElementChild.textContent=byId('dissection').selectedOptions[0].textContent;
   body.measure();
   const percent=100*frame/limit();
   byId('seek').value=frame;
   byId('seek').style.setProperty('--pct',percent+'%');
   byId('time').innerHTML=current().toFixed(timeline.digits)+' <span>/ '+duration.toFixed(timeline.digits)+' s</span>';
   animal.pose.links.forEach((l,i)=>contact[i].classList.toggle('grounded',l.phase.loaded));
   if(source)caption.textContent=source.title+(animal.pose.state.activity?' · '+animal.pose.state.activity:'');
   else caption.textContent=layer==='fur'?'':layerInfo[layer];
 }
 function draw(delta=0,reset=false,exporting=false){
   if(!animal)return;
   cam.update(animal,delta,reset);
   setDesign.update(animal,cam.camera,cam.elevation);
   const trace=animal.passes.shade(cam.camera,rayMode.value,cam.id,exporting||(!playing&&!cam.moving&&!inputs.size),animal.revision);
   if(!tools.hidden)byId('rayInfo').textContent=!trace.available?'JavaScript fallback. Local rays are unavailable.':
     trace.rays?trace.rays.toLocaleString('en-US')+' rays · '+trace.hits.toLocaleString('en-US')+' surface hits':
       rayMode.value==='off'?'Local shadows off.':'Pause in Fur or save a frame to trace short shadows against the posed skin.';
   renderer.render(scene,cam.camera);
   if(reset||!playing)renderer.getContext().finish();
   refresh();
 }
 function resize(){
   const w=Math.max(1,stage.clientWidth),h=Math.max(1,stage.clientHeight);
   renderer.setPixelRatio(Math.min(devicePixelRatio,land.pixelRatio));
   renderer.setSize(w,h,false);
   cam.camera.aspect=w/h;
   cam.camera.updateProjectionMatrix();draw(0,true);
 }
 function seek(index){
   frame=Math.round(clamp(index,0,limit()));
   elapsed=0;
   animal.poseAt(current(),mode,settings());draw(0,true);
 }
 function toggle(value){
   playing=value;last=0;
   if(animal&&!busy)draw();
   byId('actionGlyph').setAttribute('href',playing?'#pause':'#play');
   byId('toggle').setAttribute('aria-label',playing?'Pause':'Play');
 }
 function aim(name,snap=false){
   cam.set(name,snap);
   byId('camera').value=name;
   const core=list('#views button').some(b=>b.dataset.angle===name);
   for(const b of list('#views button'))pressed(b,b.dataset.angle===name);
   byId('camera').parentElement.classList.toggle('active',!core);
   set('angleName',core?'More':byId('camera').selectedOptions[0].textContent);
   if(name!=='portrait')Object.assign(look,{dx:0,dy:0,x:0,y:0});
   draw(snap?0:1/clock.fps,snap);
 }
 function changeLayer(name){
   layer=name;
   const solo=byId('solo');
   solo.disabled=['pins','cut'].includes(layer);
   for(const b of list('#layers button'))pressed(b,b.id==='layer-'+layer);
   const active=byId('layer-'+layer);
   if(active)active.scrollIntoView({block:'nearest',inline:'nearest'});
   animal.show(layer,!solo.disabled&&solo.checked);draw();
 }
 function control(name){
   const clip=data.clips.find(c=>c.id===name&&c.species===animal.asset.id);
   if(!clip&&!stepsByName[name])throw Error('Unknown motion study');
   const preserve=clip&&source&&clip.take&&clip.take===source.take&&clip.start===source.start?frame:0;
   source=clip??null;mode=clip?.action??name;
   duration=clip?(clip.frames.length-1)/clip.fps:clock.duration;
   byId('source').value=clip?clip.id:'';
   byId('learned').classList.toggle('active',!!clip);
   byId('seek').max=limit();
   for(const b of list('#modes button'))pressed(b,!source&&b.id==='mode-'+mode);
   set('sourceName',clip?.short??'From data');
   seek(preserve);
 }
 function materials(compare=false){
   animal.fur.texture(compare?'field':material,compare?[0,0,0]:stroke());
   set('surfaceInfo', (animal.displayMesh.triangles.length/3).toLocaleString('en-US')+' surface triangles · '+
       animal.fur.total.toLocaleString('en-US')+' strands');
   draw();
 }
 function applyCoat(index){
   coat=index;animal.coat(index);byId('coat').value=String(index);
   const spec=animal.s.styles[index];
   byId('swatch').style.background=spec.body;set('coatName',spec.name);draw();
 }
 function backdrop(name){
   setDesign.change(name);
   byId('environment').value=name;set('environmentName',presets[name].title);draw();
 }
 async function select(key,keep=false){
   busy=true;const token=++serial;
   const target=keep?frame:0;
   set('loading','Preparing '+profiles[key].label.toLowerCase()+'…');byId('loading').hidden=false;
   await new Promise(resolve=>requestAnimationFrame(resolve));
   const next=await lib.create(key,{quality:level.value,layer});
   if(token!==serial){next.dispose();return}
   if(animal)animal.dispose();
   animal=next;animal.passes.set(cam.camera,flags);scene.add(animal.root);
   document.title='Fieldwork · '+animal.s.label+' · Animal motion studio';
   set('label',animal.s.label);set('latin',animal.s.scientific);
   byId('species').value=key;
   byId('coat').replaceChildren();
   animal.s.styles.forEach((r,i)=>option('coat',i,r.name));
   const choices=data.clips.filter(c=>c.species===key);
   byId('source').replaceChildren();
   option('source','','Procedural walk');
   for(const opt of choices)option('source',opt.id,opt.title);
   byId('learned').hidden=!choices.length;
   if(!keep)Object.assign(look,{x:0,y:0,dx:0,dy:0});
   const wanted=keep&&source?source.id:mode;
   const fixed=stepsByName[wanted]||choices.some(c=>c.id===wanted)?wanted:'walk';
   control(fixed);
   changeLayer(layer);
   applyCoat(keep?coat:0);
   materials();seek(target);
   if(renderer.compileAsync)await renderer.compileAsync(scene,cam.camera);
   draw(0,true);
   await new Promise(resolve=>requestAnimationFrame(resolve));
   if(token!==serial)return;
   draw(0,true);byId('loading').hidden=true;
   last=0;busy=false;
 }
 function animate(now){
   const dt=last?clamp((now-last)/1000,0,clock.maxElapsed):0;last=now;
   if(!busy&&!document.hidden){
     let changed=false;
     const gain=1-Math.exp(-dt/cfg.dynamics.flow.lookDelay);
     const distance=Math.abs(look.dx-look.x)+Math.abs(look.dy-look.y);
     look.x=lerp(look.x,look.dx,gain);look.y=lerp(look.y,look.dy,gain);
     if(playing){
       elapsed+=dt*rate*clock.fps;
       const advance=Math.floor(elapsed);
       if(advance){
         elapsed-=advance;
         const count=1;
         for(let j=0;j<count;j++){
           frame=(frame+Math.round((j+1)*advance/count)-Math.round(j*advance/count))%limit();
           animal.step(current(),mode,settings(),j===count-1);
         }
         changed=true;
       }
     }else if(distance>.0004&&cam.id==='portrait'){
       animal.poseAt(current(),mode,settings());changed=true;
     }
     if(changed||cam.moving)draw(dt);
   }
   requestAnimationFrame(animate);
 }
 function hud(){
   document.body.classList.toggle('clean');
   byId('clean').title=document.body.classList.contains('clean')?'Show tools':'Hide tools';
   tools.hidden=true;body.visible(false);resize();
 }
 function info(){
   set('noteHeading',animal.s.label);
   set('details',animal.s.description+' The proportions and deformation limits are authored for animation.');
   set('studyHeading',source?.title??stepsByName[mode].name);
   const stepFit=cfg.strides[animal.asset.id];
   const fit=mode===stepFit?.action?stepFit:cfg.transfer[animal.asset.id];
   const fitted=mode===fit?.action;
   set('evidence',source?.detail??stepsByName[mode].detail+(fitted&&fit===stepFit?
    ' One side-view walk guides landing, support and swing. The other side follows by half a stride. The regular walk keeps its own cadence. From data uses the reference clock. Turn Film fit down in Mechanics to compare.':fitted?
    ' The red fox trot uses visible side-view marks. The first stride guides the front wrist, toes and head. Two strides guide timing, the back and rear legs. Choose From data for slower comparisons or turn Film fit down in Mechanics.':' Procedural motion.'));
   set('layerHeading',layer==='cut'?'Cutaway':layer==='pins'?'Skin attachments':layer[0].toUpperCase()+layer.slice(1));
   set('anatomyNote',layerInfo[layer]);
   const link=byId('noteLinks');link.replaceChildren();
   if(source?.url||fitted){
     const a=document.createElement('a');a.href=source?.url??fit.source;a.target='_blank';a.rel='noopener noreferrer';a.textContent='View source';link.append(a);
   }
   set('noteNumbers',byId('surfaceInfo').textContent);
   tools.hidden=true;body.visible(false);notes.showModal();
 }
 function save(){
   draw(0,false,true);
   const a=document.createElement('a');
   a.href=canvas.toDataURL('image/png');
   a.download=[animal.asset.id,source?.id??mode,layer,frame].join('-')+'.png';
   a.click();
 }
 function step(direction){
   toggle(false);seek((frame+direction+limit()+1)%(limit()+1));
 }
 for(const [key,s] of Object.entries(profiles))option('species',key,s.label);
 for(const [key,p] of Object.entries(presets))option('environment',key,p.title);
 for(const [key,p] of Object.entries(finish.coats))option('finish',key,p.title);
 byId('finish').value=material;
 for(const speed of timeline.speeds)option('speed',speed,speed+'×');
 byId('speed').value=String(rate);
 const pigment=['#ecd3ac','#60d6cb','#df6962','#e9b059','#da9572','#ec833d','#cb87a6'];
 [...cfg.material.mesh.palette,'Organs','Cutaway','Pins'].forEach((name,i)=>{
   const key=name==='Cutaway'?'cut':name.toLowerCase();
   const b=button('layers',name,()=>changeLayer(key),'layer-'+key);
   b.title=layerInfo[key];
   if(pigment[i]){
     const swatch=document.createElement('i');swatch.style.backgroundColor=pigment[i];b.prepend(swatch);
   }
 });
 for(const item of studies){
   const el=button('modes',item.name,()=>control(item.id),'mode-'+item.id);
   el.title=item.detail;
 }
 for(let i=0;i<=timeline.steps;i++)byId('ticks').append(document.createElement('i'));
 on('species','change',e=>select(e.target.value).catch(openError));
 on('quality','change',()=>select(animal.asset.id,true).catch(openError));
 on('environment','change',e=>backdrop(e.target.value));
 on('coat','change',e=>applyCoat(Number(e.target.value)));
 on('surface','click',()=>{body.visible(false);tools.hidden=!tools.hidden;draw()});
 on('closeSurface','click',()=>tools.hidden=true);
 on('finish','change',e=>{material=e.target.value;materials()});
 for(const key of scaleIds)on(key,'change',()=>materials());
 on('undo','click',()=>{
   for(const key of scaleIds)byId(key).checked=true;
   for(const pass of filters)byId('pass-'+pass.id).checked=flags[pass.id]=true;
   rayMode.value='auto';animal.passes.set(cam.camera,flags);
   material=byId('finish').value=Object.hasOwn(finish.coats,'hyperreal')?'hyperreal':'field';materials();
 });
 on('before','pointerdown',e=>{e.target.setPointerCapture(e.pointerId);materials(true)});
 on('before','lostpointercapture',()=>materials());
 on('before','keydown',e=>{if(e.code==='Space'||e.key==='Enter')materials(true)});
 on('before','keyup',()=>materials());
 on('camera','change',e=>aim(e.target.value));
 for(const b of list('#views button'))b.onclick=()=>aim(b.dataset.angle);
 on('solo','change',()=>changeLayer(layer));
 on('resetView','click',()=>aim(cam.id,true));
 on('source','change',e=>control(e.target.value||'walk'));
 on('speed','change',e=>{rate=Number(e.target.value);set('speedName',rate+'×')});
 on('back','click',()=>step(-1));
 on('next','click',()=>step(1));
 on('toggle','click',()=>toggle(!playing));
 on('seek','input',e=>{toggle(false);seek(Number(e.target.value))});
 on('full','click',async()=>{
   try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}
   catch{hud()}
 });
 on('clean','click',hud);on('guide','click',info);on('export','click',save);on('closeNotes','click',()=>notes.close());
 notes.addEventListener('click',e=>{if(e.target===notes&&!notes.matches(':hover'))notes.close()});
 document.addEventListener('keydown',e=>{
   if(e.key==='Escape'&&body.isOpen){body.visible(false);return}
   if(e.key==='Escape'&&!tools.hidden){tools.hidden=true;return}
   if(e.key==='Escape'&&document.body.classList.contains('clean')){hud();return}
   if(busy||notes.open||e.ctrlKey||e.altKey||e.metaKey||e.target.matches('input,select,textarea,button#before,button#rigid'))return;
   if(e.code==='Space'){e.preventDefault();toggle(!playing)}
   if(e.code==='ArrowLeft'||e.code==='ArrowRight'){e.preventDefault();step(e.code==='ArrowLeft'?-1:1)}
   if(e.code==='KeyH')hud();
 });
 const gap=()=>{const [a,b]=inputs.values();return Math.hypot(a.x-b.x,a.y-b.y)};
 canvas.addEventListener('pointerdown',e=>{
   tools.hidden=true;body.visible(false);canvas.setPointerCapture(e.pointerId);inputs.set(e.pointerId,{x:e.clientX,y:e.clientY});
 });
 canvas.addEventListener('pointermove',e=>{
   if(busy)return;
   if(inputs.has(e.pointerId)){
     const point=inputs.get(e.pointerId),before=inputs.size===2?gap():0;
     if(inputs.size===1)cam.orbit(e.clientX-point.x,e.clientY-point.y);
     point.x=e.clientX;point.y=e.clientY;
     if(before>0)cam.scale(gap()/before);
     draw(0,true);
   }else if(cam.id==='portrait'&&e.pointerType==='mouse'){
     const bounds=canvas.getBoundingClientRect();
     look.dx=2*(e.clientX-bounds.x)/bounds.width-1;look.dy=1-2*(e.clientY-bounds.y)/bounds.height;
   }
 });
 canvas.addEventListener('pointerleave',()=>{look.dx=look.dy=0});
 for(const kind of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(kind,e=>{inputs.delete(e.pointerId);if(!playing&&!inputs.size)draw()});
 canvas.addEventListener('dblclick',()=>aim(cam.id,true));
 canvas.addEventListener('wheel',e=>{e.preventDefault();cam.scale(Math.exp(-e.deltaY*cfg.stage.camera.zoomRate));draw(0,true)},{passive:false});
 new ResizeObserver(resize).observe(stage);
 window.addEventListener('resize',resize);
 document.addEventListener('visibilitychange',()=>{last=0});
 resize();
 const initial=(key,available,other)=>available.includes(query.get(key))?query.get(key):other;
 level.value=initial('quality',['compact','studio','cinema'],'studio');
 layer=initial('layer',Object.keys(layerInfo),'fur');
 mode=initial('motion',Object.keys(stepsByName),'trot');
 backdrop(initial('stage',Object.keys(presets),'grove'));
 cam.set(initial('camera',Object.keys(cfg.stage.camera.angles),'study'),true);
 byId('dissection').value=initial('depth',['surface','bundles','deep'],'surface');
 byId('balance').checked=query.has('balance');
 await select(initial('species',Object.keys(profiles),'fox'));
 if(data.clips.some(c=>c.species===animal.asset.id&&c.id===query.get('clip')))control(query.get('clip'));
 aim(cam.id,true);toggle(playing);
 if(query.has('clean'))hud();
 if(query.has('frame'))seek(Number(query.get('frame'))||0);
 window.study={lib,canvas,scene,cam,renderer,body,select,aim,seek,changeLayer,applyCoat,backdrop,control,draw,materials,toggle,
   get busy(){return busy},get frame(){return frame},get playing(){return playing},
   get animal(){return animal},get source(){return source},get duration(){return duration}};
 requestAnimationFrame(animate);
}
main().catch(openError);
