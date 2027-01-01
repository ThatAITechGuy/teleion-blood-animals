import {T,vec,mat,quat,clamp,lerp,fract,finish,color,noise,TAU,attributes,dispose} from './common.mjs';

function loadPbrTex(file,srgb=false,repeat=1){
 const data=new Uint8Array(srgb?[112,104,86,255]:[128,128,255,255]);
 const fallback=new T.DataTexture(data,1,1,T.RGBAFormat);
 fallback.colorSpace=srgb?T.SRGBColorSpace:T.NoColorSpace;
 fallback.wrapS=fallback.wrapT=T.RepeatWrapping;
 fallback.needsUpdate=true;
 if(typeof window==='undefined'||window.fieldworkBundle)return fallback;
 try{
   const url=new URL('../assets/pbr/'+file,import.meta.url).href;
   const loader=new T.TextureLoader();
   const tex=loader.load(url,t=>{
     t.wrapS=t.wrapT=T.RepeatWrapping;
     t.repeat.set(repeat,repeat);
     t.anisotropy=8;
     t.colorSpace=srgb?T.SRGBColorSpace:T.NoColorSpace;
     t.needsUpdate=true;
   },undefined,()=>{});
   tex.wrapS=tex.wrapT=T.RepeatWrapping;
   tex.repeat.set(repeat,repeat);
   tex.colorSpace=srgb?T.SRGBColorSpace:T.NoColorSpace;
   return tex;
 }catch{
   return fallback;
 }
}

// Paint a deterministic, layered woodland canopy behind the actual 3D ground.
// Adds structured multi-scale foliage clusters and subtle film grain so the
// backdrop retains natural 1/f^beta optical texture rather than flat color blobs.
function canopy(p,land){
 const rand=noise(land.seed);
 const canvas=document.createElement('canvas'),[w,h]=land.background;
 canvas.width=w;canvas.height=h;
 const ctx=canvas.getContext('2d');
 function glow(x,y,r,a,col){
   const g=ctx.createRadialGradient(x,y,0,x,y,r);
   g.addColorStop(0,col);g.addColorStop(1,col+'00');
   ctx.globalAlpha=a;ctx.fillStyle=g;ctx.fillRect(x-r,y-r,r*2,r*2);
 }
 const g=ctx.createLinearGradient(0,0,0,h);g.addColorStop(0,p.top);g.addColorStop(.54,p.middle);g.addColorStop(1,p.base);
 ctx.fillStyle=g;ctx.fillRect(0,0,w,h);
 glow(w*.653,h*.372,w*.51,p.fogPower*.62,p.fog);
 if(p.trees){
   for(const [n,depth,radius,density] of land.layers){
     for(let j=0;j<n;j++){
       const x=rand()*w,wid=(.28+rand()*.86)*w*radius;
       const base=h*(depth+rand()*.1),angle=rand()*.13-.065;
       ctx.save();ctx.translate(x,base);ctx.rotate(angle);
       ctx.fillStyle=p.shadow;ctx.globalAlpha=(.52+rand())*density;
       ctx.fillRect(-wid*.5,-h*1.25,wid,h*1.25);
       ctx.fillStyle=p.fog;ctx.globalAlpha=.14;
       ctx.fillRect(wid*.29,-h*1.25,wid*.14,h*1.25);
       ctx.restore();
     }
   }
   // Layered mid-distance woodland foliage & mossy branch silhouettes
   for(let i=0;i<240;i++){
     const x=rand()*w,y=(.12+rand()*.76)*h,r=(.014+rand()*.042)*w;
     ctx.globalAlpha=.14+rand()*.22;
     ctx.fillStyle=rand()<.55?p.shadow:(rand()<.5?p.shade:p.base);
     ctx.beginPath();ctx.ellipse(x,y,r*(.9+rand()*.7),r*(.5+rand()*.6),rand()*TAU,0,TAU);ctx.fill();
   }
   for(let i=0;i<land.bokeh;i++){
     const x=rand()*w,y=Math.pow(rand(),1.68)*h*.78,r=(.005+rand()*.022)*w;
     ctx.globalAlpha=.09+rand()*.18;
     ctx.fillStyle=rand()<.726?p.fog:p.rim;
     ctx.beginPath();ctx.arc(x,y,r,0,TAU);ctx.fill();
   }
   for(let i=0;i<land.rays;i++){
     ctx.globalAlpha=rand()*.048;ctx.fillStyle=p.rim;
     const x=(.58+rand()*.4)*w,d=rand()*.065*w;
     ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x+d,0);ctx.lineTo(x-.3*w+d,h*.84);ctx.lineTo(x-.3*w,h*.84);ctx.closePath();ctx.fill();
   }
   glow(w*.74,h*.34,w*.305,p.fogPower*.42,p.fog);
   glow(w*.031,h*.23,w*.452,.66,p.shadow);
   glow(w*.936,h*.452,w*.263,.42,p.shadow);
   const soft=Math.max(2,Math.round(land.softness*.22));
   const buffer=document.createElement('canvas');buffer.width=w;buffer.height=h;
   const post=buffer.getContext('2d');
   post.filter='blur('+soft+'px)';post.drawImage(canvas,-soft,-soft,w+2*soft,h+2*soft);
   ctx.globalAlpha=1;
   ctx.drawImage(buffer,0,0);
   // Multi-scale organic foliage bokeh + natural photographic optical grain (prevents flat backdrop plateaus)
   for(let i=0;i<2200;i++){
     const x=rand()*w,y=rand()*h,r=1.2+rand()*5.8;
     ctx.globalAlpha=.06+rand()*.09;
     ctx.fillStyle=rand()<.5?p.shadow:(rand()<.5?p.light:p.shade);
     ctx.beginPath();ctx.arc(x,y,r,0,TAU);ctx.fill();
   }
   const img=ctx.getImageData(0,0,w,h),d=img.data;
   for(let i=0;i<d.length;i+=4){
     const gNoise=(rand()-.5)*11;
     d[i]=clamp(d[i]+gNoise,0,255);
     d[i+1]=clamp(d[i+1]+gNoise,0,255);
     d[i+2]=clamp(d[i+2]+gNoise,0,255);
   }
   ctx.putImageData(img,0,0);
 }
 glow(.27*w,.066*h,.39*w,.215,p.shadow);
 const texture=new T.CanvasTexture(canvas);
 texture.colorSpace=T.SRGBColorSpace;texture.wrapS=T.RepeatWrapping;
 return texture;
}

