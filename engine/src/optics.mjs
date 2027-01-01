import {blinkFor} from './attention.mjs';
import {T,vec,clamp,lerp,ramp,mix,eyeBasis,color,finish,SIDES,TAU} from './common.mjs';
import {margins,reflex} from './palpebral.mjs';
import {socket} from './socket.mjs';
import {chart,grid} from './surface.mjs';

const corneaVertex=`
uniform vec3 pole,axisU;
varying vec2 plane;
varying vec3 here, surf, outward,tangent,vertical;
void main(){
  outward=mat3(modelMatrix)*pole;
  tangent=normalize(mat3(modelMatrix)*axisU);
  vertical=normalize(modelMatrix[1].xyz);
  plane=uv;
  here=(modelMatrix*vec4(position,1.)).xyz;
  surf=mat3(modelMatrix)*normal;
  gl_Position=projectionMatrix*viewMatrix*vec4(here,1.);
}`;
// Corneal reflection, iris crypts, limbal ring and a separately moving pupil.
const corneaFragment=`
varying vec2 plane;
varying vec3 here, surf, outward,tangent,vertical;
uniform float radius, pupil, side, aspect, opening, dilation;
uniform vec3 irisColor, tapetumHue;
uniform float powerRatio,chamber,edgeDepth,linerShade,tilt,wrapLight,falloff,tapetumGain;
uniform samplerCube grove;
uniform float nictitating, glare, reflected,irisWidth,lux,glaze,shade,catchLight,reflectanceScale;
uniform vec3 keyRay;
uniform vec2 gaze;
float stripe(float theta,float rate) {
  return sin(theta*rate+sin(theta*13.)*1.87+cos(31.*theta)*.34);
}
void main(){
  vec3 V=normalize(cameraPosition-here), N=normalize(surf);
  if (dot(N,outward)<0.) N=-N;
  // Continue the camera ray through the corneal stroma (IOR = 1.376 -> eta = 0.7267).
  vec3 front=normalize(outward);
  vec3 transmitted=refract(-V,N,min(powerRatio,.7267));
  float dz=max(-dot(transmitted,front),.27);
  vec2 offset=vec2(dot(transmitted,tangent),dot(transmitted,vertical))/dz;
  vec2 xy=plane+vec2(0.,tilt*plane.x);
  float depth=chamber+edgeDepth*(1.-smoothstep(.0,1.,dot(xy,xy)));
  vec2 p=xy-gaze+offset*depth;
  p*=1.+.041*dot(p,p);
  p.x*=side;
  float r=length(p)/radius;
  float a=atan(p.y,p.x);
  float k=clamp(.55+.32*stripe(a,71.)+.22*stripe(a,38.)+.15*stripe(a+r*.021,123.),0.,1.);
  float w=clamp(.533-.398*p.y/aspect,.09,1.);
  float inner=1.-smoothstep(.0,.83,r);
  float mottling=.74+.48*k+.19*stripe(a-r*.06,16.)*inner;
  float incidence=dot(front,keyRay);
  float incident=mix(wrapLight,1.,smoothstep(-.44,.74,incidence));
  vec3 amber=irisColor*(.15+1.06*w)*mottling*incident;
  amber=mix(amber,amber*vec3(1.38,.92,.55),smoothstep(.21,.59,r)*.52);
  amber=mix(amber,vec3(.016,.009,.007),smoothstep(.74,.952,r));
  vec3 c=mix(amber,vec3(.044,.019,.013),smoothstep(.98,1.38,r));
  float limbus=smoothstep(.68,.99,r);
  c*=.74+.38*k-.22*limbus+.13*sin(89.*r+26.*k);
  float margin=1.-smoothstep(.32,1.,abs(plane.x));
  c*=mix(linerShade,1.,margin);
  vec2 t=p/vec2(pupil*dilation*irisWidth,.843*radius);
  float eye=length(t);
  float edge=clamp(.52*fwidth(eye),.032,.21);
  float pupilMask=1.-smoothstep(1.-edge,1.+edge,eye+.021*(k-.5));
  float twilight=1.-smoothstep(.25,.95,lux);
  float coaxial=pow(clamp(dot(V,keyRay)*.5+.5,0.,1.),3.2);
  vec3 pupilCore=vec3(.0014,.0010,.0012)+tapetumHue*tapetumGain*exp(-eye*eye*1.9)*(.12+.88*twilight)*(.3+.7*coaxial)*.38;
  c=mix(c,pupilCore,pupilMask);
  // Physical corneal dome Fresnel (IOR = 1.376, F0 = 0.0250)
  float f=1.-clamp(dot(N,V),0.,1.);
  float fres=.025+.975*f*f*f*f*f;
  vec3 R=reflect(-V,N);
  float sky=smoothstep(-.13,.88,R.y);
  float canopy=.69+.18*sin(37.*R.x+cos(21.*R.y))+.102*cos(63.*R.z+2.*sin(R.y*18.));
  c+=vec3(.085,.109,.135)*sky*canopy*(.29+.78*fres)*reflectanceScale;
  vec3 clearing=textureCube(grove,R).rgb;
  vec3 environment=vec3(.169,.193,.212)*sky*(.18+.74*canopy);
  vec3 reflectance=mix(environment,clearing,reflected*.78);
  float glint=.88*pow(max(0.,dot(R,keyRay)),427.);
  glint+=.28*pow(max(0.,dot(R,normalize(vec3(-.56,.56,-.654)))),596.);
  vec2 highlight=plane-vec2((.264+.044*R.x)*side,.462*aspect+.033*R.y);
  glint+=.20*exp(-dot(highlight,highlight)*312.);
  glint+=.76*exp(-dot(highlight,highlight)*1352.);
  float soft=exp(-dot(highlight,highlight)*21.);
  float curve=pow(max(0.,1.-plane.x*plane.x),.72);
  float lid=smoothstep(-.035,.28,opening*aspect*curve-plane.y);
  float arc=abs(plane.y+.84*opening*aspect*curve);
  float pool=exp(-arc*arc*1136.)*max(0.,1.-p.x*p.x);
  float wet=catchLight*1.55*pool*(.65+.35*sky);
  c*=mix(.57,1.,lux)*mix(1.-shade,1.,lid);
  c*=mix(1.-falloff,1.,smoothstep(.0,.872,dot(front,V)))*(.65+.35*opening);
  c+=((.033+.57*fres)*(.48+.52*sky)+.17*glaze)*reflectance*reflectanceScale*(.43+.57*lid);
  c+=vec3(.051,.084,.109)*soft*reflectanceScale+vec3(.68,.65,.58)*wet*opening;
  c+=vec3(1.,.997,.939)*glint*mix(.5,1.,lux)*lid*1.32;
  float skyBand=exp(-pow(abs((R.y-.21)*4.5),2.));
  c+=glare*skyBand*reflectanceScale*vec3(.129,.161,.179)*(.57+.25*canopy)*lid;
  float film=1.-smoothstep(-.955,-.899,plane.x-nictitating*(1.-opening)*.696-.17*plane.y);
  c=mix(c,vec3(.189,.083,.069)+.14*reflectance,film*.71);
  float lower=exp(-pow(abs((plane.y+.85*opening*aspect*curve)*58.),2.));
  c+=.24*glare*lower*vec3(.88,.93,.98)*smoothstep(.0,.47,curve);
  gl_FragColor=vec4(c,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function blinkAt(t,c){
 return reflex(t,'',{display:{detail:c}},{});
}

function eye(parent,s,asset,sign,d){
 const vfx=d.variants[asset.id],orbit=d.orbital;
 const e={...s.eyes,aspect:s.eyes.aspect*(vfx?.aperture??1)},w=s.eyes.width*(vfx?.aperture??1),basis=eyeBasis(s,sign);
 const liner=vfx?.lid??orbit.liner;
 const {center,n,u,v}=basis;
 const group=finish(new T.Group(),'Orbit '+sign,parent);
 const map=chart(asset,center,u,v,n,w*2.1);
 // Cache the chart, since animated margins revisit the same surface.
 const width=d.segments, rows=d.rows;
 const span=1+d.feather+d.ring;
 const samples=Array.from({length:width+1},(_,i)=>Array.from({length:rows*2+1},(_,j)=>{
   const x=(2*i/width-1)*span,y=(j/rows-1)*(e.aspect+d.feather+d.ring);
   return map(x*w,(y+x*e.tilt)*w,false);
 }));
 const middle=map(0,0);
 let missing=0;
 function depth(x,y){
   const a=clamp((x/span+1)*.5)*width,b=clamp((y/(e.aspect+d.feather+d.ring)+1)*.5)*2*rows;
   const lo=Math.floor(a),hi=Math.ceil(a),p=Math.floor(b),q=Math.ceil(b);
   const ia=samples[lo][p],ib=samples[lo][q],ic=samples[hi][p],id=samples[hi][q];
   if(!ia||!ib||!ic||!id){
     const direct=map(x*w,(y+x*e.tilt)*w,false);
     if(!direct)missing++;
     return direct?.depth??middle.depth;
   }
   return lerp(lerp(ia.depth,ib.depth,b-p),lerp(ic.depth,id.depth,b-p),a-lo);
 }
 const uniforms={},g=d.globe;
 const tapetumMap={fox:[0.92,0.78,0.24],dog:[0.58,0.86,0.42],cat:[0.76,0.96,0.34],bear:[0.64,0.78,0.28],otter:[0.62,0.84,0.40]};
 const tap=tapetumMap[asset.id];
 for(const [name,value] of Object.entries({radius:e.iris*(vfx?.iris??1),pupil:e.pupil*e.iris*.71*(vfx?.pupilScale??1),glare:orbit.glare,nictitating:orbit.eyeWet,side:sign,opening:1,
   axisU:u.clone(),tilt:e.tilt,powerRatio:g.refraction,edgeDepth:vfx?.cavity??g.limbDepth,
   linerShade:g.sclera,chamber:vfx?.parallax??g.parallax,wrapLight:g.lightWrap,falloff:g.falloff,
   irisColor:color(e.tint).multiplyScalar(vfx?.transmission??1),tapetumHue:vec(...(tap??[0,0,0])),tapetumGain:tap?0.36:0,
   grove:null,reflected:0,irisWidth:1,lux:1,glaze:g.reflection,
   reflectanceScale:lerp(1,g.ambient,ramp(g.cornea,g.darkPupil,e.pupil)),
   catchLight:g.caustic,keyRay:vec(...g.light).normalize(),shade:g.lidShade,pole:n.clone(),aspect:e.aspect,gaze:new T.Vector2(),dilation:1}))uniforms[name]={value};
 const globe=grid(group,'Corneal aperture '+sign,width,rows,
   new T.ShaderMaterial({vertexShader:corneaVertex,fragmentShader:corneaFragment,uniforms,side:T.DoubleSide}));
 const borders=SIDES.map(down=>grid(group,(down<0?'Lower':'Upper')+' eyelid '+sign,width,d.socketRows,
   new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.55})));
 const site=vec(),pigment=color(0),lash=color('#1a1213'),wet=color('#634335');
 let blink=-1,style,dirty=true,globeHeight=0;
 const {margin}=margins(s,d,asset.id);
 const vault=(x,y)=>Math.max(0,1-x*x-.93*y*y);
 function vertex(x,y,delta,buffer,index){
   site.copy(center).addScaledVector(u,w*x).addScaledVector(v,w*(y+e.tilt*x));
   site.addScaledVector(n,lerp(e.rise-.077*(x*x+y*y)*w,depth(x,y),ramp(.973,1.22,Math.hypot(x,y*1.69)))+delta);
   site.toArray(buffer,index*3);
 }
 function build(){
   missing=0;
   const dark=color(style.dark),shade=color(style.low).lerp(color(style.body),.36);
   globe.mutate((f,r,i)=>{
     const x=f*2-1, y=lerp(margin(x,-1,blink),margin(x,1,blink),r);
     vertex(x,y,w*d.mound*vault(x,y)+d.offset,globe.pos,i);
     globe.uv.set([x,y],i*2);
   });
   globeHeight=margin(0,1,blink)-margin(0,-1,blink);
   globe.mesh.visible=globeHeight>Number.EPSILON;
   borders.forEach((band,k)=>{
     const side=SIDES[k];
     band.mutate((f,r,i)=>{
       const a=f*2-1;
       const x=a*(1+(d.feather+d.ring)*r);
       const y0=margin(a,side,blink),open=margin(a,side,0);
       const y=lerp(y0,open+side*(d.feather+d.ring)*Math.sqrt(clamp(1-a*a)),r);
       const convex=w*d.mound*vault(x,y);
       const rim=liner*w*d.rim*Math.sin(Math.PI*clamp(r*1.927))*(.6+.4*side);
       vertex(x,y,lerp(convex+d.offset*1.18+rim,-d.offset,ramp(.283,1,r)),band.pos,i);
       const ink=liner*lerp(1,orbit.closed,blink);
       pigment.copy(lash).lerp(dark,ramp(0,ink*orbit.taper,r)).lerp(shade,ramp(ink*orbit.taper,orbit.span,r));
       const red=side<0?orbit.hue:orbit.hue*orbit.taper;
       pigment.lerp(wet,red*ramp(ink,0,r)*ramp(orbit.sharp,-1,x));
       if(side<0)pigment.lerp(wet,.47*ramp(.22,0,r));
       pigment.toArray(band.color,i*3);
     });
   });
   dirty=false;
 }
 function illuminate(direction,energy,texture=null){
   const power=clamp(energy,0,1);
   uniforms.irisWidth.value=lerp(g.maxDiameter,g.minDiameter,power**g.response);
   uniforms.lux.value=power;
   uniforms.grove.value=texture;
   uniforms.reflected.value=texture?1:0;
   uniforms.keyRay.value.copy(direction);
 }
 function update(state,rotation){
   uniforms.pole.value.copy(n);
   uniforms.gaze.value.set(clamp(sign*state.gazeX*d.lateral-(vfx?.shy??d.gazeDrift),-d.lateral,d.lateral),d.vertical*state.gazeY);
   uniforms.dilation.value=state.dilation;
   uniforms.opening.value=1-state.blink;
   if(dirty||blink!==state.blink){blink=state.blink;build()}
 }
 return {update,illuminate,paint(v){style=v;dirty=true},globe,borders,center:middle,group,sign,
   get missed(){return missing},get height(){return globeHeight*w}};
}
export function optics(parent,s,asset,d,measured=null){
 const eyes=SIDES.map(sign=>measured?socket(parent,s,asset,sign,d,measured):eye(parent,s,asset,sign,d));
 return {eyes,paint(style){eyes.forEach(o=>o.paint(style))},update(state,q,skin,inverse,coat){eyes.forEach(o=>o.update({...state,blink:blinkFor(state,o.sign)},q,skin,inverse,coat))}};
}
