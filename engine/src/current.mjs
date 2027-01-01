import {T,openLibrary} from './index.mjs';
import {vec,clamp,TAU} from './common.mjs';
import {swimAt,shotAt,clampCameraY} from './stream.mjs';
import {river} from './river.mjs';
const $=id=>document.getElementById(id), params=new URLSearchParams(location.search);
const capture=params.has('capture'), half=Math.PI/TAU;
async function read(name){const r=await fetch('./config/'+name+'.json');if(!r.ok)throw Error('Missing '+name);return r.json()}
async function start(){
 const lib=window.fieldworkBundle?window.fieldworkBundle():await openLibrary();
 const [c,swim]=lib.current?[lib.current,lib.paddling]:await Promise.all(['current','paddling'].map(read));
 const {motion:m,camera:k,movie:film,mechanics:mech}=c;
 const otter=await lib.create(swim.profile,{quality:params.get('quality')??c.scene.quality});
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(k.lens,1,k.near,k.far);
 const renderer=new T.WebGLRenderer({canvas:$('river'),antialias:true,preserveDrawingBuffer:true});
 renderer.setPixelRatio(capture?1:Math.min(devicePixelRatio,c.scene.ratio));
 const flow=river(scene,c,swim),body=new T.Group();
 scene.add(body);body.add(otter.root);otter.root.position.y=-m.center;
 otter.fur.texture(c.scene.fur,c.scene.coatScale);
 const wet=otter.fur.uniforms;
 wet.sky.value.set(c.lighting.coatSky);wet.back.value.set(c.lighting.coatRim);wet.bounce.value.set(c.lighting.coatBounce);
 const scan={value:0};
 for(const mesh of [otter.fur.velvetMesh,otter.fur.hairs]){
  const mat=mesh.material;
  mat.uniforms.scan=scan;
  mat.fragmentShader='uniform float scan;\n'+mat.fragmentShader.replace('float distant=',`
  vec3 river=vPosition;
  float gleam=sin(21.*river.z+3.*sin(12.*river.x+scan)+1.6*sin(9.*river.y-scan)+scan);
  float ribbon=sin(24.*river.x-8.*river.y+2.*sin(9.*river.z-scan*.75));
  float refraction=pow(abs(.5*gleam+.5*ribbon),4.);
  c=mix(c,c*vec3(.74,1.,1.16)+refraction*max(N.y,0.)*vec3(.086,.16,.151),1.-smoothstep(.51,.64,river.y));
  float distant=`);
 }
 const gl=renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info');
 const rendererName=ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER);
 let t=c.initial, playing=!capture&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
 let mode=c.startMode,lens=capture?'Film':'Side',layer='fur',rate=c.rate,tilt=0,pan=0,zoom=1;
 let previous,drag,last,lastMode,invalid=true,open=false;
 const time=$('time'),play=$('play');
 time.max=c.duration;time.step=c.duration/mech.steps;
 const buttons=(name,values,fn)=>{
  for(const [key,label] of Object.entries(values)){
   const b=document.createElement('button');b.textContent=label;b.dataset.key=key;
   b.onclick=()=>{fn(key);draw(name==='actions')};$(name).append(b);
  }
 };
 const select=(name,active)=>{for(const b of $(name).children)b.setAttribute('aria-pressed',b.dataset.key===active)};
 buttons('actions',Object.fromEntries(c.modes.map(v=>[v,v])),v=>{
  mode=v;
  if(Object.hasOwn(m.enter,v))t=m.enter[v];
  if(v!==c.startMode&&lens==='Film')view('Side');
 });
 buttons('layers',c.layers,v=>{layer=v;otter.show(v)});
 for(const label of [...k.manual,'Film'])$('camera').add(new Option(label,label));
 const indicators=['Left fore','Right fore','Left hind','Right hind'].map(name=>{
  const row=document.createElement('div');row.textContent=name;
  const stripe=document.createElement('span'),part=document.createElement('b');
  row.append(stripe);stripe.append(part);$('paws').append(row);return part;
 });
 function view(name){lens=name;pan=tilt=0;zoom=1;$('camera').value=name;if(name==='Film')mode='Journey'}
 let visible=1;
 function resize(){
  renderer.setSize(innerWidth,innerHeight,false);
  camera.aspect=innerWidth/innerHeight;
  const rail=$('layers').getBoundingClientRect();
  visible=capture||rail.height<rail.width?1:rail.left/innerWidth;
  camera.setViewOffset(innerWidth,innerHeight,innerWidth*(1-visible)*half,0,innerWidth,innerHeight);
  invalid=true;
 }
 function draw(seek=false){
  const p=swimAt(t,mode,c),shot=shotAt(t,c);
  const a=lens==='Film'?shot.angle:k.angles[lens], [x,y,z,dist,dx,dy,dz]=a;
  const input={swim,paddle:p.paddle,dive:p.dive,swimPhase:p.phase};
  // A paused layer switch or orbit must keep the exact tissue state.
  const reset=seek||lastMode!==mode||t<last;
  const pose=reset?otter.poseAt(t,'walk',input):t===last?otter.pose:otter.step(t,'walk',input);
  last=t;lastMode=mode;
  body.position.set(0,m.center-p.depth,-p.travel);
  body.rotation.set(p.pitch,0,p.roll);
  const offset=vec(x,y,z).normalize(),goal=vec(dx,dy,dz).add(body.position);
  const elevation=clamp(Math.asin(offset.y)+tilt,-k.tiltLimit,k.tiltLimit),az=Math.atan2(offset.x,offset.z)+pan;
  offset.set(Math.cos(elevation)*Math.sin(az),Math.sin(elevation),Math.cos(elevation)*Math.cos(az));
  const fit=Math.max(1,k.aspect/Math.max(k.minAspect,camera.aspect))/visible;
  const distanceScale=Math.min(k.fitDistance,fit);
  const lensAngle=T.MathUtils.degToRad(clamp(k.lens*zoom,k.minLens,k.maxLens));
  camera.fov=T.MathUtils.radToDeg(Math.atan(Math.tan(lensAngle*half)*fit/distanceScale)/half);
  camera.position.copy(goal).addScaledVector(offset,dist*distanceScale);
  camera.position.y=clampCameraY(camera.position.y,c);
  camera.lookAt(goal);camera.updateProjectionMatrix();camera.updateMatrixWorld();
  scan.value=t*c.scene.waveSpeed;flow(t,camera,body.position);
  renderer.render(scene,camera);
  if(!capture){
   time.value=t;$('stamp').textContent=t.toFixed(mech.timeDigits)+' / '+c.duration+' s';
   $('action').textContent=mode===c.startMode?shot.name:mode;
   select('actions',mode);select('layers',layer);
   pose.links.forEach((link,i)=>{
    const {drive,fold}=link.phase;
    indicators[i].style.transformOrigin='left';indicators[i].style.transform='scaleX('+Math.max(drive,fold)+')';
    indicators[i].style.background=drive>fold?'var(--orange)':'#87eddf';
   });
  }
  invalid=false;
 }
 function set(on){
   playing=on;previous=null;play.setAttribute('aria-label',on?'Pause':'Play');
   play.innerHTML='<svg viewBox="0 0 18 18"><path d="'+(on?'M3 2h4v14H3zm8 0h4v14h-4z':'M4 1l12 8-12 8z')+'"/></svg>';
 }
 function animate(now){
   if(playing&&!document.hidden&&!open){t=(t+rate*Math.min(mech.maxDelta,(now-(previous??now))/mech.clock))%c.duration;invalid=true}
   previous=now;if(invalid)draw();requestAnimationFrame(animate);
 }
 const output=document.createElement('canvas'),ctx=output.getContext('2d');
 function frame(seconds,kind='film'){
   t=seconds;const anatomy=kind==='anatomy';
   const show=anatomy?film.layers[Math.min(film.layers.length-1,Math.floor(t*film.layers.length/film.anatomy))]:'fur';
   if(layer!==show){layer=show;otter.show(show)}
   view(anatomy?'Side':'Film');mode=anatomy?'Paddle':'Journey';draw();
   if(gl.isContextLost())throw Error('Graphics context lost during capture');
   const canvas=renderer.domElement;
   if(!anatomy)return canvas.toDataURL('image/jpeg',.98);
   const w=output.width=canvas.width,h=output.height=canvas.height;
   ctx.drawImage(canvas,0,0);
   ctx.fillStyle='#fffcf1';ctx.font='600 '+h*film.labelHeight+'px system-ui';
   ctx.shadowColor='#031e25';ctx.shadowBlur=h*film.labelHeight*half;
   ctx.fillText(c.layers[layer],w*film.margin,h*(1-film.margin));
   ctx.font='500 '+h*film.labelHeight*half+'px system-ui';ctx.textAlign='right';
   ctx.fillText('FIELDWORK     /     RIVER OTTER',w*(1-film.margin),h*(1-film.margin));
   return output.toDataURL('image/jpeg',.98);
 }
 if(!capture){
   if(c.modes.includes(params.get('mode')))mode=params.get('mode');
   if([...k.manual,'Film'].includes(params.get('view')))lens=params.get('view');
   if(Object.hasOwn(c.layers,params.get('layer'))){layer=params.get('layer');otter.show(layer)}
   const at=Number(params.get('at'));
   if(params.has('at')&&Number.isFinite(at)){t=clamp(at,0,c.duration);playing=false}
 }
 resize();view(lens);set(playing);draw(true);
 window.channel={frame,renderer:rendererName,state:()=>({t,mode,lens,layer,rate,playing,pan,tilt,zoom,revision:otter.revision})};
 $('loading').hidden=true;$('panel').hidden=capture;
 if(capture)return;
 const canvas=renderer.domElement;
 window.addEventListener('resize',resize);
 canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);drag=e};
 canvas.onpointermove=e=>{if(!drag)return;pan-=(e.clientX-drag.clientX)*k.orbitSensitivity;tilt=clamp(tilt+(e.clientY-drag.clientY)*k.orbitSensitivity,-k.tiltLimit,k.tiltLimit);drag=e;invalid=true};
 canvas.onlostpointercapture=()=>drag=null;
 canvas.onwheel=e=>{e.preventDefault();zoom=clamp(zoom*Math.exp(e.deltaY*k.zoomStep),k.minLens/k.lens,k.maxLens/k.lens);invalid=true};
 canvas.ondblclick=()=>{view(lens);invalid=true};
 $('camera').onchange=e=>{view(e.target.value);invalid=true};
 $('motion').onclick=()=>{$('readout').hidden=!$('readout').hidden;$('motion').setAttribute('aria-pressed',!$('readout').hidden)};
 $('rate').onclick=()=>{rate=c.rates[(c.rates.indexOf(rate)+1)%c.rates.length];$('rate').textContent=rate+'×'};
 play.onclick=()=>set(!playing);
 time.oninput=()=>{set(false);t=time.valueAsNumber;draw(true)};
 const step=n=>{set(false);t=(t+c.duration+n/film.fps)%c.duration;draw(true)};
 $('back').onclick=()=>step(-1);$('next').onclick=()=>step(1);
 $('notes').onclick=()=>{open=true;$('guide').showModal()};
 $('close').onclick=()=>$('guide').close();$('guide').onclose=()=>open=false;
 $('frame').onclick=()=>{const a=document.createElement('a');a.download='otter-'+layer+'-'+t.toFixed(mech.timeDigits)+'.png';a.href=canvas.toDataURL('image/png');a.click()};
 document.addEventListener('keydown',e=>{
  if(open||['INPUT','SELECT','BUTTON'].includes(e.target.tagName))return;
  if(e.code==='Space'){e.preventDefault();set(!playing)}
  if(e.key==='ArrowRight')step(1);if(e.key==='ArrowLeft')step(-1);
 });
 requestAnimationFrame(animate);
}
start().catch(e=>{$('loading').textContent=e.message;console.error(e)});
