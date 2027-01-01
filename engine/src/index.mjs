import {visibility,viewPasses} from './occlusion.mjs';
import {membrane} from './sections.mjs';
import {superficial} from './fascia.mjs';
import {equilibrium} from './balance.mjs';
import {decodeForms} from './forms.mjs';
import {T,vec,mat,lerp,ramp,clamp,color,attributes,finish,decode,dispose} from './common.mjs';
import {articulation} from './articulation.mjs';
import {follow} from './follow.mjs';
import {tissue} from './tissue.mjs';
import {anatomy,sectionMaterial} from './anatomy.mjs';
import {ocular} from './palpebral.mjs';
import {expression} from './expression.mjs';
import {refine,refineLayers} from './refine.mjs';
import {pads} from './pads.mjs';
import {fibers} from './fibers.mjs';

import {accelerator,compileSurface} from './kernels.mjs';
export {T,decode,compileSurface,decodeForms};
export async function openLibrary(base=new URL('../',import.meta.url)){
 const root=new URL(base,import.meta.url);
 async function fetchData(path){
   const reply=await fetch(new URL(path,root));
   if(!reply.ok)throw Error('Could not load '+path);
   return reply;
 }
 const files=['display','profiles','material','dynamics','stage','finish','mechanics','structures','visibility','transfer','coordination','strides','acting','woods','gaze','lids','blinks','attention','orientation'];
 const config=Object.fromEntries(await Promise.all(files.map(async name=>
   [name,await (await fetchData('config/'+name+'.json')).json()])));
 const load=async key=>decode(await (await fetchData('assets/'+key+'.mesh')).arrayBuffer());
 const module=await compileSurface(async()=>(await fetchData('assets/surface.wasm')).arrayBuffer());
 const forms=decodeForms(await (await fetchData('assets/forms.bin')).arrayBuffer());
 return library(config,load,module,forms);
}

export function library(settings,load,module=null,forms=null){
 const models=new Map();
 async function create(key,options={}){
   if(!Object.hasOwn(settings.profiles,key))throw Error('Unknown species');
   if(!models.has(key))models.set(key,await load(key));
   const asset=models.get(key);
   if(asset.id!==key)throw Error('The mesh belongs to a different profile');
   return creature(key,settings,asset,{module,forms:forms?.[key],...options});
 }
 return {settings,create};
}

