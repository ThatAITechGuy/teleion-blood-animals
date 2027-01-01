import {T,vec,noise,TAU,color,finish,clamp,lerp,dispose} from './common.mjs';
import {topography,plant} from './terrain.mjs';
import {canopy} from './canopy.mjs';
import {windField} from './filter-light.mjs';
import {acorn} from './seed.mjs';

function contactShadow(parent,opacity){
 const plane=finish(new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
   transparent:true,depthWrite:false,uniforms:{alpha:{value:opacity}},
   vertexShader:`varying vec2 p;
     void main(){p=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
   fragmentShader:`varying vec2 p;uniform float alpha;
     void main(){gl_FragColor=vec4(.014,.007,.004,alpha*pow(max(0.,1.-dot(p,p)),2.3));}`
 })),'Contact shadow',parent);
 plane.rotation.x=-TAU*.25;
 return (at,width,depth,yaw,intensity=1)=>{
   plane.material.uniforms.alpha.value=opacity*clamp(intensity);
   plane.position.set(at.x,.001,at.z);plane.scale.set(width,depth,1);
   plane.rotation.set(-TAU*.25,yaw,0,'YXZ');
 };
}

// Blend the low points of the shell, scales and stem. Contact travels
// along the path even as the spinning object's center rises and falls.
function restingPoint(frame,r,seed){
 const {position,rotation,floor}=frame,c=seed.contact;
 const axis=vec(0,1,0).applyQuaternion(rotation),low=vec(0,-1,0);
 low.addScaledVector(axis,axis.y).normalize();
 const spot=vec(),p=vec();
 let total=0;
 function include(v){
   const weight=Math.exp(-c.sharp*(floor/r+v.y));
   total+=weight;spot.addScaledVector(v,weight);
 }
 for(const [h,w] of seed.shell)include(p.copy(axis).multiplyScalar(h).addScaledVector(low,w));
 for(const [i,[h,w]] of seed.cup.entries())
   include(p.copy(axis).multiplyScalar(h).addScaledVector(low,w+(i>0&&i<=seed.capRows?c.scale:0)));
 for(const point of seed.stalk){
   p.fromArray(point).applyQuaternion(rotation);p.y-=c.stem;include(p);
 }
 return spot.multiplyScalar(r/total).add(position);
}

function skyDome(parent){
 const state={top:{value:color(0)},haze:{value:color(0)},fogTint:{value:color(0)},sunAt:{value:vec()}};
 const mesh=finish(new T.Mesh(new T.SphereGeometry(57,32,16),
    new T.ShaderMaterial({uniforms:state,side:T.BackSide,depthWrite:false,
      vertexShader:`varying vec3 ray;
      void main(){ray=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:`
        varying vec3 ray;uniform vec3 top,haze,fogTint,sunAt;
        void main(){
          vec3 dir=normalize(ray);
          float lift=smoothstep(-.03,.58,dir.y);
          float d=max(0.,dot(dir,sunAt));
          vec3 c=mix(fogTint,top,lift);
          c+=haze*(.31*pow(d,7.)+.92*pow(d,78.)+3.1*pow(d,1180.));
          gl_FragColor=vec4(c,1.);
          #include <colorspace_fragment>
        }`
    })),'Autumn sky',parent);
 mesh.renderOrder=-100;
 return (p,sun,camera)=>{
   mesh.position.copy(camera.position);
   state.top.value.set(p.upper);state.haze.value.set(p.haze);
   state.sunAt.value.copy(sun);state.fogTint.value.set(p.fog);
 };
}

