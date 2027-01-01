import {T,vec,lerp,TAU} from './common.mjs';
const {sin,cos,PI}=Math;
const half=PI/TAU;
const backdrop=`
uniform float clock,surface,grain;
float hash(vec2 p){ vec3 q=fract(p.xyx*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float noise(vec2 p){
 vec2 a=floor(p),b=fract(p);b=b*b*(3.-2.*b);
 return mix(mix(hash(a),hash(a+vec2(1,0)),b.x),mix(hash(a+vec2(0,1)),hash(a+1.),b.x),b.y);
}
float field(vec2 p){
 return .5*noise(p)+.25*noise(p*2.07)+.125*noise(p*4.05)+.0625*noise(p*8.01);
}
vec3 atmosphere(vec2 st){
 float t=clock*.17;
 float height=st.y-surface;
 float w=st.x+.29*st.y;
 float haze=field(vec2(w*17.-t,st.y*.9+t));
 float rays=pow(.26+field(vec2(w*21.+t,st.y*1.6)),3.);
 float fine=field(vec2(st.x*8.+t,st.y*63.-t));
 vec3 deep=vec3(.018,.14,.175);
 vec3 near=vec3(.10,.45,.49);
 vec3 c=mix(deep,near,smoothstep(-.86,.05,height));
 c+=vec3(.18,.35,.265)*pow(st.y,2.)*(.45+haze*.77);
 c+=vec3(.28,.43,.31)*rays*mix(.1,.69,st.y);
 c+=vec3(.38,.38,.26)*pow(max(0.,1.-length((st-vec2(.7,.95))*vec2(1.4,1.45))),3.);
 float bank=field(vec2(st.x*7.+clock*.064,5.))*0.17+surface;
 vec3 forest=mix(vec3(.035,.19,.205),vec3(.84,.88,.73),smoothstep(bank-.1,bank+.2,st.y));
 forest+=.29*field(vec2(st.x*22.+t,st.y*4.));
 float border=height+.018*(fine-.5);
 c=mix(c,forest,smoothstep(-.011,.012,border));
 c+=vec3(.9,1.,.77)*pow(fine+.16,4.)*exp(-abs(border)*15.);
 c*=1.-.27*pow(length((st-.5)*1.52),2.);
 c+=(hash(gl_FragCoord.xy)-.5)*grain;
 return c;
}`;
const vertex=`
varying vec3 vP;
uniform float clock;
void main(){
 vec3 p=position;
 p.z+=.012*sin(3.*p.x+2.4*p.y+clock*1.4)+.008*cos(4.*p.x-4.3*p.y-clock);
 vP=(modelMatrix*vec4(p,1.)).xyz;
 gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);
}`;
const fragment=`
varying vec3 vP;
uniform float clock;
uniform vec3 center;
void main(){
 vec2 p=vP.xz;
 float t=clock*.76,depth=distance(vP,cameraPosition);
 float rip=sin(9.*p.y+t+1.4*sin(4.*p.x+t))+sin(6.*p.x-2.2*p.y+1.6*t)+sin(12.*p.y+4.*p.x-t);
 float fleck=.5+.5*sin(21.*p.y+3.*rip-t);
 vec2 q=p-center.xz;
 float distanceToWake=abs(abs(q.x)-.24-.22*q.y);
 float wake=exp(-18.*distanceToWake-abs(q.y)*.9)*smoothstep(-.75,-.16,q.y)*smoothstep(-.02,.4,center.y);
 float streak=pow(.5+.5*sin(16.*rip+7.*p.y+t),5.)*fleck;
 float lamp=pow(max(0.,.5+rip*.16),3.);
 float glow=lamp*pow(fleck,4.)*.74+streak*.14;
 float k=.06+glow*.43+wake*.73;
 vec3 c=mix(vec3(.17,.57,.62),vec3(.92,1.,.92),glow+wake*.93);
 gl_FragColor=vec4(c,k*(1.-smoothstep(5.,19.,depth)));
}`;
export function river(scene,c,swim){
 const s=c.scene,d=c.drawing, level=swim.waterline;
 const rand=()=>T.MathUtils.seededRandom(),range=([a,b])=>lerp(a,b,rand()),choose=a=>a[Math.floor(rand()*a.length)];
 T.MathUtils.seededRandom(s.seed);
 const clock={value:0},surface={value:1},center={value:vec()};
 const sky=new T.Mesh(new T.PlaneGeometry(),new T.ShaderMaterial({
   uniforms:{clock,surface,grain:{value:s.grain}},depthWrite:false,depthTest:false,
   vertexShader:'varying vec2 uv0; void main(){uv0=uv; gl_Position=vec4(position.xy*2.,1.,1.);}',fragmentShader:backdrop+'varying vec2 uv0;void main(){gl_FragColor=vec4(atmosphere(uv0),1.);}'}));
 sky.frustumCulled=false;sky.renderOrder=-Infinity;scene.add(sky);
 const water=new T.Mesh(new T.PlaneGeometry(s.surfaceSize,s.surfaceSize,s.surfaceSteps,s.surfaceSteps),
    new T.ShaderMaterial({uniforms:{clock,center},vertexShader:vertex,fragmentShader:fragment,
       transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true}));
 water.rotation.x=-PI*half;water.position.y=level;scene.add(water);
 const light=c.lighting;
 const key=new T.DirectionalLight(light.sun,light.key),edge=new T.DirectionalLight(light.rim,light.edge);
 key.position.fromArray(light.origin);edge.position.fromArray(light.behind);
 scene.add(key,edge,new T.HemisphereLight(light.sky,light.floor,light.power));
 scene.fog=new T.Fog(s.fog,...s.mist);
 // Shade the same water column across the bed, the stones and the open water.
 // Work in screen space only for the distant scatter. Light follows the bed.
 const shade=mat=>{
   mat.onBeforeCompile=program=>{
    Object.assign(program.uniforms,{clock,surface,grain:{value:s.grain},bottom:{value:s.floor},attenuation:{value:new T.Vector2(...s.haze)},center});
    program.vertexShader='varying vec3 vBed;varying vec4 vClip;\n'+program.vertexShader.replace('#include <project_vertex>',`
     #include <project_vertex>
     vClip=gl_Position;
     vec4 bedVertex=vec4(transformed,1.);
     #ifdef USE_INSTANCING
       bedVertex=instanceMatrix*bedVertex;
     #endif
     vBed=(modelMatrix*bedVertex).xyz;`);
    program.fragmentShader=backdrop+`
      varying vec3 vBed;
      varying vec4 vClip;
      uniform vec3 center;
      uniform float bottom;
      uniform vec2 attenuation;
    `+program.fragmentShader.replace('#include <fog_fragment>',`
      vec2 p=vBed.xz;
      vec2 ink=vec2(field(p*1.3+clock*.15),field(p*1.1-clock*.21));
      float grit=field(p*43.);
      float sand=field(p*6.);
      float mottling=field(p*.81);
      float pool=field(p*3.+ink*7.);
      float flicker=pow(1.-abs(pool-.45),14.);
      vec2 fall=(p-center.xz)*vec2(2.1,1.03);
      float shadow=1.-.64*exp(-dot(fall,fall));
      float light=.21+.47*grit+.4*sand+.62*mottling+flicker*.43;
      gl_FragColor.rgb*=light*shadow*mix(.68,1.25,smoothstep(bottom,bottom+.21,vBed.y));
      gl_FragColor.rgb+=vec3(.02,.06,.055)*flicker;
      float fog=smoothstep(attenuation.x,attenuation.y,distance(vBed,cameraPosition));
      vec2 screenUv=vClip.xy/vClip.w*.5+.5;
      gl_FragColor.rgb=mix(gl_FragColor.rgb,atmosphere(screenUv),fog);
    `);
   };
   return mat;
 };
 const basin=new T.Mesh(new T.PlaneGeometry(...s.bed),shade(new T.MeshLambertMaterial({color:s.bedColor})));
 basin.rotation.x=-PI*half;basin.position.set(0,s.floor,-c.duration*c.motion.speed*half);
 scene.add(basin);
 const obj=new T.Object3D(),rocks=new T.InstancedMesh(new T.DodecahedronGeometry(1,d.stoneDetail),shade(new T.MeshStandardMaterial({roughness:1})),s.boulders);
 for(let i=0;i<s.boulders;i++){
   const r=range(d.radius),x=(rand()-half)*s.bed[0];
   obj.position.set(x,s.floor,basin.position.z+s.bed[1]*(rand()-half));
   obj.rotation.set(rand()*d.turn,rand()*TAU,rand()*d.turn);
   obj.scale.set(r*(1+rand()),r*(half+rand()*Math.min(1,Math.abs(x)/s.bedReach)),r*(1+rand()));
   obj.updateMatrix();rocks.setMatrixAt(i,obj.matrix);rocks.setColorAt(i,new T.Color(choose(s.stones)));
 }
 scene.add(rocks);
 const vertices=[],shades=[],indices=[], green=new T.Color();
 for(let i=0;i<s.reeds;i++){
   const x=range(d.bank)*(rand()<half?-1:1),z=basin.position.z+(rand()-half)*s.bed[1],h=range(d.rise)*(x<0?d.nearHeight:1);
   for(let j=0;j<d.tufts;j++){
     const phi=rand()*TAU,tip=h*(half+half*rand()),b=rand()*d.bend;
     const tint=new T.Color(choose(s.plant));
     for(let k=0;k<=d.segments;k++){
       const q=k/d.segments,width=d.rib*(1-q),row=vertices.length/3;
       for(const sign of [-1,1]){
         vertices.push(x+sin(phi)*q*b+cos(phi)*sign*width,s.floor+tip*q,z+q*q*b+cos(phi)*q*b-sin(phi)*sign*width);
         shades.push(...green.copy(tint).multiplyScalar(half+q));
       }
       if(k)indices.push(row-2,row-1,row,row,row-1,row+1);
     }
   }
 }
 const reeds=new T.BufferGeometry();reeds.setAttribute('position',new T.Float32BufferAttribute(vertices,3));reeds.setAttribute('color',new T.Float32BufferAttribute(shades,3));reeds.setIndex(indices);
 const weed=shade(new T.MeshBasicMaterial({side:T.DoubleSide,vertexColors:true}));
 const shadeBlades=weed.onBeforeCompile;
 weed.onBeforeCompile=program=>{shadeBlades(program);program.uniforms.riverClock=clock;
   program.vertexShader='uniform float riverClock;\n'+program.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n transformed.z+=.105*sin(riverClock*1.4+position.z*3.+position.y)*pow(max(0.,position.y+'+(-s.floor).toFixed(3)+'),2.);');
 };
 scene.add(new T.Mesh(reeds,weed));
 const mote=new T.BufferGeometry(),points=[];
 for(let i=0;i<s.grit;i++)points.push(range(s.range.slice(0,2)),range(s.range.slice(2,4)),range(s.range.slice(4)));
 mote.setAttribute('position',new T.Float32BufferAttribute(points,3));
 const dust=new T.Points(mote,new T.ShaderMaterial({uniforms:{clock},transparent:true,depthWrite:false,blending:T.AdditiveBlending,
 vertexShader:`uniform float clock;varying float fade;
 void main(){vec3 p=position;p.x+=.15*sin(p.z+clock*.54);p.y+=.09*cos(p.x*2.+clock*.63);vec4 view=modelViewMatrix*vec4(p,1.);
 gl_Position=projectionMatrix*view;gl_PointSize=clamp(8./-view.z,1.,9.);
 fade=(1.-smoothstep(3.,8.,-view.z))*.37;}`,
 fragmentShader:`varying float fade;void main(){gl_FragColor=vec4(.72,1.,.88,fade*(1.-smoothstep(.05,.49,length(gl_PointCoord-.5))));}`}));
 scene.add(dust);
 const bubbles=new T.InstancedMesh(new T.SphereGeometry(1,...d.bubbleParts),
 new T.ShaderMaterial({transparent:true,depthWrite:false,
 vertexShader:`varying vec3 dir;varying vec3 N;void main(){vec4 p=modelViewMatrix*instanceMatrix*vec4(position,1.);dir=normalize(-p.xyz);N=normalMatrix*normal;gl_Position=projectionMatrix*p;}`,
 fragmentShader:`varying vec3 dir;varying vec3 N;void main(){float k=pow(1.-max(dot(normalize(N),dir),0.),1.7);
 gl_FragColor=vec4(.67,1.,.98,k*.71+smoothstep(.85,.99,dot(N,normalize(vec3(-.5,.56,.64))))*.88);}`}),s.bubbleCount);
 bubbles.frustumCulled=false;scene.add(bubbles);
 const seeds=Array.from({length:s.bubbleCount},()=>[rand(),rand()-half,rand(),rand()]);
 return (time,camera,pivot)=>{
   clock.value=time;center.value.copy(pivot);
   const point=vec(0,level,pivot.z).project(camera);surface.value=half+point.y*half;
   for(let i=0;i<seeds.length;i++){
     const [phase,jitter,size,arc]=seeds[i],age=(phase+time/s.bubblePeriod)%1;
     const y=pivot.y+age*s.trail[1]-s.wakeWidth*size;
     obj.position.set(jitter*s.wakeWidth*(1+age)+s.wakeWidth*sin(time+arc*TAU),y,pivot.z+s.trail[0]+s.trail[2]*age);
     obj.scale.setScalar(y<level?s.bubbleSize*size*size*sin(PI*age):0);
     obj.updateMatrix();bubbles.setMatrixAt(i,obj.matrix);
   }
   bubbles.instanceMatrix.needsUpdate=true;
 };
}
