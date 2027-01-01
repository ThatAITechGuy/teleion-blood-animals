import {T,vec,clamp,ramp,dispose,lerp,TAU} from './common.mjs';
import {castPerformance,validate} from './sequence.mjs';
import {woodland} from './woodland.mjs';
import {eyeProbe} from './reflection.mjs';
import {lens} from './lens.mjs';

function typography(ctx,frame,doc,total,options){
 const w=ctx.canvas.width,h=ctx.canvas.height;
 ctx.save();ctx.clearRect(0,0,w,h);
 const t=frame.t;
 if(options.titles!==false){
   const first=doc.shots[0].duration,last=doc.shots.at(-1).duration;
   const lead=ramp(0,Math.min(.79,first*.31),t)*ramp(first,first*.78,t);
   const close=ramp(total-Math.min(1.66,last*.45),total-.19,t);
   if(lead>0){
     const x=w*.066,y=h*.358;
     const field=ctx.createLinearGradient(0,0,w*.72,0);
     field.addColorStop(0,'rgba(8,18,14,.81)');field.addColorStop(.52,'rgba(8,18,14,.49)');field.addColorStop(1,'rgba(8,18,14,0)');
     ctx.globalAlpha=lead;ctx.fillStyle=field;ctx.fillRect(0,0,w,h);
     ctx.translate(x,y-lerp(-h*.026,0,lead));
     ctx.fillStyle='#efba72';ctx.font='600 '+(h*.023)+'px sans-serif';
     ctx.letterSpacing=(h*.004)+'px';ctx.fillText((doc.subtitle??'Fieldwork').toUpperCase(),1,0,w*.43);
     ctx.letterSpacing='0px';ctx.font=(h*.094)+'px Georgia, serif';
     ctx.fillStyle='#fff5dd';ctx.fillText(doc.title,0,h*.124,w*.45);
     ctx.fillStyle='#e8ac68';ctx.fillRect(1,h*.17,w*.081,Math.max(1,h*.002));
     ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=1;
   }
   if(close>0){
     ctx.fillStyle='rgba(9,22,19,'+close+')';ctx.fillRect(0,0,w,h);
     ctx.globalAlpha=ramp(.42,1,close);
     ctx.fillStyle='#f0ba7c';ctx.font='600 '+(h*.03)+'px sans-serif';
     ctx.letterSpacing=(h*.009)+'px';ctx.textAlign='center';
     ctx.fillText('FIELDWORK',w*.5,h*.504);ctx.globalAlpha=1;
   }
 }
 if(options.captions){
   ctx.font='500 '+(h*.034)+'px sans-serif';ctx.textAlign='center';
   const tw=Math.min(ctx.measureText(frame.shot.note).width,w*.83);
   ctx.fillStyle='rgba(6,19,16,.77)';ctx.beginPath();
   ctx.roundRect((w-tw)*.5-h*.028,h*.844,tw+h*.056,h*.071,h*.018);ctx.fill();
   ctx.fillStyle='#fff8e3';ctx.fillText(frame.shot.note,w*.5,h*.891,w*.83);
 }
 ctx.restore();
}

export async function cinema(lib,story,{quality='compact',width=960,height=540,renderer=null}={}){
 const cfg=lib.settings,settings=cfg.woods.render;
 validate(story,cfg);
 const own=!renderer;
 const engine=renderer??new T.WebGLRenderer({antialias:false,alpha:false,preserveDrawingBuffer:true,powerPreference:'high-performance'});
 engine.shadowMap.enabled=true;
 engine.shadowMap.type=T.PCFShadowMap;
 engine.toneMapping=T.ACESFilmicToneMapping;
 engine.toneMappingExposure=1.0;
 const scene=new T.Scene();
 const camera=new T.PerspectiveCamera(32,width/height,settings.near,settings.far);
 const print=lens(engine,camera,cfg.woods,quality,cfg.finish.hyperreal);
 const stage=woodland(scene,cfg,story,quality);
 const probe=eyeProbe(engine,stage,cfg,quality);
 const labels=document.createElement('canvas'),ctx=labels.getContext('2d');
 const master=document.createElement('canvas'),ink=master.getContext('2d');
 const map=new Map();
 try{
   for(const actor of story.cast){
     const subject=await lib.create(actor.species,{quality,coat:actor.coat});
     subject.fur.texture(actor.finish);
     subject.passes.set(camera);
     scene.add(subject.root);map.set(actor.id,subject);
   }
 }catch(e){
   destroy();throw e;
 }
 let play=castPerformance(story,cfg,map),previous=null;
 function resize(w,h){
   if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||w*h>settings.maxPixels)throw Error('Invalid frame dimensions');
   width=w;height=h;engine.setSize(w,h,false);print.resize(w,h);
   labels.width=master.width=w;labels.height=master.height=h;
   camera.aspect=w/h;camera.updateProjectionMatrix();
 }
 resize(width,height);
 const worldKey=doc=>JSON.stringify([doc.cast.map(a=>[a.id,a.species]),doc.props]);
 const original=worldKey(story);
 function edit(doc){
   validate(doc,cfg);
   if(original!==worldKey(doc))throw Error('Rebuild the stage for a different cast or prop set');
   const next=castPerformance(doc,cfg,map);
   for(const a of doc.cast){
     const subject=map.get(a.id);
     if(a.coat!==subject.style)subject.coat(a.coat);
     subject.fur.texture(a.finish);
   }
   story=doc;play=next;previous=null;
 }
 function frame(seconds,options={}){
   const cue=play.clock.sample(seconds);
   const advance=options.continuous&&previous&&previous.time<cue.time&&cue.time-previous.time<settings.maxDt;
   const sample=play.sample(seconds,advance?'step':'seek'),view=sample.camera;
   if(options.camera){
     const override=options.camera;
     if(override.eye)view.eye.fromArray(override.eye);
     if(override.target)view.target.fromArray(override.target);
     if(override.lens)view.lens=override.lens;
     view.focus=override.focus??view.eye.distanceTo(view.target);
   }
   camera.fov=view.lens;camera.position.copy(view.eye);camera.lookAt(view.target);
   camera.updateProjectionMatrix();camera.updateMatrixWorld();
   stage.update(sample,camera,options.lighting);
   probe.update(sample,options.lighting);
   for(const {animal} of sample.players.values()){
     const local=animal.root.worldToLocal(camera.position.clone());
     const trace=options.rays??'off';
     animal.passes.shade(camera,trace,'study',trace!=='off',animal.revision,local);
   }
   print.render(scene,view,options,sample,stage);
   if(options.finish){
     engine.getContext().finish();print.render(scene,view,options,sample,stage);engine.getContext().finish();
   }
   typography(ctx,sample,story,play.clock.duration,options);
   previous=sample;
   return sample;
 }
 function combine(){
   ink.drawImage(engine.domElement,0,0);
   ink.drawImage(labels,0,0);
   return master;
 }
 function destroy(){
   probe.dispose();stage.dispose();print.dispose();map.forEach(subject=>subject.dispose());
   if(own){engine.dispose();engine.forceContextLoss()}
 }
 return {probe,renderer:engine,canvas:engine.domElement,labels,stage,camera,map,scene,master,frame,combine,edit,resize,dispose:destroy,
   get now(){return previous},get clock(){return play.clock},get doc(){return story},get system(){return play}};
}
