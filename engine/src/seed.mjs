import {T,vec,color,noise,finish,TAU} from './common.mjs';

import {noiseField} from './terrain.mjs';

function husk(d){
 const m=new T.MeshStandardMaterial({vertexColors:true,roughness:d.rough,side:T.DoubleSide});
 m.onBeforeCompile=s=>{
   s.uniforms.marks={value:vec(d.rib,d.pores,d.furrow)};
   s.vertexShader='varying vec3 shellAt;\n'+s.vertexShader.replace('#include <begin_vertex>',
     '#include <begin_vertex>\nshellAt=position;');
   s.fragmentShader='varying vec3 shellAt;uniform vec3 marks;\n'+noiseField+
    s.fragmentShader.replace('#include <color_fragment>',`
     #include <color_fragment>
     float theta=atan(shellAt.z,shellAt.x);
     float grain=patchValue((shellAt.xz+shellAt.y*.18)*marks.y);
     float channel=sin(theta*marks.x+sin(theta*7.+shellAt.y*1.69)*.54);
     float deposit=soilValue(shellAt.xy*vec2(marks.z,2.71)+shellAt.z);
     float tip=smoothstep(.87,1.17,-shellAt.y);
     float cup=smoothstep(.04,.47,shellAt.y);
     diffuseColor.rgb*=.57+.39*grain+.27*deposit+.051*channel-.31*cup;
     diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.35,.094,.029),tip*.74);
    `).replace('#include <normal_fragment_maps>',`
     #include <normal_fragment_maps>
     normal=normalize(normal+vec3(.016*channel,.067*(grain-.5),.038*(deposit-.5)));
    `);
 };
 return m;
}

// The same longitudinal sections determine mesh and rolling clearance.
// The golden skin has a low satin highlight. The cup is layered in scales.
function section(rows,c,material,parent,name,detail){
 const xyz=[],tints=[],faces=[],count=c.slices;
 for(const [i,[h,r]] of rows.entries()){
   for(let k=0;k<count;k++){
     const a=TAU*k/count;
     const grain=.5+.5*Math.sin(c.skinCount*a+.84*Math.cos(h*4)+.12*Math.sin(7*a));
     const radius=r*(1+.008*grain+.005*Math.sin(4*a+.9*h));
     xyz.push(radius*Math.cos(a),h,radius*Math.sin(a));
     const tint=detail?color(c.nut).lerp(color(c.tipColor),.28*Math.abs(h)+.095*grain):
       color(c.cap).lerp(color(c.tipColor),.14*(1-grain));
     tint.multiplyScalar(.84+.2*grain+.12*h).toArray(tints,tints.length);
     if(i===0)continue;
     const j=(i-1)*count+k,l=(i-1)*count+(k+1)%count;
     faces.push(j,j+count,l,l,j+count,l+count);
   }
 }
 const shape=new T.BufferGeometry();
 shape.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
 shape.setAttribute('color',new T.Float32BufferAttribute(tints,3));
 shape.setIndex(faces);shape.computeVertexNormals();
 const surface=finish(new T.Mesh(shape,material),name,parent);
 surface.castShadow=true;surface.receiveShadow=true;
}

export function acorn(record,settings){
 const c=settings.woods.seedBody,rng=noise(settings.woods.seed);
 const root=finish(new T.Group(),record.id);
 root.scale.setScalar(record.radius);
 const shell=husk(settings.woods.surface);
 const cup=new T.MeshStandardMaterial({vertexColors:true,roughness:.84,side:T.DoubleSide});
 section(c.shell,c,shell,root,'Shell',true);
 section(c.cup,c,cup,root,'Cup',false);
 const stalk=new T.CatmullRomCurve3(c.stalk.map(v=>vec(...v)));
 const stem=finish(new T.Mesh(new T.TubeGeometry(stalk,c.slices/2,c.contact.stem,c.breaks),
   new T.MeshStandardMaterial({color:c.stem,roughness:.96})),'Stem',root);
 stem.receiveShadow=stem.castShadow=true;
 const levels=c.cup.slice(1,1+c.capRows);
 const counts=levels.map(([,w])=>Math.max(4,Math.floor(c.slices*w*.69)));
 const skins=new T.InstancedMesh(new T.SphereGeometry(1,8,6),new T.MeshStandardMaterial({roughness:.81}),counts.reduce((a,b)=>a+b,0));
 const obj=new T.Object3D();
 let index=0;
 levels.forEach(([h,w],k)=>{
   const n=counts[k];
   for(let i=0;i<n;i++){
     const theta=TAU*(i+.5*(k%2))/n;
     obj.position.set(Math.sin(theta)*w,h,Math.cos(theta)*w);
     obj.rotation.set(-k*.22,theta,.21*(rng()-.5),'YXZ');
     obj.scale.set(.109,.105+.033*rng(),.033+.009*rng());
     obj.updateMatrix();
     skins.setMatrixAt(index,obj.matrix);
     skins.setColorAt(index++,color(c.scales[Math.floor(rng()*c.scales.length)]).multiplyScalar(.86+.21*rng()));
   }
 });
 skins.castShadow=true;skins.receiveShadow=true;
 finish(skins,'Cup scales',root);
 return root;
}
