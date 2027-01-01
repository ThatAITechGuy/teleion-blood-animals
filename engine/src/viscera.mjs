import {T,X,Y,Z,SIDES,TAU,clamp,color,vec,mat,quat,mix,finish} from './common.mjs';

// An arrangement of simplified volumes in local chest, waist and pelvic
// coordinates. Their relative masses stay constant through each breath.
export function viscera(s,settings,group,material){
 const c=settings.structures.viscera,m=settings.material.mesh;
 const {torso}=s;
 const sections={head:{center:s.neck.origin,radii:s.skull},chest:torso.at(-4),middle:torso.at(-3),
   waist:torso.at(-2),pelvis:torso.at(-1)};
 const massPoints=[],dims=vec(),q=quat(),axis=vec(),tf=mat(),tint=color(0);
 const max=settings.dynamics.joints.bundleBudget[3];
 const geometry=new T.SphereGeometry(1,...c.segments);
 const bodies=finish(new T.InstancedMesh(geometry,material,max),'Organ volumes',group);
 bodies.castShadow=true;
 const models=c.organs.map(([name,region,x,y,z,rx,ry,rz,paint,mass])=>{
   const {radii,center}=sections[region],scale=vec(...radii);
   const base=vec(x,y,z).multiply(scale).add(vec(...center));
   const size=vec(rx,ry,rz).multiply(scale);
   const key=region==='head'?'head':'axis'+Math.round(clamp((base.z/m.torsoSpan+1)/2)*m.bodyCount);
   return {name,region,base,key,size,paint,mass,point:vec(),heart:name==='Heart',lung:/lung|lobe/.test(name)&&region==='chest'};
 });
 const rest=vec(),core=vec(),mass=vec(),waist=sections.waist;
 const index=z=>Math.round(clamp((z/m.torsoSpan+1)/2)*m.bodyCount);
 const ref=vec(),span=vec(),digestive=new Set(c.digestive);
 const proportions=Object.fromEntries(models.map(obj=>[obj.name,obj.mass]));
 function write(name,p,orientation,size,paint,relative){
   const i=bodies.count++;
   if(i>=max)throw Error('Increase organ capacity in the joint grid');
   bodies.setMatrixAt(i,tf.compose(p,orientation,size));bodies.setColorAt(i,tint.set(paint));
   const record=massPoints[i]??={name,point:vec(),mass:0};
   record.name=name;record.point.copy(p);record.mass=relative;
 }
 function conduit(name,a,b,w,hue,weight){
   const d=axis.subVectors(b,a).length();
   q.setFromUnitVectors(Y,axis.normalize());
   write(name,ref.lerpVectors(a,b,.5),q,dims.set(w,d*.729,w),hue,weight);
 }
 function update(pose){
   bodies.count=0;
   const {state,drive}=pose;
   const breathing=state.breathing,beat=(.5+.5*Math.sin(TAU*c.pulse*state.time))**3;
   const shift=c.slide*breathing,pressure=c.breath*breathing;
   const fill=clamp(state.controls.fill??1,settings.structures.mass.min,settings.structures.mass.max);
   const points={};
   for(const obj of models){
     const {name,point,base,size,key,paint,heart,lung}=obj;
     const frame=drive[key],volume=digestive.has(name)?Math.cbrt(fill):1;
     point.copy(base);
     if(key!=='head')point.z+=shift*size.z;
     if(heart)point.y+=c.beat*size.y*beat;
     point.applyMatrix4(frame);q.setFromRotationMatrix(frame);
     dims.copy(size).multiplyScalar(volume);
     if(lung)dims.multiplyScalar(1+pressure);
     if(heart)dims.multiplyScalar(1-c.beat*beat);
     write(name,point,q,dims,paint,proportions[name]);
     points[name]=point;
   }
   const ab=vec(...waist.center),radius=vec(...waist.radii),w=radius.x*c.intestine;
   function trunk(x,y,z){
     const p=vec(x,y,z+shift).multiply(radius).add(ab);
     return p.applyMatrix4(drive['axis'+index(p.z)]);
   }
   const length=c.coils*c.folds;
   const gutPoint=t=>{
     const phase=TAU*t*c.coils;
     return trunk(.538*Math.sin(phase),-.287+.196*Math.cos(phase)+.099*Math.sin(2*phase),
        -.434+.91*t+.081*Math.cos(phase));
   };
   let prev=gutPoint(0);
   for(let k=1;k<=length;k++){
     const next=gutPoint(k/length);
     conduit('Bowel',prev,next,w*Math.cbrt(fill),k%2?c.hue:c.loop,c.mass.gut/length);
     prev=next;
   }
   const tubes=pose.collar.map((p,i)=>p.clone().addScaledVector(Y,-s.neck.throatWidth*(.47+.18*Math.sin(i/pose.collar.length*Math.PI))));
   for(let i=1;i<tubes.length;i++){
     const a=tubes[i-1],b=tubes[i],n=tubes.length-1;
     conduit('Trachea',a,b,w,c.trachea,c.mass.airway/n);
     conduit('Esophagus',a.clone().addScaledVector(Y,w*1.76),b.clone().addScaledVector(Y,w*1.76),w*.7,c.outer,c.mass.throat/n);
   }
   for(const side of SIDES){
     const target=side<0?points['Left lung']:points['Right lung'];
     conduit('Bronchus',tubes[0],target,w*.654,c.trachea,c.mass.airway*.271);
   }
   const dome=vec(...sections.middle.center);
   dome.z+=shift*radius.z;
   const plate=drive['axis'+index(dome.z)];
   dome.applyMatrix4(plate);
   write('Diaphragm',dome,q.setFromRotationMatrix(plate),dims.set(radius.x*.97,radius.y*.981,w*.628),c.diaphragm,c.mass.airway);
   let a=points.Heart;
   for(let k=1;k<pose.axis.length;k++){
     const b=pose.axis[k].clone().addScaledVector(Y,-radius.y*.381);
     conduit('Aorta',a,b,w*.396,c.artery,c.mass.vessels/(pose.axis.length-1));
     a=b;
   }
   massPoints.length=bodies.count;
   const weights=state.controls.organWeights??{};
   let sum=0;core.set(0,0,0);
   for(const item of massPoints){
     const gain=clamp(Number(weights[item.name]??1),settings.structures.mass.min,settings.structures.mass.max);
     item.current=item.mass*gain*(digestive.has(item.name)?fill:1);
     core.addScaledVector(item.point,item.current);sum+=item.current;
   }
   core.divideScalar(sum);
   bodies.instanceMatrix.needsUpdate=true;bodies.instanceColor.needsUpdate=true;
   return sum;
 }
 return {update,bodies,models,massPoints,center:core};
}
