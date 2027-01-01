// Refractions are evaluated in the local corneal frame (IOR = 1.376, F0 = 0.0250).
// The ocular highlight follows the direction of the light and the camera, even
// when the animal looks away. Includes radial iris collagen stroma relief,
// wet lower-eyelid tear-film meniscus specular line, and twilight Tapetum lucidum.
import {T,vec,color,clamp,lerp} from './common.mjs';

const vertex=`
 attribute vec2 edges;
 varying vec2 plane,margin;
 varying vec3 here,front,axis,up,normalOut;
 uniform vec3 pole,across;
 void main(){
   mat3 basis=mat3(modelMatrix);
   vec4 world=modelMatrix*vec4(position,1.);
   front=normalize(basis*pole);
   axis=normalize(basis*across);
   up=normalize(basis[1]);
   normalOut=basis*normal;
   here=world.xyz;
   plane=uv;
   margin=edges;
   gl_Position=projectionMatrix*viewMatrix*world;
 }`;

const fragment=`
 varying vec2 plane,margin;
 varying vec3 here,front,axis,up,normalOut;
 uniform vec2 gaze;
 uniform vec3 keyRay,tint,tapetumHue;
 uniform vec4 shape,coat,iris,wet,stroma;
 uniform vec2 ruff;
 uniform float dilation,irisWidth,lux,opening,reflected,fillLight,tapetumGain,meniscusGain;
 uniform samplerCube grove;
 float hash(vec2 p){
   vec3 a=fract(p.xyx*vec3(.1031,.11369,.13787));
   a+=dot(a,a.yzx+19.19);
   return fract((a.x+a.y)*a.z);
 }
 float field(vec2 q){
   vec2 i=floor(q),u=fract(q);
   u=u*u*(3.-2.*u);
   return mix(mix(hash(i),hash(i+vec2(1.,0.)),u.x),
     mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.)),u.x),u.y);
 }
 float band(float x){
   return exp(-x*x);
 }
 void main(){
   vec3 V=normalize(cameraPosition-here),N=normalize(normalOut);
   if(dot(N,front)<0.)N=-N;
   // Corneal stroma refraction: n_air / n_cornea = 1.0 / 1.376 = 0.7267
   float etaCornea=min(shape.x,.7267);
   vec3 T=refract(-V,N,etaCornea);
   vec2 shift=vec2(dot(T,axis),dot(T,up))/max(.27,-dot(T,front));
   vec2 p=plane+shift*(shape.y+shape.z*clamp(1.-dot(plane,plane),0.,1.))-gaze;
   float line=clamp(.82*length(fwidth(p)),.002,.19);

   float r=length(p)/iris.x;
   float key=clamp(.52+.5*dot(keyRay,front),.12,1.);
   // Closed circular coordinates avoid any seam across the visible iris.
   vec2 radial=p/max(length(p),.001);
   float haze=field(p*6.8);
   vec2 warp=vec2(.056*haze+.029*sin(r*16.),-.031*haze+.017*cos(r*11.));
   float crypt=field(15.*(radial+warp)+r*3.);
   float fine=field(72.*(radial+.23*warp)+r*4.7);
   float microCollagen=field(148.*(radial+.14*warp)+r*7.2);
   float resolvable=1.-smoothstep(.009,.058,line);
   float granules=field(p*91.);
   float filament=mix(1.,.64+.46*fine+.24*microCollagen+.14*granules,resolvable);
   float fibers=(.64+.56*crypt+.26*haze)*filament;
   float w=clamp(.63-.41*p.y,.17,1.);
   vec3 amber=tint*(.36+.94*w)*fibers;
   amber*=mix(vec3(1.24,.88,.54),vec3(.88,1.02,1.18),smoothstep(.46,.96,r));
   amber*=1.-.42*band((r-.56-.113*crypt)*14.)*smoothstep(.14,.8,haze);
   float limbus=smoothstep(.73,.968,r-.044*(crypt-.5));
   vec3 sclera=vec3(.095,.058,.038)*(.75+.3*haze);
   vec3 c=mix(amber,vec3(.011,.006,.004),limbus);
   c=mix(c,sclera,smoothstep(.975,1.18,r));
   float width=iris.y*irisWidth*dilation;
   vec2 pupil=p/vec2(width,max(width,iris.z*iris.x));
   pupil.x*=1.+coat.x*pupil.y*pupil.y;
   float mask=length(pupil);
   float aa=clamp(.64*fwidth(mask),.011,.31);
   float edge=mask+stroma.x*(crypt-.5);
   float lip=smoothstep(1.-aa,1.+aa,edge);
   float inner=(mask-1.)/max(.1,mask);
   float wave=field(radial*7.3+warp);
   float corrugation=field(135.*(radial+warp*.116)+r*3.);
   float ledge=stroma.w+stroma.z*(2.*wave-1.)+.046*(crypt-.5);
   float collarette=band((inner-ledge)/(.030+line));
   float strands=(corrugation-.5)*resolvable;
   float rim=band(inner/(ruff.x+line));
   float vault=1.-smoothstep(.73,1.10,r);
   vec3 gold=vec3(.96,.58,.18)*clamp(.95-p.y,.12,1.);
   c*=1.-vault*stroma.y*(rim+.50*collarette);
   c*=1.+.68*strands*vault;
   c+=gold*(.10*collarette+.055*rim)*vault*(.35+fine);
   // Subtle twilight Tapetum lucidum retro-reflection deep inside the dark pupil
   float pupilCore=(1.-lip)*exp(-mask*mask*1.85);
   float coaxial=pow(clamp(dot(V,keyRay)*.5+.5,0.,1.),3.5);
   float twilight=1.-smoothstep(.25,.98,lux);
   float tapetum=pupilCore*tapetumGain*(.14+.86*twilight)*(.32+.68*coaxial)*(.72+.28*haze);
   vec3 pupilColor=vec3(.0012,.0009,.0010)+tapetumHue*tapetum*.42;
   c=mix(pupilColor,c,lip);
   float upper=smoothstep(-.01,.40,margin.x);
   float lower=smoothstep(-.015,.15,margin.y);
   float shade=(1.-coat.y*(1.-upper))*(.68+.32*lower);
   c*=shade*(.49+.51*key)*(.47+.53*lux)*(.42+.58*opening);
   // Physical corneal dome Fresnel (IOR = 1.376 -> F0 = 0.0250)
   vec3 R=reflect(-V,N);
   float f=1.-max(0.,dot(N,V));
   float fres=.025+.975*f*f*f*f*f;
   float sky=smoothstep(-.23,.58,R.y);
   float branch=field(R.xz*22.+R.y*7.);
   vec3 canopy=vec3(.19,.27,.35)*sky*(.66+.44*branch);
   vec3 woods=textureCube(grove,R).rgb;
   vec3 world=mix(canopy,woods,reflected*coat.z);
   vec3 clear=normalize(keyRay);
   vec3 openingRay=normalize(clear*vec3(1.19,.41,1.));
   vec3 pin=normalize(openingRay+vec3(-.115,-.059,.078));
   float clouds=field(R.xz*8.+R.y*17.);
   float bandLight=band((R.y-.24)/.23)*smoothstep(.33,.76,clouds);
   float leaves=smoothstep(.46,.91,field(R.xz*43.+R.y*27.));
   float radius=wet.w+min(.060,.38*line);
   float spot=length(R-clear);
   float fill=length(R-openingRay);
   float k=band(spot/radius)+1.24*band(fill/(1.22*radius))+.96*band(length(R-pin)/(.74*radius));
   float large=band(spot/.18)+.74*band(fill/.14);
   float fleck=bandLight*leaves*mix(.45,1.,min(1.,line*16.));
   float occlusion=smoothstep(.001,.08,margin.x)*smoothstep(.001,.08,margin.y);
   float side=smoothstep(.07,.47,dot(V,front));
   float reflection=min(.68,fres+coat.w);
   // Keep dark obsidian pupil depth crisp under corneal reflection
   float returnLight=mix(ruff.y*.58,1.,max(lip,sky*.75));
   vec3 reflectedLight=world*reflection*.66*returnLight+vec3(.028,.052,.078)*sky*(.42+.5*branch);
   c=c*(1.-reflection*.88)*(.42+.58*side)+reflectedLight*(.24+.76*occlusion);
   c+=wet.x*vec3(1.,.98,.90)*(2.15*k+.062*large+.24*fleck)*occlusion*(.46+.54*lux);
   vec3 brow=normalize(front+up*.152+axis*.078);
   vec3 edgeRay=normalize(front+up*.119+axis*.119);
   vec3 halfVec=normalize(brow+V*.076);
   vec3 smallVec=normalize(edgeRay+V*.076);
   float angleWeight=1.-.75*clamp(large,0.,1.);
   float card=.66*radius;
   float bounce=1.48*band(length(N-halfVec)/card)+.92*band(length(N-smallVec)/(.80*card));
   c+=fillLight*vec3(.88,.94,1.)*bounce*occlusion*angleWeight*(.17+.83*lux)*side;
   // Wet lower-eyelid tear-film meniscus specular line (concave fluid ribbon)
   float meniscus=band((margin.y-.024)/max(.011,line*.85));
   float meniscusSpark=band((margin.y-.022)/max(.006,line*.5))*pow(max(0.,branch),2.4);
   c+=iris.w*meniscusGain*(vec3(.96,.90,.80)*meniscus*(.14+.86*pow(branch,2.5))+vec3(1.,.97,.92)*meniscusSpark*.62)*opening;
   float corner=(1.-smoothstep(-1.,-.83,plane.x-wet.y*(1.-opening)*.24-.16*plane.y));
   c=mix(c,vec3(.062,.017,.012)+reflection*world,corner*wet.z);
   gl_FragColor=vec4(c,1.);
   #include <tonemapping_fragment>
   #include <colorspace_fragment>
 }`;

