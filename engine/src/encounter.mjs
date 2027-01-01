// A portrait uses the film's animal, local lights and camera filter.
// A frame query is absolute. Scrubbing in either direction is reproducible.
import {T,vec,clamp,lerp,ramp,TAU,eyeBasis} from './common.mjs';
import {headshot,windowAt,align} from './headshot.mjs';
import {attention} from './attention.mjs';
import {jointPosition} from './acting.mjs';
import {woodland} from './woodland.mjs';
import {eyeProbe} from './reflection.mjs';
import {lens} from './lens.mjs';
import {eventTime,response} from './palpebral.mjs';

export function performanceAt(settings,spec,take,frame,clock='fitted',fixed=false,paired=true,tracked=true){
 const data=settings.blinks,p=settings.gaze.portrait;
 const e=data.events[take];
 const dims=p.gesture[take];
 const t=eventTime(data,e,frame);
 const look=seconds=>ramp(-p.shoulder,e.clock.close+e.clock.squeeze+e.clock.open,seconds);
 const phase=look(t),lead=look(t+p.lead);
 const cue=(i,u)=>fixed?0:lerp(dims[i],dims[i+1],u);
 const blink=response({...data,prior:spec.prior},take,frame,clock);
 const {single=0,foldRight=0}=attention(settings,take,frame,paired);
 const face={foldRight,x:cue(0,phase),y:cue(2,phase),lower:0,nudge:0,tilt:fixed?0:p.tilt*Math.sin(Math.PI*phase),
   blink,crouch:0,rise:0,ears:fixed?0:p.ear*lead,tail:0,jaw:0,
   eyeX:cue(0,lead),eyeY:cue(2,lead)};
 const motion=headshot(settings,take,frame);
 const controls=settings.acting.gesture;
 const yawRange=settings.profiles.fox.gait.look*controls.turn;
 const drive={yaw:fixed?0:motion.yaw,pitch:fixed?0:motion.pitch};
 if(tracked){
   face.x=clamp(drive.yaw/yawRange,-1,1);
   face.y=clamp((drive.pitch-controls.idle)/controls.pitch,-1,1);
   face.eyeX=fixed?0:clamp(motion.ahead/yawRange,-1,1);
   face.eyeY=fixed?0:clamp(motion.up/controls.pitch,-1,1);
   face.tilt=0;face.ears=0;
 }
 const input={performance:face,blink,single,headPose:tracked?drive:null,pinna:p.pinna};
 return {time:p.time+motion.t,dt:t,blink,input,motion};
}

