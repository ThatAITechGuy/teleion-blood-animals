import {T,vec,color,noise,TAU,clamp,finish,lerp} from './common.mjs';

import {leavesInWind} from './filter-light.mjs';

function scannedPbr(file,srgb=false){
 if(typeof window==='undefined'||window.fieldworkBundle)return null;
 try{
   const url=new URL('../assets/pbr/'+file,import.meta.url).href;
   const tex=new T.TextureLoader().load(url,t=>{
     t.wrapS=t.wrapT=T.RepeatWrapping;
     t.anisotropy=8;
     t.colorSpace=srgb?T.SRGBColorSpace:T.NoColorSpace;
     t.needsUpdate=true;
   },undefined,()=>{});
   tex.wrapS=tex.wrapT=T.RepeatWrapping;
   tex.colorSpace=srgb?T.SRGBColorSpace:T.NoColorSpace;
   return tex;
 }catch{
   return null;
 }
}

// Small shapes sharing a finish use one indexed geometry. Normals are
// continuous along each blade and branch but separate at material seams.
export function batch(){
 const xyz=[],rgb=[],faces=[];
 function vertex(point,tone){
   xyz.push(point.x,point.y,point.z);
   rgb.push(tone.r,tone.g,tone.b);
   return (xyz.length/3)-1;
 }
 function face(a,b,c){faces.push(a,b,c)}
 function quad(a,b,c,d){faces.push(a,b,c,c,d,a)}
 function build(parent,name,mat,shadow=false){
   const geo=new T.BufferGeometry();
   geo.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
   geo.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
   geo.setIndex(faces);geo.computeVertexNormals();
   const obj=finish(new T.Mesh(geo,mat),name,parent);
   obj.receiveShadow=true;obj.castShadow=shadow;obj.frustumCulled=true;
   return obj;
 }
 return {vertex,face,quad,build};
}

export const noiseField=`
float randomMark(vec2 p){
 vec3 q=fract(p.xyx*vec3(.113,.227,.137));
 q+=dot(q,q.yzx+31.46);return fract((q.x+q.y)*q.z);
}
float patchValue(vec2 v){
 vec2 u=fract(v),p=floor(v);u=u*u*(3.-2.*u);
 return mix(mix(randomMark(p),randomMark(p+vec2(1.,0.)),u.x),
   mix(randomMark(p+vec2(0.,1.)),randomMark(p+1.),u.x),u.y);
}
float soilValue(vec2 p){
 float a=patchValue(p*.97);
 float b=patchValue(p*3.21+a-.41);
 float c=patchValue(p*9.12+b*.523);
 return a*.47+b*.319+c*.211;
}
`;