export function woodland(scene,settings,doc,quality){
 const c=settings.woods,s=c.sun;
 const random=noise(c.seed),set=finish(new T.Group(),'Oak clearing',scene);
 const sky=skyDome(set);
 const key=finish(new T.DirectionalLight(),'Sun through canopy',set);
 const rim=finish(new T.DirectionalLight(),'Warm edge',set);
 const fill=finish(new T.HemisphereLight(),'Sky and soil',set);
 rim.position.set(...s.back);key.target.position.set(1,0,0);set.add(key.target);
 key.castShadow=true;key.shadow.bias=s.bias;key.shadow.normalBias=s.normal;key.shadow.radius=s.soft;
 const size=quality==='cinema'?c.render.cinemaShadows:quality==='compact'?c.render.previewShadows:c.render.shadows;
 key.shadow.mapSize.set(size,size);
 Object.assign(key.shadow.camera,{left:-s.arc,right:s.arc,bottom:-s.arc,top:s.arc,near:s.near,far:s.far});
 key.shadow.camera.updateProjectionMatrix();
 scene.fog=new T.Fog(c.sky.autumn.fog,c.sky.autumn.fogNear,c.sky.autumn.fogFar);
 const field=windField(c);
 topography(set,c.floor,random,c.surface);plant(set,random,c.oak,field);
 const breeze=canopy(set,c,doc.props,random,field);
 const actors=new Map(doc.cast.map(a=>[a.id,{core:contactShadow(set,c.render.bodyShadow),
   feet:Array.from({length:4},()=>contactShadow(set,c.render.footShadow)),
   pressure:Array.from({length:4},()=>contactShadow(set,c.feet.shadow))}]));
 const props=new Map(doc.props.map(p=>{
   const object=acorn(p,settings);set.add(object);
   return [p.id,{object,p,shadow:contactShadow(set,c.render.groundShadow),edge:contactShadow(set,c.seedBody.contact.occlusion)}];
 }));
 function illuminate(frame,camera,overrides={}){
   const p=c.sky[frame.light],az=(overrides.azimuth??p.azimuth)*TAU/360,el=(overrides.elevation??p.elevation)*TAU/360;
   const dir=vec(Math.sin(az)*Math.cos(el),Math.sin(el),Math.cos(az)*Math.cos(el));
   const fog=scene.fog;
   fog.color.set(p.fog);fog.near=p.fogNear;fog.far=p.fogFar;
   sky(p,dir,camera);
   const direct=overrides.key??1,indirect=overrides.fill??1,outline=overrides.rim??1;
   fill.color.set(p.hemi);fill.groundColor.set(p.soil);fill.intensity=p.skyPower*indirect;
   key.color.set(p.light);key.intensity=p.sunPower*direct;
   key.position.copy(key.target.position).addScaledVector(dir,s.distance);
   rim.color.set(p.back);rim.intensity=p.rimPower*outline;
   for(const {animal} of frame.players.values()){
     const u=animal.fur.uniforms;
     u.mistBand.value.set(fog.near,fog.far);
     u.mistColor.value.copy(fog.color);
     u.keyLight.value.copy(dir);u.edgeLight.value.copy(rim.position).normalize();
     u.sun.value.copy(key.color).multiplyScalar(direct*p.energy*s.key);
     u.sky.value.copy(fill.color).multiplyScalar(indirect*p.energy*s.ambient);
     u.bounce.value.copy(fill.groundColor).multiplyScalar(indirect*p.energy);
     u.back.value.copy(rim.color).multiplyScalar(outline*s.rim*p.energy);
   }
 }
 function update(frame,camera,light){
   illuminate(frame,camera,light);field.update(frame.time,key,light);breeze(frame.time);
   for(const [id,prop] of props){
     const state=frame.objects.get(id),{position,rotation,floor}=state,r=prop.p.radius,detail=c.seedBody.contact;
     prop.object.position.copy(position);prop.object.quaternion.copy(rotation);
     prop.shadow(position,1.68*r,1.5*r,0,clamp(1.14-position.y*.45/r));
     prop.edge(restingPoint(state,r,c.seedBody),detail.width*r,detail.length*r,0,
       1-clamp((position.y-floor)/(r*detail.fade)));
   }
   for(const [id,{animal,cue,pose,actor}] of frame.players){
     const {core,feet,pressure}=actors.get(id),k=actor.scale;
     const body=animal.root.matrixWorld;
     core(frame.locate(id+'.root'),.62*k,k*1.48,cue.root.yaw);
     for(const l of pose.links){
       const radius=animal.s.pads;
       const at=l.foot.clone().add(vec(0,0,-radius.length*.51).applyQuaternion(l.toeRotation)).applyMatrix4(body);
       feet[l.id](at,k*radius.width*2.31,k*radius.length*1.68,cue.root.yaw,1-Math.max(l.phase.raise,at.y/k-radius.radius)*3.78);
       // The broad shadow stays under the foot. The narrower one follows
       // from the heel to the toes as the load rolls forward.
       const q=c.feet,pad=l.paw.pivot.clone().lerp(l.paw.point,q.reach);
       const gap=clamp(pad.y/(radius.radius*q.rise));
       pad.applyMatrix4(body);
       pressure[l.id](pad,k*radius.width*q.width,k*radius.length*q.depth,cue.root.yaw+(l.phase.twist??0),
         Math.pow(1-gap,q.softness)*lerp(q.sole,1,clamp(l.phase.pressure)));
     }
   }
 }
 return {set,key,rim,fill,field,update,dispose(){key.shadow.dispose();dispose(set);scene.fog=null}};
}