export async function encounter(lib,{quality='studio',profile='fox',prior=false,renderer=null}={}){
 const cfg=lib.settings,g=cfg.gaze,c=g.portrait,d=cfg.woods.render;
 const spec=cfg.lids[g.cast[profile].library];
 const own=renderer==null;
 const gl=renderer??new T.WebGLRenderer({antialias:false,alpha:false,preserveDrawingBuffer:true,powerPreference:'high-performance'});
 gl.shadowMap.enabled=true;gl.shadowMap.type=T.PCFShadowMap;
 gl.toneMapping=T.ACESFilmicToneMapping;gl.toneMappingExposure=1.0;
 const camera=new T.PerspectiveCamera(g.aim.eye.angle,1,d.near,d.far);
 const scene=new T.Scene(),actor={id:profile,scale:1};
 const stage=woodland(scene,cfg,{cast:[actor],props:[]},quality);
 const probe=eyeProbe(gl,stage,cfg,quality);
 const image=lens(gl,camera,cfg.woods,quality,cfg.finish.hyperreal);
 let animal=await lib.create(profile,{quality,prior});
 animal.root.position.set(...c.centre);
 scene.add(animal.root);animal.root.updateMatrixWorld(true);
 const players=new Map(),at=()=>jointPosition(animal,'root');
 const sameLight=new Set(Object.keys(cfg.woods.sky));
 const view={eye:camera.position,target:vec()};
 animal.passes.set(camera);
 const eyes=[eyeBasis(animal.s,-1),eyeBasis(animal.s,1)],origin=vec(...animal.s.neck.origin);
 function resize(w,h){
   if(!Number.isInteger(w)||!Number.isInteger(h)||w<=0||h<=0||w*h>d.maxPixels)throw RangeError('Check portrait dimensions');
   gl.setSize(w,h,false);image.resize(w,h);camera.aspect=w/h;
 }
 function frame(f,{take='turn',clock='fitted',angle='face',zoom=1,yaw=0,pitch=0,coat=0,layer='fur',
        light='autumn',lighting={},heading=c.heading,blink,fixed=false,paired=true,tracked=true,rays='off',depth=true,exposure=1,finish=false,material}={}){
   const q=g.aim[angle];
   if(!q||!sameLight.has(light))throw RangeError('Choose a camera and lighting preset');
   const state=performanceAt(cfg,spec,take,f,clock,fixed,paired,tracked);
   if(animal.layer!==layer)animal.show(layer);
   if(animal.style!==coat)animal.coat(coat);
   if(material&&Object.hasOwn(cfg.finish.coats,material))animal.fur.texture(material);
   if(blink!==undefined)state.input.blink=state.input.performance.blink=state.blink=clamp(blink);
   const azimuth=heading*TAU/360;
   animal.root.rotation.y=azimuth;animal.root.updateMatrixWorld(true);
   const pose=animal.poseAt(state.time,'look',state.input);
   const root=animal.root.matrixWorld;
   const sample={time:state.time,players,light,locate:at,objects:new Map()};
   players.set(profile,{animal,pose,cue:{root:{yaw:azimuth}},actor});
   // Restrict tracking to the point of interest. The muzzle moves freely
   // when the head turns. A smaller field of view follows one eye.
   const target=view.target;
   camera.clearViewOffset();
   if(angle==='match'){
     const anchor=eyes[state.motion.c.side<0?0:1];
     const patch=windowAt(cfg,take,camera.aspect,zoom);
     view.focus=align(camera,target,state.motion,patch,animal,pose,anchor,yaw,pitch);
   }else{
     const eye=eyes[q.angle+yaw<0?0:1];
     if(angle==='eye')target.copy(eye.center).addScaledVector(eye.n,animal.s.eyes.rise);
     else if(angle==='muzzle')target.copy(origin).add(vec(...animal.s.nose.center));
     else target.copy(origin).add(vec(...q.look));
     const watch=target.clone().applyMatrix4(pose.drive.head).applyMatrix4(root);
     const a=(q.angle+yaw)*TAU/360,b=(q.above+pitch)*TAU/360;
     const dir=vec(Math.sin(a)*Math.cos(b),Math.sin(b),-Math.cos(a)*Math.cos(b));
     const ahead=dir.clone().transformDirection(pose.drive.head).transformDirection(root);
     dir.transformDirection(root);
     dir.lerp(ahead,1-q.lock).normalize();
     target.copy(watch);
     camera.position.copy(watch).addScaledVector(dir,q.distance);
     camera.lookAt(target);
     const height=q.height*Math.max(1,c.minHeight/camera.aspect)/clamp(zoom,...c.magnify);
     camera.fov=Math.atan(height/(2*q.distance))*720/TAU;
     camera.updateProjectionMatrix();camera.updateMatrixWorld();
     const focus=eye.center.clone().addScaledVector(eye.n,animal.s.eyes.rise).applyMatrix4(pose.drive.head).applyMatrix4(root);
     view.focus=angle==='muzzle'?q.distance:camera.position.clone().sub(focus).dot(dir);
   }
   view.aperture=q.aperture;
   const params={...c.light,...lighting};params.azimuth+=heading;
   stage.update(sample,camera,params);probe.update(sample,params);
   const local=animal.root.worldToLocal(camera.position.clone());
   animal.passes.shade(camera,rays,'study',rays!=='off',animal.revision,local);
   image.render(scene,view,{lighting:params,depth,exposure},sample,stage);
   if(finish)gl.getContext().finish();
   return {time:state.time,frame:f,blink:state.blink,focus:view.focus,take,clock};
 }
 async function shape(earlier){
   if(earlier===prior)return;
   const next=await lib.create(profile,{quality,prior:earlier});
   next.root.position.set(...c.centre);
   const flags=animal.passes.flags.get(camera);
   next.passes.set(camera,flags);
   scene.remove(animal.root);
   animal.dispose();
   animal=next;
   prior=earlier;
   scene.add(animal.root);
 }
 function dispose(){
   probe.dispose();image.dispose();stage.dispose();animal.dispose();
   if(own){gl.dispose();gl.forceContextLoss()}
 }
 return {frame,resize,shape,dispose,get animal(){return animal},stage,probe,camera,scene,renderer:gl,canvas:gl.domElement};
}