export function weathered(material,kind,params){
 material.customProgramCacheKey=()=>kind+'-pbr';
 const pbrDiff=scannedPbr(kind==='bark'?'bark_willow_diff.jpg':'forest_ground_diff.jpg',true);
 const pbrNor=scannedPbr(kind==='bark'?'bark_willow_nor.jpg':'forest_ground_nor.jpg',false);
 material.onBeforeCompile=shader=>{
   shader.vertexShader='varying vec3 surfacePoint;\n'+shader.vertexShader.replace('#include <begin_vertex>',
    '#include <begin_vertex>\n surfacePoint=(modelMatrix*vec4(transformed,1.)).xyz;');
   shader.uniforms.pbrDiff={value:pbrDiff};
   shader.uniforms.pbrNor={value:pbrNor};
   shader.uniforms.usePbr={value:pbrDiff?1:0};
   let paint;
   if(kind==='bark'){
     paint=`
       vec2 grid=vec2(surfacePoint.x+surfacePoint.z*.453,surfacePoint.y);
       float broad=patchValue(grid*vec2(2.1,1.1));
       float cracks=patchValue(grid*vec2(86.,9.)+broad*3.);
       float vein=patchValue(grid*vec2(33.,4.1)+broad*.93);
       float chips=patchValue((surfacePoint.xz+surfacePoint.y*.127)*196.);
       float moss=smoothstep(.32,.87,broad+vein*.23-surfacePoint.y*.19+chips*.16);
       vec3 procBark=mix(diffuseColor.rgb,vec3(.089,.123,.029),moss*.79)*(.51+.43*cracks+.38*vein+.147*chips);
       if(usePbr>.5){
         vec2 buv=vec2((surfacePoint.x+surfacePoint.z)*.65,surfacePoint.y*.42);
         vec3 scanBark=texture2D(pbrDiff,buv).rgb;
         diffuseColor.rgb=mix(procBark,mix(scanBark*.92,vec3(.07,.11,.025),moss*.52),.72);
       }else{
         diffuseColor.rgb=procBark;
       }
     `;
   }else{
     for(const key of ['trail','moss','soil','dust','wet'])shader.uniforms[key]={value:color(params[key])};
     shader.uniforms.pathRadius={value:params.pathRadius};
     paint=`
       vec2 p=surfacePoint.xz;
       float broad=soilValue(p);
       float patches=soilValue(p*4.71+broad*.96);
       float stones=patchValue(p*vec2(46.,70.)+broad*1.6);
       float speck=patchValue(p*vec2(147.,268.));
       float grain=patchValue(p*681.);
       float across=abs(p.y+.117*sin(p.x*1.73)+.048*cos(p.x*5.23));
       float path=1.-smoothstep(pathRadius*.36,pathRadius*1.43,across+patches*.49+broad*.39-.48);
       float damp=smoothstep(.15,.81,patches*.73+.39*stones);
       float pebbles=smoothstep(.62,.97,stones*.89+speck*.255);
       vec3 bank=mix(soil,moss,smoothstep(.24,.7,.13+patches*.59+.38*broad));
       vec3 earth=mix(soil,trail,damp*.42+.46*broad);
       vec3 base=mix(bank,earth,path);
       float shade=soilValue((p+.83)*.78);
       float shadow=smoothstep(.18,.618,.79*shade+patches*.13+stones*.118);
       vec3 coat=mix(base,dust,pebbles*.18+smoothstep(.47,.67,broad)*path*.24);
       coat=mix(coat,wet,.32*(1.-damp));
       vec3 procSoil=coat*(.33+.89*shadow)*(.59+.33*stones+.26*speck+.21*grain);
       if(usePbr>.5){
         vec3 scanSoil=mix(texture2D(pbrDiff,p*.55).rgb,texture2D(pbrDiff,p*.18+vec2(.3,.7)).rgb,.35);
         diffuseColor.rgb=mix(procSoil,scanSoil*(.52+.68*shadow)*mix(vec3(.86,.92,.76),vec3(1.06,.95,.84),path),.68);
       }else{
         diffuseColor.rgb=procSoil;
       }
     `;
   }
   shader.fragmentShader='varying vec3 surfacePoint;uniform sampler2D pbrDiff,pbrNor;uniform float usePbr;\n'+noiseField+
     (kind==='bark'?'':'uniform vec3 trail,moss,soil,dust,wet;uniform float pathRadius;\n')+
     shader.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\n'+paint)
       .replace('#include <normal_fragment_maps>',`
         #include <normal_fragment_maps>
         if(usePbr>.5){
           vec2 nuv=`+(kind==='bark'?'vec2((surfacePoint.x+surfacePoint.z)*.65,surfacePoint.y*.42)':'surfacePoint.xz*.55')+`;
           vec3 tn=texture2D(pbrNor,nuv).xyz*2.-1.;
           normal=normalize(normal+vec3(tn.x,tn.y,0.)*.32);
         }
       `);
 };
 return material;
}

