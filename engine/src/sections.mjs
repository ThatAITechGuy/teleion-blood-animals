import {T,vec,color,eyeBasis} from './common.mjs';

// Use rest coordinates for the fine detail. Interpolating these coordinates
// across the mesh keeps the fascicles fixed to landmarks through a bend.
const fields=`
varying vec3 vTissue;
uniform float layerDetail;
uniform float reliefGain;
float hash3D(vec3 p) {
  p=fract(p*vec3(.1031,.11369,.13787));
  p+=dot(p,p.yxz+19.19);
  return fract((p.x+p.y)*p.z);
}
float variation3D(vec3 p){
  vec3 q=floor(p),r=fract(p);
  r=r*r*(3.-2.*r);
  vec3 c=vec3(1.,0.,0.);
  return mix(mix(mix(hash3D(q),hash3D(q+c),r.x),mix(hash3D(q+c.yxz),hash3D(q+c.xxy),r.x),r.y),
    mix(mix(hash3D(q+c.yzx),hash3D(q+c.xyx),r.x),mix(hash3D(q+c.yxx),hash3D(q+1.),r.x),r.y),r.z);
}
float thread(float x){
  float fall=1.-smoothstep(.42,3.,fwidth(x));
  return fall*(sin(x)+.42*sin(x*1.77)+.22*cos(x*2.41));
}
float edgeAt(float d,float span,float fade){return 1.-smoothstep(span-fade,span+fade,abs(d));}
`;
const normalEffect=`
#include <normal_fragment_maps>
{
  vec3 tx=dFdx(-vViewPosition),ty=dFdy(-vViewPosition);
  vec3 qx=cross(ty,normal),qy=cross(normal,tx);
  float size=dot(tx,qx);
  vec3 grad=sign(size)*(dFdx(surfaceHeight)*qx+dFdy(surfaceHeight)*qy);
  normal=normalize(max(abs(size),1e-12)*normal-faceDirection*grad*reliefGain*layerDetail);
}
`;

function patterned(mesh,geo,material,key,uniforms,declaration,evaluate,bump){
 geo.setAttribute('tissueSite',new T.BufferAttribute(mesh.positions,3));
 const detail=material.userData.pattern={value:1};
 const previous=material.onBeforeCompile;
 material.customProgramCacheKey=()=>key;
 material.onBeforeCompile=shader=>{
   previous(shader);
   Object.assign(shader.uniforms,uniforms,{layerDetail:detail,reliefGain:{value:bump}});
   shader.vertexShader='attribute vec3 tissueSite; varying vec3 vTissue;\n'+shader.vertexShader.replace(
     '#include <begin_vertex>','#include <begin_vertex>\n vTissue=tissueSite;');
   shader.fragmentShader=fields+declaration+shader.fragmentShader.replace(
     '#include <alphamap_fragment>',`#include <alphamap_fragment>
     float surfaceHeight=0.;
     {
       vec3 beforePattern=diffuseColor.rgb;
       ${evaluate}
       diffuseColor.rgb=mix(beforePattern,diffuseColor.rgb,layerDetail);
     }`).replace('#include <normal_fragment_maps>',normalEffect);
 };
}

export function soften(rgb,mesh,c){
 // Filter tones across triangles whose dominant driver changes. Retain
 // sharp structures in the continuous charts below.
 const {triangles:f,vertices:n}=mesh;
 const degree=new Uint16Array(n),work=new Float32Array(rgb.length);
 for(const i of f)degree[i]++;
 for(let pass=0;pass<c.smoothing;pass++){
   work.fill(0);
   for(let k=0;k<f.length;k+=3)for(let a=0;a<3;a++){
     const p=3*f[k+a],q=3*f[k+(a+1)%3];
     for(let j=0;j<3;j++)work[p+j]+=rgb[q+j];
   }
   for(let i=0;i<n;i++)for(let j=i*3;j<i*3+3;j++)rgb[j]+=(work[j]/degree[i]-rgb[j])*c.blend;
 }
}

const sheetsDecl=`
uniform vec4 waist;
uniform vec3 cranial,cranium,gaze,eyeRight;
uniform vec4 features;
uniform vec4 plates[RIBBONS];
uniform vec3 breadth[RIBBONS];
uniform vec4 originM[FASCICLES],endM[FASCICLES];
uniform vec3 tintM[FASCICLES];
uniform vec3 flesh,fascia,inside,litFiber;
uniform vec4 placement;
uniform vec3 striation;
uniform vec4 bands;
`;