const groundVertex=`
varying vec3 pos;
void main(){
  vec4 p=modelMatrix*vec4(position,1.);
  pos=p.xyz;
  gl_Position=projectionMatrix*viewMatrix*p;
}`;
const groundFragment=`
uniform vec3 floorColor,rock,highlight,shade,farColor,keyDir,sunColor,skyColor;
uniform float offset,grade,natural,tilt,sketch,hasPbr;
uniform sampler2D groundDiff, groundNor, groundRough;
uniform vec4 pads[4];
uniform vec3 chest;
varying vec3 pos;
float hash(vec2 p){
  vec3 h=fract(vec3(p.xyx)*.1031);
  h+=dot(h,h.yzx+33.33);return fract((h.x+h.y)*h.z);
}
float field(vec2 p){
  vec2 i=floor(p),u=fract(p);
  u=u*u*(3.-2.*u);
  return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1)),u.x),u.y);
}
void main(){
  vec2 p=pos.xz-vec2(0,offset);
  vec2 facing=normalize(cameraPosition.xz+vec2(1.e-5));
  float behind=-dot(pos.xz,facing);
  float dist=max(0.,behind);
  float reach=max(0.,dist-1.65);
  float along=field(p*vec2(1.7,2.2)),brush=field(p*vec2(14.,19.));
  float closeup=field(p*vec2(65.,123.));
  float soil=smoothstep(.0,.97,along*.63+.32*brush+.24*closeup-.08);
  vec3 proc=mix(floorColor,mix(shade,highlight,soil),.79*natural);
  proc=mix(proc,rock,(1.-smoothstep(.053,.76,abs(pos.x+.227*(along-.46))))*.436*natural);
  // Blend real CC0 Poly Haven scanned forest floor PBR albedo + tangent-space normal + roughness
  vec2 uv1=p*.58;
  vec2 uv2=p*.21+vec2(.37,.61);
  vec3 texA=texture2D(groundDiff,uv1).rgb;
  vec3 texB=texture2D(groundDiff,uv2).rgb;
  vec3 scanned=mix(texA,texB,.34);
  vec3 nMap=texture2D(groundNor,uv1).xyz*2.-1.;
  vec3 N=normalize(vec3(nMap.x*.85,max(.35,nMap.z),nMap.y*.85));
  float rough=clamp(texture2D(groundRough,uv1).r,.35,.98);
  vec3 V=normalize(cameraPosition-pos);
  vec3 L=normalize(keyDir);
  vec3 H=normalize(L+V);
  float ndl=max(0.,dot(N,L));
  float spec=pow(max(0.,dot(N,H)),mix(36.,6.,rough))*(1.-rough)*.18;
  vec3 litScanned=scanned*(skyColor*.42+sunColor*(.22+.78*ndl))+sunColor*spec;
  // Tint softly toward the active stage preset so snow/sand/studio remain harmonious
  vec3 stageTint=mix(vec3(1.),(floorColor+highlight)*.82,.32);
  vec3 c=mix(proc,litScanned*stageTint,natural*hasPbr*.88);
  float screenNoise=hash(gl_FragCoord.xy);
  c*=.94+.12*field(p*.83)+natural*(.14*(closeup-.5)+.05*(screenNoise-.5));
  float occlusion=0.;
  for(int i=0;i<4;i++){
    vec4 foot=pads[i];
    vec2 sep=(pos.xz-foot.xy)/vec2(foot.z,foot.w);
    occlusion+=.74*exp(-1.56*dot(sep,sep));
  }
  vec2 center=(pos.xz-chest.xz)/vec2(.437,1.12);
  occlusion+=exp(-1.18*dot(center,center))*.60;
  vec2 tick=abs(fract(p*4.-.5)-.5)/max(vec2(.001),fwidth(p*4.));
  float line=min(tick.x,tick.y);
  c=mix(c,highlight,sketch*.285*(1.-min(line,1.))*exp(-.58*reach));
  c=mix(c,farColor,smoothstep(.35,5.0,reach)*.88);
  c*=1.-min(.885,occlusion);
  gl_FragColor=vec4(c,1.-smoothstep(.29+tilt*2.,3.2+tilt*3.,reach));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function smoothBoulderGeometry(seed){
 const geo=new T.IcosahedronGeometry(1,3);
 const pos=geo.attributes.position,rng=noise(seed+7919);
 const p=vec();
 for(let i=0;i<pos.count;i++){
   p.fromBufferAttribute(pos,i);
   const n=Math.sin(p.x*3.1+p.y*2.4)*Math.cos(p.z*2.9-p.x*1.7)*.14
     +Math.sin(p.y*6.2+p.z*5.4)*.055;
   p.multiplyScalar(1+n+(rng()-.5)*.012);
   pos.setXYZ(i,p.x,p.y,p.z);
 }
 geo.computeVertexNormals();
 return geo;
}

function floorScatter(land,style,rockMaps){
 const random=noise(land.seed),span=land.span,root=new T.Group(),pts=[],shade=[],normals=[];
 const blade=color(style.stem),brown=color(style.shade),sun=color(style.light);
 for(let j=0;j<land.stems;j++){
   const sign=random()<.5?1:-1,edge=Math.pow(random(),1.5);
   const x=sign*(land.path*.63+edge*2.78);
   const z=(random()-.5)*span;
   const h=(.014+random()*.092)*(.578+edge*.791);
   const y=-land.pad;
   const w=.0025+.006*random(),dx=(random()-.5)*h,dz=(random()-.5)*h;
   pts.push(x-w,y,z-w,x+w,y,z+w,x+dx,y+h,z+dz);
   const col=blade.clone().lerp(brown,.18+random()*.72);
   shade.push(...col.toArray(),...col.toArray(),...col.lerp(sun,random()*.85).toArray());
   normals.push(0,1,0,0,1,0,0,1,0);
 }
 const grass=finish(new T.Mesh(attributes(new T.BufferGeometry(),{position:Float32Array.from(pts),
     color:Float32Array.from(shade),normal:Float32Array.from(normals)}),
   new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide})),'Edge grass',root);
 // Smooth sculpted high-segment mossy stones textured with CC0 Poly Haven scanned PBR maps
 const stoneGeo=smoothBoulderGeometry(land.seed);
 const stoneMat=new T.MeshStandardMaterial({
   map:rockMaps.diff,normalMap:rockMaps.nor,normalScale:new T.Vector2(1.15,1.15),
   roughnessMap:rockMaps.rough,roughness:0.86,metalness:0.02
 });
 const pebbles=finish(new T.InstancedMesh(stoneGeo,stoneMat,land.stones),'Mossy river stones',root);
 pebbles.castShadow=true;pebbles.receiveShadow=true;
 const rotation=quat(),m=mat(),size=vec();
 for(let j=0;j<land.stones;j++){
   const x=(random()>.5?1:-1)*(.463+2.426*random()),z=span*(random()-.5);
   const r=.022+.148*random()**2;
   rotation.setFromAxisAngle(vec(0,1,0),TAU*random());
   m.compose(vec(x,-r*.09,z),rotation,size.set(r*(.85+.45*random()),r*(.32+.28*random()),r*(.7+.59*random())));
   pebbles.setMatrixAt(j,m);
   pebbles.setColorAt(j,color('#d6d4c8').lerp(color('#9aa684'),random()*.55));
 }
 for(const obj of [grass,pebbles]){
   obj.material.transparent=true;
   obj.material.onBeforeCompile=shader=>{
     shader.vertexShader='varying float scenicFade;\n'+shader.vertexShader.replace('#include <project_vertex>',`
       vec4 groundPoint=vec4(transformed,1.);
       #ifdef USE_INSTANCING
         groundPoint=instanceMatrix*groundPoint;
       #endif
       vec2 offset=(modelMatrix*groundPoint).xz;
       vec2 direction=normalize(cameraPosition.xz+vec2(1.e-5));
       float lane=dot(offset,direction);
       float away=smoothstep(-3.45,-1.34,lane);
       scenicFade=away*(1.-smoothstep(2.7,3.82,length(offset)));
       #include <project_vertex>`);
     shader.fragmentShader='varying float scenicFade;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
       diffuseColor.a*=scenicFade*.88;
       if(diffuseColor.a<=.025)discard;
       #include <opaque_fragment>`);
   };
 }
 return root;
}