export function glass(s,design,detail,basis,sign){
 const c=design,g=detail.globe;
 // Species tapetum lucidum reflectance (present in Canidae/Felidae/Ursidae/Mustelidae)
 const tapetumHue=s.eyes.pupil<0.45?vec(0.92,0.78,0.24):vec(0.62,0.85,0.40);
 const uniforms={};
 for(const [key,value] of Object.entries({
   pole:basis.n,across:basis.u,keyRay:vec(...g.light).normalize(),
   tint:color(c.tint).multiplyScalar(c.sun),tapetumHue,gaze:new T.Vector2(),
   shape:new T.Vector4(g.refraction,g.parallax,g.limbDepth,sign),
   coat:new T.Vector4(c.cap,c.upperShade,c.veil,c.sheen),
   stroma:new T.Vector4(c.stroma.boundary,c.stroma.frill,c.stroma.scallop,c.stroma.streak),
   ruff:new T.Vector2(c.stroma.inner,c.stroma.retina),
   iris:new T.Vector4(c.iris,c.pupil,c.vertical,c.rimLight),
   wet:new T.Vector4(c.glint,detail.orbital.eyeWet,c.wake,c.bloom),
   grove:null,fillLight:c.fill,tapetumGain:0.36,meniscusGain:1.48,
   reflected:0,opening:1,dilation:1,lux:1,irisWidth:1
 }))uniforms[key]={value};
 const material=new T.ShaderMaterial({vertexShader:vertex,fragmentShader:fragment,uniforms,side:T.DoubleSide});
 function illuminate(direction,energy,texture=null){
   const power=clamp(energy);
   uniforms.irisWidth.value=lerp(c.dim,c.bright,power**g.response);
   uniforms.lux.value=power;
   uniforms.grove.value=texture;
   uniforms.reflected.value=texture?1:0;
   uniforms.keyRay.value.copy(direction).normalize();
 }
 function update(state){
   uniforms.gaze.value.set(clamp(sign*state.gazeX*detail.lateral-c.regard,-detail.lateral,detail.lateral),c.elevation+detail.vertical*state.gazeY);
   uniforms.dilation.value=state.dilation;
   uniforms.opening.value=clamp(1-state.blink);
 }
 return {material,illuminate,update};
}