const sheetsPaint=`
vec3 P=vec3(abs(vTissue.x),vTissue.yz);
float u=(P.z-waist.x)/waist.y;
float v=(P.y-waist.z)/waist.w;
float theta=atan(P.x+1e-7,waist.z-P.y);
float grain=variation3D(P*54.)-.5;
float worldArea=length(cross(dFdx(-vViewPosition),dFdy(-vViewPosition)));
float atRest=length(cross(dFdx(vTissue),dFdy(vTissue)));
float tension=clamp((worldArea/max(atRest,1e-12)-1.)*.65,-1.,1.);
float anatomyFrequency=striation.x*bands.w;
vec2 st=vec2(u,v*waist.w/waist.y);
float side=smoothstep(.04,.48,P.x/waist.w);
float trunk=smoothstep(-.25,.02,u)*(1.-smoothstep(.91,1.17,u))*smoothstep(-1.32,-.68,v);
float dist=theta+sin(6.*u)*.09;
float lower=trunk*(1.-smoothstep(.42,.95,dist));
float line=edgeAt(theta,.024,.018);
float band=abs(sin((u-.043*theta+.013*sin(11.*u))*bands.y*3.14159265));
float seam=edgeAt(band,.082,.068);
float fiber=thread((theta+.061*sin(4.*u))*61.+.31*sin(40.*u)+grain);
vec3 ventral=mix(flesh,litFiber,.23+.093*fiber);
ventral*=.71+.29*smoothstep(.15,.51,band);
ventral=mix(ventral,fascia,max(placement.w*line,.33*seam));
float oblique=(u+v*.23+.03*sin(3.7*v))*bands.x;
float slide=thread(oblique*19.+.84*sin(v*8.)+grain);
float ribs=abs(sin(oblique*3.14159265));
float slips=edgeAt(ribs,.104,.07)*smoothstep(.24,1.26,theta)*trunk;
vec3 flank=mix(diffuseColor.rgb,mix(inside,flesh,.69)+.029*slide,trunk*.26);
flank*=1.-slips*.29;
surfaceHeight+=trunk*(.14*slide-.43*slips+grain*.12);
for(int j=0;j<RIBBONS;j++){
  vec2 a=plates[j].xy,b=plates[j].zw,axis=b-a;
  float f=clamp(dot(st-a,axis)/dot(axis,axis),0.,1.);
  float h=breadth[j].x*(.15+.85*sin(3.14159265*pow(f,.83)));
  vec2 d=st-a-f*axis;
  float along=dot(d,vec2(axis.y,-axis.x))/length(axis);
  float r=length(d)/h+.081*grain+.046*sin(11.*f);
  float fill=edgeAt(r,.81,.302)*side*smoothstep(0.,.074,min(f,1.-f));
  float fringe=edgeAt(r-.794,.048,.072);
  float offAxis=along+.013*sin(f*3.14)+.007*sin(2.*v+22.*u);
  float stripe=thread(offAxis*anatomyFrequency+grain+float(j));
  stripe+=.79*thread((along/h)*18.+grain);
  float tendon=pow(abs(2.*f-1.),3.);
  float fall=sin(3.14159265*f)*(1.-min(1.,r*r));
  vec3 body=mix(inside,flesh,breadth[j].z*striation.z+.108*stripe+.046*grain);
  body=mix(body,litFiber,.064+.105*fall+.046*stripe);
  body=mix(body,fascia,min(.64,tendon*breadth[j].y+.12*fringe));
  body*=.82+.22*fall;
  flank=mix(flank,body,fill*.81);
  surfaceHeight+=fill*(fall*1.48+placement.z*stripe-.47*fringe);
}
diffuseColor.rgb=mix(flank,ventral,lower);
surfaceHeight+=lower*(.16*fiber-.62*seam-.38*line);
vec3 face=(P-cranial)/cranium;
float head=1.-smoothstep(.62,1.13,face.z);
float local=1.-smoothstep(.89,1.49,abs(face.y));
vec3 cephalic=diffuseColor.rgb;
for(int i=0;i<FASCICLES;i++){
  vec3 aim=endM[i].xyz-originM[i].xyz,point=face-originM[i].xyz;
  aim.x*=placement.x;point.x*=placement.x;
  float t=clamp(dot(point,aim)/max(dot(aim,aim),.00001),0.,1.);
  vec3 delta=point-t*aim;
  float width=mix(originM[i].w,endM[i].w,t);
  width*=.62+.57*sin(3.14159265*t);
  float f=length(delta)/width;
  float w=head*local*edgeAt(f,.94,.29)*smoothstep(.07,.39,face.x);
  float pin=pow(abs(2.*t-1.),3.);
  float tangent=dot(delta.yz,vec2(aim.z,-aim.y))/length(aim);
  float grainF=thread(tangent*144.+1.8*grain+2.42*sin(4.*t))+.8*thread(tangent*78.+grain);
  vec3 patchColor=mix(tintM[i],fascia,.037+placement.y*pin);
  cephalic=mix(cephalic,patchColor*(.82+.119*grainF+.141*cos(f*3.14)),w*.84);
  surfaceHeight+=w*(.71-.89*f+.071*grainF);
}
vec3 sEye=(P-gaze)/features.x;
float lon=dot(sEye,eyeRight);
float roundEye=length(vec3(lon,(sEye.y-features.y*lon)*1.39,dot(sEye,vec3(-eyeRight.z,0.,eyeRight.x))));
float lid=edgeAt(roundEye-1.16,.347,.171);
float lidFiber=thread(116.*roundEye+grain);
cephalic=mix(cephalic,mix(inside,flesh,.49+.18*lidFiber),lid);
float approach=clamp((P.z-cranial.z)/features.z,0.,1.);
float jawTop=cranial.y+features.w+sin(approach*3.14159)*bands.z;
float lip=edgeAt((P.y-jawTop)/cranium.y,.072,.04)*smoothstep(.39,.61,approach);
cephalic=mix(cephalic,inside,lip*.94);
surfaceHeight+=.7*lid+.036*lidFiber*lid-.83*lip;
diffuseColor.rgb=cephalic*(1.+.073*grain+striation.y*tension);
surfaceHeight*=1.-striation.y*tension;
`;