function stone(d){
 const rockDiff=scannedPbr('mossy_rock_diff.jpg',true);
 const rockNor=scannedPbr('mossy_rock_nor.jpg',false);
 const rockRough=scannedPbr('mossy_rock_rough.jpg',false);
 const material=new T.MeshStandardMaterial({
   map:rockDiff,normalMap:rockNor,normalScale:new T.Vector2(1.1,1.1),
   roughnessMap:rockRough,roughness:.88
 });
 material.onBeforeCompile=s=>{
   Object.assign(s.uniforms,{textureScale:{value:vec(d.stone,d.lichen,d.sand)}});
   s.vertexShader='varying vec3 stoneSurface;\n'+s.vertexShader.replace('#include <begin_vertex>',
    '#include <begin_vertex>\nstoneSurface=(instanceMatrix*vec4(transformed,1.)).xyz;');
   s.fragmentShader='varying vec3 stoneSurface;uniform vec3 textureScale;\n'+noiseField+
    s.fragmentShader.replace('#include <color_fragment>',`
     #include <color_fragment>
     vec2 uvStone=stoneSurface.xz+stoneSurface.y*vec2(.54,.81);
     float ridge=soilValue(uvStone*textureScale.x);
     float vein=patchValue(uvStone*textureScale.y+ridge*.28);
     float lichen=smoothstep(.39,.66,ridge+.24*vein-.055);
     float sand=patchValue(uvStone*textureScale.z);
     float fleck=smoothstep(.58,.81,sand+ridge*.09)*lichen;
     vec3 land=mix(vec3(.026,.035,.009),vec3(.184,.208,.091),.74*vein+.31*ridge);
     diffuseColor.rgb=mix(diffuseColor.rgb*(.64+.58*sand+.22*vein),land,.44*lichen);
     diffuseColor.rgb+=vec3(.046,.06,.031)*fleck;
    `).replace('#include <normal_fragment_maps>',`
     #include <normal_fragment_maps>
     normal=normalize(normal+vec3(.14*(sand-.5),.18*(vein-.5),.10*(ridge-.5)));
    `);
 };
 return material;
}
export function topography(parent,c,rng,d){
 const floor=finish(new T.Mesh(new T.PlaneGeometry(c.size,c.size),
   weathered(new T.MeshStandardMaterial({roughness:.96}),'loam',c)),'Woodland path',parent);
 floor.rotation.x=-TAU*.25;floor.receiveShadow=true;
 const rocks=new T.InstancedMesh(new T.IcosahedronGeometry(1,3),stone(d),c.rockCount);
 const item=new T.Object3D();
 for(let j=0;j<c.rockCount;j++){
   const x=(rng()-.5)*c.scatter*1.88,edge=j<c.rockCount*.37;
   const z=edge?(rng()-.5)*c.pathWidth:(rng()<.72?-1:1)*(.47+Math.pow(rng(),2)*4.18);
   const r=edge?.004+rng()*.015:(.031+Math.pow(rng(),2)*.327)*(z>0?.165:1);
   const dz=edge?z:Math.sign(z)*(Math.abs(z)+r);
   item.position.set(x,-r*.17,dz);
   item.scale.set(r*(1+rng()),r*(.39+.45*rng()),r);
   item.rotation.set(.27*(rng()-.5),rng()*TAU,.3*(rng()-.5));item.updateMatrix();
   rocks.setMatrixAt(j,item.matrix);
   rocks.setColorAt(j,color(edge?c.sand:c.rock).lerp(color(edge?c.trail:c.lichen),rng()*.79).multiplyScalar(.65+.57*rng()));
 }
 rocks.castShadow=true;rocks.receiveShadow=true;finish(rocks,'Pebbles and mossy stones',parent);
}