export function habitat(scene,display,stage){
 const {land,presets}=stage,l=display.light,group=finish(new T.Group(),'Stage',scene);
 const groundGroup=finish(new T.Group(),'Horizon',group);
 const groundDiff=loadPbrTex('forest_ground_diff.jpg',true,1);
 const groundNor=loadPbrTex('forest_ground_nor.jpg',false,1);
 const groundRough=loadPbrTex('forest_ground_rough.jpg',false,1);
 const rockMaps={
   diff:loadPbrTex('mossy_rock_diff.jpg',true,2),
   nor:loadPbrTex('mossy_rock_nor.jpg',false,2),
   rough:loadPbrTex('mossy_rock_rough.jpg',false,2)
 };
 const hasPbr=typeof window!=='undefined'&&!window.fieldworkBundle?1:0;
 const uniforms={};
 for(const [key,val] of Object.entries({floorColor:color(0),rock:color(0),highlight:color(0),shade:color(0),
     farColor:color(0),keyDir:vec(...l.direction).normalize(),sunColor:color(l.sun),skyColor:color(l.sky),
     groundDiff,groundNor,groundRough,hasPbr,
     offset:0,tilt:0,grade:0,sketch:0,natural:1,chest:vec(),pads:Array.from({length:4},()=>new T.Vector4())}))uniforms[key]={value:val};
 const bed=new T.PlaneGeometry(land.range,land.range,1,1);
 bed.rotateX(-Math.PI/2);
 const ground=finish(new T.Mesh(bed,new T.ShaderMaterial({transparent:true,depthWrite:false,
   uniforms,vertexShader:groundVertex,fragmentShader:groundFragment})),'Ground',groundGroup);
 ground.renderOrder=-3;
 const shadow=finish(new T.Mesh(bed,new T.ShadowMaterial({opacity:land.shadowAlpha,depthWrite:false})),'Cast shadow',groundGroup);
 shadow.receiveShadow=true;shadow.renderOrder=-2;shadow.position.y=.0005;
 const env=finish(new T.HemisphereLight(l.sky,l.bounce,l.skyPower),'Open sky',group);
 const sun=finish(new T.DirectionalLight(l.sun,l.energy),'Sun',group);
 sun.position.copy(vec(...l.direction).normalize().multiplyScalar(land.patch));
 sun.castShadow=true;sun.shadow.mapSize.set(land.shadows,land.shadows);
 const size=land.patch*.457;
 Object.assign(sun.shadow.camera,{left:-size,right:size,top:size,bottom:-size,near:.05,far:land.range});
 sun.shadow.camera.updateProjectionMatrix();sun.shadow.normalBias=.012;sun.shadow.bias=-.00067;sun.shadow.radius=2;
 const edge=finish(new T.DirectionalLight(l.back,l.backPower),'Backlight',group);
 edge.position.copy(vec(...l.edge).normalize().multiplyScalar(land.patch));
 let clearing=[],active=null;
 function change(id){
   if(id===active)return;
   const p=presets[id];
   if(!p)throw Error('Unknown environment');
   active=id;
   scene.background?.dispose?.();
   scene.background=canopy(p,land);
   for(const [name,v] of Object.entries({floorColor:p.floor,rock:p.dirt,highlight:p.light,shade:p.shade,farColor:p.middle}))uniforms[name].value.set(v);
   uniforms.natural.value=p.trees?1:.113;
   for(const object of clearing)dispose(object);
   clearing=[];
   if(p.grass){
     const original=floorScatter(land,p,rockMaps);
     for(const obj of [original,original.clone()]){
       groundGroup.add(obj);clearing.push(obj);
     }
   }
 }
 function update(animal,camera,tilt){
   const p=animal.pose;
   const grade=p.state.slope,s=animal.s;
   groundGroup.rotation.x=grade;
   groundGroup.visible=tilt>=0;
   const distance=p.state.distance/Math.cos(grade);
   uniforms.offset.value=p.state.distance;
   uniforms.sketch.value=animal.layer==='fur'?0:1;
   uniforms.chest.value.copy(p.axis[Math.floor(p.axis.length/2)]);
   uniforms.tilt.value=Math.max(0,tilt);
   p.links.forEach(({foot,phase},i)=>{
     const factor=Math.max(.173,1-phase.raise*1.71);
     uniforms.pads.value[i].set(foot.x,foot.z-s.pads.length*.429,
       (s.pads.width*1.67+.034)*factor,(s.pads.length+.042)*factor);
   });
   for(const obj of clearing)obj.visible=camera.position.distanceTo(p.head)>land.continuity*land.patch&&animal.layer==='fur';
   if(clearing.length){
     const pos=fract(distance/land.span)*land.span;
     clearing[0].position.z=pos;clearing[1].position.z=pos-land.span;
   }
 }
 function destroy(){
   sun.shadow.dispose();scene.background?.dispose?.();scene.background=null;
   for(const tex of [groundDiff,groundNor,groundRough,rockMaps.diff,rockMaps.nor,rockMaps.rough])tex?.dispose?.();
   dispose(group);
 }
 return {change,update,destroy,group,get preset(){return active}};
}