export function sheets(s,mesh,geo,material,settings){
 const {wall:c,surface:d,facial}=settings.structures;
 const a=d.attachments,b=facial.fibers;
 const height=s.torso.at(-3).radii[1],span=s.hind[0][2]-s.fore[0][2];
 const {center,u}=eyeBasis(s,1);
 const site=([x,y,z],r)=>new T.Vector4(x,y,z<0?z*(-s.nose.center[2])/(2*s.skull[2]):z,r);
 const entries={
   waist:new T.Vector4(s.fore[0][2],span,s.fore[0][1],height),
   cranial:vec(...s.neck.origin),cranium:vec(...s.skull),
   gaze:center,eyeRight:u,
   plates:a.map(([,x,y,z,w])=>new T.Vector4(x,y*height/span,z,w*height/span)),
   breadth:a.map(row=>vec(...row.slice(5))),
   originM:b.map(([,p,,r])=>site(p,r)),endM:b.map(([,,p,,r])=>site(p,r)),
   tintM:b.map(row=>color(facial[row[5]])),
   placement:new T.Vector4(d.spread,d.tendon,d.crown,d.belly),
   striation:vec(d.fibers,d.tension,d.lateral),
   features:new T.Vector4(s.eyes.width,s.eyes.tilt,s.nose.center[2],s.mouth.end[0]),
   bands:new T.Vector4(c.serrations,c.septa,s.mouth.curvature,d.detail),
   flesh:color(d.pigment),fascia:color(d.insertion),inside:color(d.seam),litFiber:color(d.highlight)
 };
 const uniforms=Object.fromEntries(Object.entries(entries).map(([k,value])=>[k,{value}]));
 patterned(mesh,geo,material,'continuous-muscle-'+a.length+'-'+b.length,uniforms,
   '#define RIBBONS '+a.length+'\n#define FASCICLES '+b.length+'\n'+sheetsDecl,sheetsPaint,d.relief);
}

const lipid=`
vec3 P=vTissue;
vec3 point=P*scales.x+scales.z*(variation3D(P*scales.y)-.5);
vec3 cell=floor(point);
float nearest=8.,second=8.;
for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++)for(int k=-1;k<=1;k++){
  vec3 loc=cell+vec3(float(i),float(j),float(k));
  vec3 delta=point-loc-mix(vec3(.19),vec3(.81),vec3(hash3D(loc),hash3D(loc+11.),hash3D(loc+47.)));
  float q=dot(delta,delta);
  second=min(second,max(nearest,q));
  nearest=min(nearest,q);
}
float edge=sqrt(second)-sqrt(nearest);
float lod=1.-smoothstep(.35,1.1,length(fwidth(point)));
float valley=edgeAt(edge,.042,.04)*lod;
float warm=variation3D(scales.y*P);
vec3 body=mix(tint1,tint2,.51*warm+.33*sqrt(nearest)*lod);
diffuseColor.rgb=mix(diffuseColor.rgb,body,scales.w);
diffuseColor.rgb=mix(diffuseColor.rgb,tint2,valley*.41);
surfaceHeight=warm*.31+lod*(.72-sqrt(nearest))-.19*valley;
`;
const dermis=`
vec3 P=vTissue;
float mottle=variation3D(P*scales.y);
float fleck=variation3D(P*scales.z);
vec3 q=P*scales.x+scales.w*fleck;
float level=1.-smoothstep(.32,1.18,length(fwidth(q)));
float pore=level*smoothstep(.66,.91,variation3D(q));
diffuseColor.rgb=mix(diffuseColor.rgb,mix(tint1,tint2,mottle),.18);
diffuseColor.rgb*=.88+.142*fleck-.38*pore+.085*mottle;
surfaceHeight=.37*mottle+.16*fleck-pore;
`;

export function membrane(mesh,part,settings,which){
 const c=settings.structures.surface[which],fat=which==='islands';
 const scales=fat?[c.cell,c.patch,c.scale,c.opacity]:[c.pore,c.mottle,c.freckle,c.jitter];
 const uniforms={tint1:{value:color(fat?c.brown:c.wash)},tint2:{value:color(fat?c.light:c.shade)},scales:{value:new T.Vector4(...scales)}};
 patterned(mesh,part.geometry,part.material,which,uniforms,
   'uniform vec4 scales; uniform vec3 tint1,tint2;\n',fat?lipid:dermis,c.bump);
}