export function creature(key,settings,asset,options={}){
 const s=settings.profiles[key],m=settings.material.mesh,c=settings.dynamics.joints;
 const root=finish(new T.Group(),s.label);
 const accel=accelerator(options.module);
 const rig=articulation(s,asset,settings);
 const palette=[...m.palette,'Organs'];
 const layers=palette.map(name=>finish(new T.Group(),name,root));
 const planes=layers.map(()=>({value:-Infinity,end:{value:Infinity}}));
 const rest=attributes(new T.BufferGeometry(),{position:asset.positions});
 rest.setIndex(new T.BufferAttribute(asset.triangles,1));
 rest.computeVertexNormals();
 const solver=tissue(s,asset,settings,rest.attributes.normal.array,accel);
 const quality=options.quality??'studio';
 if(!['compact','studio','cinema'].includes(quality))throw Error('Unknown mesh resolution');
 const high=quality!=='compact'?refine(asset,solver.graph,settings.finish.detail,accel):null;
 const displayMesh=high?.surface??asset;
 const refined=high?refineLayers(high,settings):null;
 const count=displayMesh.vertices;
 const refinedIndex=new T.BufferAttribute(displayMesh.triangles,1);
 const evaluated=[];

 const heat=new Float32Array(count*3),base=color(c.pins[0]),hot=color(c.pins[1]);
 for(let i=0;i<count;i++)base.clone().lerp(hot,displayMesh.pin[i]).toArray(heat,i*3);
 const heatAttribute=new T.BufferAttribute(heat,3);
 const inners=anatomy(s,settings,layers,planes,options.forms);
 const balance=equilibrium(root,s,asset,settings,solver,inners,rig);
 function surface(positions){
   const source=high?high.apply(positions,new Float32Array(count*3)):positions;
   const geo=attributes(new T.BufferGeometry(),{position:source},true);
   geo.setIndex(refinedIndex);geo.computeVertexNormals();
   evaluated.push({source,positions,geo});
   return geo;
 }
 function shell(index,positions,options,name){
   const geo=surface(positions);
   const part=finish(new T.Mesh(geo,sectionMaterial({...options,side:T.DoubleSide},planes[index])),name,layers[index]);
   part.castShadow=true;
   return part;
 }
 const muscle=shell(2,solver.inner,{vertexColors:true,roughness:.596},'Superficial fascia');
 const fascia=superficial(s,displayMesh,muscle.geometry,muscle.material,settings);
 const fat=shell(3,solver.fat,{color:c.fat},'Sliding adipose layer');
 const skin=shell(4,solver.skin,{vertexColors:true},'Continuous dermis');
 membrane(displayMesh,fat,settings,'islands');
 membrane(displayMesh,skin,settings,'hide');
 const pelt={geometry:surface(solver.envelope)};
 const fur=fibers(s,displayMesh,pelt.geometry,layers[5],settings.display,planes[5],settings.finish,quality,accel);
 const skinAttribute=new T.BufferAttribute(fur.skinColor,3);
 const seen=options.prior?null:ocular(settings,key);
 const face=expression(root,s,displayMesh,settings.display,seen?{...seen,quality}:null);
 const soles=pads(root,s,asset,rig,settings);
 const trace=visibility(s,asset,high,{...solver,skin:solver.envelope},accel,settings.visibility.trace,quality);
 const passes=viewPasses({fur,face,soles,balance,layers},settings.visibility,trace);
 let revision=0;
 let layer='fur',solo=false,style=0,lastTime=-1,mode='walk',pose=null;
 const slice=[s.neck.origin[2]+.089,s.fore[0][2]-.042,-.173,.161,s.hind[0][2]-.048];
 function show(name,only=false){
   const cut=name==='cut',pins=name==='pins',j=pins?4:palette.findIndex(v=>v.toLowerCase()===name);
   if(!cut&&j<0)throw Error('Unknown layer '+name);
   layer=name;solo=only;
   layers.forEach((g,i)=>{
     g.visible=(cut&&i<6)||i===j||(!only&&((j<3&&i<j)||(j===6&&i===0)));
     planes[i].value=(cut&&i>0&&i<6)?slice[i-1]:-Infinity;
     // The bones and tendons share the exposed shoulder. Stop both at
     // the muscle section so neither can pierce the coat on a bent leg.
     planes[i].end.value=cut&&i<5?slice[Math.max(1,i)]:Infinity;
   });
   layers[0].traverse(obj=>{
     if(!obj.material)return;
     const ghost=j===6;
     obj.material.transparent=ghost;obj.material.depthWrite=!ghost;
     obj.material.opacity=ghost?settings.structures.mass.opacity:1;
     obj.castShadow=!ghost;
   });
   soles.parent.visible=!only&&(j===4||j===5)&&!pins;
   face.parent.visible=!only&&(j===4||j===5)&&!pins;
   skin.geometry.setAttribute('color',pins?heatAttribute:skinAttribute);
   skin.material.userData.pattern.value=pins?0:1;
   fur.velvetMesh.visible=!only||cut;
   muscle.visible=cut;
   if(pose)draw();
 }
 function coat(index=0){
   if(!s.styles[index])throw Error('Unknown coat');
   style=index;fur.paint(s.styles[index]);face.paint(s.styles[index]);skinAttribute.needsUpdate=true;
   if(pose)draw();
 }
 function draw(){
   if(!pose)return;
   const sheet=layer==='muscle'&&(pose.state.controls.dissection??'surface')==='surface';
   muscle.visible=sheet||layer==='cut';
   if(layer==='muscle')layers[0].visible=layers[1].visible=!solo&&!sheet;
   inners.batches[2].mesh.visible=!sheet;
   if(layers[2].visible&&!sheet)inners.wrap.draw(pose,pose.state.controls.dissection==='deep');
   if(sheet)for(const p of inners.wrap.panels)p.chart.mesh.visible=false;
   if(layer==='muscle'){
     face.parent.visible=sheet;
     face.parent.children.forEach(g=>g.visible=sheet&&g.name.startsWith('Orbit'));
   }else if(face.parent.visible)face.parent.children.forEach(g=>g.visible=true);
   for(const part of [pelt,skin,fat,muscle]){
     if(part===pelt?!layers[5].visible:!part.parent.visible||!part.visible)continue;
     const geo=part.geometry;
     if(high){
       const pair=evaluated.find(b=>b.geo===geo);
       refined.update(solver.norm,revision);
       refined.layer(pair.positions,pair.source);
     }
     geo.attributes.position.needsUpdate=true;
     if(accel)accel.normals(geo);else geo.computeVertexNormals();
   }
   if(layers[5].visible)fur.update(lastTime,pose.bindings);
   if(soles.parent.visible)soles.update(solver.skin,pose);
   if(face.parent.visible)face.update(pose.drive.head,pose.state.face,lastTime,
     (sheet?muscle:layers[5].visible?pelt:skin).geometry.attributes.position.array,layers[5].visible);
 }
 // step integrates elapsed time. poseAt seeks to a static pose. A caller
 // rendering a sequence resets once and integrates each sample in order.
 function step(time,action=mode,input={},render=true){
   if(!Number.isFinite(time))throw Error('Expected a finite study time');
   if(time<lastTime||action!==mode)solver.reset();
   pose=rig.sample(time,action,balance.input(input));
   if(input.walker)follow(pose,s,asset,settings,input.walker);
   solver.step(pose);revision++;
   const organMass=inners.draw(pose,false);
   balance.measure(pose,organMass);
   mode=action;lastTime=time;
   if(render)draw();
   return pose;
 }
 function poseAt(time,action=mode,input={}){
   solver.reset();
   return step(time,action,input);
 }
 show(options.layer??'fur',options.solo??false);
 if(options.coat)coat(options.coat);
 poseAt(options.time??0,options.action??'walk');
 return {root,s,asset,passes,accel,quality,displayMesh,settings,layers,face,soles,fur,solver,balance,fascia,inners,rig,show,step,draw,poseAt,coat,
   reset:solver.reset,dispose(){dispose(root);rest.dispose();pelt.geometry.dispose()},
   get revision(){return revision},get layer(){return layer},get solo(){return solo},get style(){return style},
   get mode(){return mode},get time(){return lastTime},get pose(){return pose}};
}
