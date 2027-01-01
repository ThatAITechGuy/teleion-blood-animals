// A single low-resolution picture of the clearing drives both corneas.
// It depends only on the selected light, never on the order of frame seeks.
// Small devices still get the analytic sky, light and pupil response.
import {T,vec,clamp} from './common.mjs';

export function eyeProbe(engine,stage,settings,quality){
 const c=settings.woods.probe,size=c.size[quality];
 let key='',captures=0;
 const buffer=size?new T.WebGLCubeRenderTarget(size,{generateMipmaps:true,
   minFilter:T.LinearMipmapLinearFilter}):null;
 const camera=buffer?new T.CubeCamera(c.near,c.far,buffer):null;
 // A separate scene references the same permanent meshes. Dynamic animals,
 // the tracked seed, motes and contact shadows must not be in the capture.
 const backdrop=new T.Scene();
 if(buffer){
   for(const obj of stage.set.children){
     if(obj.isLight||obj===stage.key.target||(obj.isMesh&&!obj.material.transparent&&obj.name!=='Falling leaves')){
       const clone=obj.clone();
       if(clone.isLight&&obj.target)clone.target=obj.target;
       clone.castShadow=false;clone.receiveShadow=false;
       backdrop.add(clone);
       clone.userData.sourceObject=obj;
     }
   }
   camera.position.set(...c.anchor);
 }
 const direction=vec();
 function update(sample,overrides={}){
   const sun=stage.key;
   direction.subVectors(sun.position,sun.target.position).normalize();
   const cfg=settings.woods.sky;
   const power=clamp(sun.intensity/cfg.autumn.sunPower,0,1);
   const next=[sample.light,overrides.key,overrides.fill,overrides.rim,overrides.azimuth,overrides.elevation].join('/');
   if(buffer&&next!==key&&overrides.reflections!==false){
     for(const obj of backdrop.children){
       const orig=obj.userData.sourceObject;
       if(obj.isLight){
         obj.color.copy(orig.color);obj.intensity=orig.intensity;
         if(obj.groundColor)obj.groundColor.copy(orig.groundColor);
         obj.position.copy(orig.position);
       }
       if(obj.name==='Autumn sky')obj.position.copy(camera.position);
     }
     backdrop.fog=stage.set.parent.fog;
     const field=stage.field.uniforms;
     const clock=field.gustClock.value,breeze=field.gustScale.value;
     try{
       field.gustClock.value=c.captureTime;field.gustScale.value=0;
       camera.update(engine,backdrop);
       key=next;captures++;
     }finally{
       field.gustClock.value=clock;field.gustScale.value=breeze;
     }
   }
   for(const {animal} of sample.players.values()){
     for(const eye of animal.face.eyes.eyes)eye.illuminate(direction,power,overrides.reflections===false?null:buffer?.texture);
   }
 }
 return {update,get captures(){return captures},dispose(){buffer?.dispose();backdrop.clear()}};
}