export function plant(group,rng,c,field){
 const grass=batch();
 const choose=palette=>color(palette[Math.floor(rng()*palette.length)]);
 function blade(origin,yaw,h,r,w,shade){
   const lateral=vec(-Math.sin(yaw)*w,0,Math.cos(yaw)*w);
   const drift=vec(Math.cos(yaw)*r,0,Math.sin(yaw)*r);
   const root=shade.clone().multiplyScalar(.37),tip=shade.clone().multiplyScalar(1.83);
   const a=grass.vertex(origin.clone().sub(lateral),root),b=grass.vertex(origin.clone().add(lateral),root);
   const mid=origin.clone().addScaledVector(drift,.32);mid.y+=h*.623;
   const l=grass.vertex(mid.clone().addScaledVector(lateral,.66),shade),m=grass.vertex(mid.clone().addScaledVector(lateral,-.66),shade);
   const head=origin.clone().add(drift);head.y+=h;
   const t=grass.vertex(head,tip);grass.quad(a,b,l,m);grass.face(l,t,m);
 }
 for(let i=0;i<c.turf;i++){
   const edge=Math.pow(rng(),1.797),z=(rng()<.61?-1:1)*(.443+edge*4.43);
   const x=(rng()-.5)*24;
   const shade=choose(c.grass);
   const h=(.04+.22*rng())*(z>0?.175:1)*clamp((Math.abs(z)-.4)*1.72,.23,1);
   const n=3+Math.floor(rng()*6);
   for(let j=0;j<n;j++)blade(vec(x+.06*rng(),-.003,z+.059*rng()),rng()*TAU,
     h*(.46+.87*rng()),h*(.16+.7*rng()),.0031+.0089*rng(),shade);
 }
 // Pairs of lanceolate leaflets around arched rachises.
 for(let i=0;i<c.fern;i++){
   const x=(rng()-.5)*22,z=(rng()<.78?-1:1)*(.83+rng()*3.62);
   const h=(z>0?.069:1)*(.21+rng()*.52);
   const shade=choose(c.moss).multiplyScalar(.82);
   for(let j=0;j<c.runners;j++){
     const yaw=j*TAU/c.runners+.43*rng(),v=vec(Math.cos(yaw),0,Math.sin(yaw)),b=vec(-v.z,0,v.x);
     const length=h*(.47+.64*rng()),lift=h*(.22+.64*rng());
     let previous=null;
     for(let n=0;n<=13;n++){
       const u=n/13;
       const node=vec(x,lift*(1.97*u-1.331*u*u),z).addScaledVector(v,u*length);
       const l=grass.vertex(node.clone().addScaledVector(b,-.004*(1-u)),shade);
       const r=grass.vertex(node.clone().addScaledVector(b,.004*(1-u)),shade);
       if(previous)grass.quad(previous[0],previous[1],r,l);
       previous=[l,r];
       if(n<2)continue;
       const width=(1-u)*.177*h+.004;
       for(const side of [-1,1]){
         const p=node.clone().addScaledVector(b,width*side);
         p.y+=.028*side*Math.cos(yaw)+.02*(1-u);
         p.addScaledVector(v,.079*h);
         const tone=shade.clone().multiplyScalar(.73+.681*u+.28*rng());
         const k=grass.vertex(node.clone().addScaledVector(v,length*.049),tone);
         const m=grass.vertex(p.clone().addScaledVector(v,length*.026),tone.clone().multiplyScalar(1.23));
         const f=grass.vertex(p.addScaledVector(v,-length*.022),tone);
         grass.quad(l,k,m,f);
       }
     }
   }
 }
 const mat=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide});
 leavesInWind(mat,field,true);
 plantBloom(group,rng,c,grass,field);
 grass.build(group,'Sedges and fern fronds',mat);
}

function plantBloom(group,rng,c,grass,field){
 const flowers=batch();
 for(let j=0;j<c.petals;j++){
   const x=(rng()-.5)*20,z=(rng()<.75?-1:1)*(.713+rng()*3);
   const center=vec(x,(z>0?.13:1)*(.073+.159*rng()),z),r=(z>0?.29:1)*(.009+.017*rng());
   const tone=color(rng()<.7?'#f3c868':'#ffebcb');
   const a=grass.vertex(vec(x-.003,0,z),color('#6a7028')),b=grass.vertex(vec(x+.003,0,z),color('#6a7028'));
   grass.face(a,b,grass.vertex(center,color('#bd9935')));
   for(let i=0;i<6;i++){
     const v=i*TAU/6;
     const d=vec(Math.cos(v),.26,Math.sin(v)),n=vec(-d.z,0,d.x);
     const tip=center.clone().addScaledVector(d,r);
     const p=flowers.vertex(center,tone),q=flowers.vertex(tip.clone().addScaledVector(n,r*.4),tone);
     const u=flowers.vertex(tip.clone().addScaledVector(d,r*.23),tone);
     const h=flowers.vertex(tip.clone().addScaledVector(n,-r*.4),tone);
     flowers.quad(p,q,u,h);
   }
 }
 flowers.build(group,'Late flowers',leavesInWind(new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide,emissive:'#2c1806'}),field,true));
}
