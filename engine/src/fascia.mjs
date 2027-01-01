import {sheets,soften} from './sections.mjs';
import {T,vec,color,ramp,clamp,lerp,eyeBasis,TAU} from './common.mjs';

// The superficial sheet follows the same inner boundary as the fat.
// Markings are stored at rest, including tendon insertions and fascicles
// over the ventral wall. Deep views reveal the individual attachments.
export function superficial(s,mesh,geo,material,settings){
 const c=settings.structures.wall,p=settings.structures.facial;
 const pigment=new Float32Array(mesh.vertices*3),fiber=new Float32Array(mesh.vertices*2);
 const site=vec(),eye=eyeBasis(s,1),o=s.neck.origin,d=s.skull;
 const r=mesh.positions,tone=color(0),dark=color(c.edge),light=color(c.fiber),mid=color(c.muscle),scar=color(c.sheath);
 const span=s.hind[0][2]-s.fore[0][2],height=s.fore[0][1],ventral=s.torso.at(-3).radii[1];
 const drum=(x,n)=>Math.abs(Math.sin(Math.PI*n*x));
 for(let i=0;i<mesh.vertices;i++){
   const x=Math.abs(r[3*i]),y=r[3*i+1],z=r[3*i+2];
   const u=(z-s.fore[0][2])/span, h=(y-height)/ventral;
   const xz=(z-o[2])/d[2],hy=(y-o[1])/d[1],q=(y-s.pads.radius)/height;
   const name=mesh.drivers[mesh.indices[i*mesh.influences]];
   let a=u+.672*h,b=x-y,lightness=.314,fibrous=.021;
   const side=Math.atan2(x,height-y);
   tone.copy(mid);
   const torso=ramp(-.11,.168,u)*ramp(1.045,.793,u)*ramp(1.16,.71,h);
   if(torso>0){
     const rectus=ramp(.91,.607,side);
     const oblique=ramp(.91,.18,drum(.77*u+.107*side,c.serrations));
     const septum=ramp(c.divisions,0,drum(u-.041*side,c.septa));
     const linea=ramp(.091,.023,side);
     fibrous+=torso*lerp(oblique*.058,Math.max(septum*.192,linea*.65),rectus);
     lightness+=torso*(.161+.272*rectus);
     a=lerp(side*.473+.639*u,x,rectus);b=u;
     tone.lerp(dark,(1-rectus)*.51);
   }
   if(name.startsWith('limb')){
     const id=Number(name[4]),k=Number(name[5]);
     const limb=id<2?'fore':'hind',path=s[limb],origin=path[k],end=path[Math.min(path.length-1,k+1)];
     const delta=vec(...end).sub(vec(...origin));
     const offset=vec(x,y,z).sub(vec(...origin));
     const f=k<3?clamp(offset.dot(delta)/delta.lengthSq()):0;
     const az=Math.atan2(offset.x,offset.z-delta.z*f);
     const bell=Math.sin(f*Math.PI),tip=drum(az/Math.PI+.124*f,k?2:3);
     a=az*.103+f*.21;b=f;
     lightness=.307+.241*bell+.169*tip;
     fibrous+=.174*ramp(.231,.017,tip)+.49*ramp(.46,.02,bell)+.378*ramp(.41,.179,q);
     if(k>1)fibrous+=.173;
     tone.lerp(dark,.141+.382*(1-tip));
   }else if(name.startsWith('tail')){
     const t=(z-s.tail.base[2])/s.tail.length;
     a=Math.atan2(x,y-s.tail.base[1])*.143;b=t;
     fibrous=.23+.537*ramp(.043,.958,t);
     tone.lerp(dark,.278);
   }else if(name.startsWith('neck')){
     a=x-.591*(y+z*.55);b=z;
     lightness+=.173*Math.sin(TAU*a*6);
     fibrous+=.117*drum(a,5);
   }
   if(name==='head'||name.startsWith('ear')){
     site.set(x,y,z).sub(eye.center);
     const latitude=site.y/s.eyes.width,longitude=site.dot(eye.u)/s.eyes.width;
     const orbit=Math.hypot(longitude,1.47*(latitude-s.eyes.tilt*longitude),site.dot(eye.n)/s.eyes.width);
     const radial=ramp(2.5,1.32,orbit),muzzle=clamp((z-o[2])/s.nose.center[2]);
     const rim=ramp(.45,.051,Math.abs(orbit-1.253));
     const smile=Math.abs(y-o[1]-s.mouth.end[0]+s.mouth.curvature*Math.sin(Math.PI*muzzle));
     const lip=ramp(.039,.003,smile)*ramp(.216,.748,muzzle);
     const jaw=ramp(.58,.023,Math.abs(xz+.277))*ramp(.017,-.384,hy);
     a=lerp((y-o[1])*1.8-z*.593,orbit*.205,radial);
     b=hy+.173*xz;
     tone.lerp(dark,clamp(.212+.448*jaw+.434*lip+.71*rim));
     fibrous+=ramp(1.364,1.77,orbit)*ramp(2.34,1.77,orbit)*.389+.279*muzzle;
     lightness=.36+.246*rim+.11*Math.sin((xz-hy)*8);
     if(name.startsWith('ear'))fibrous+=.288;
   }
   tone.lerp(light,clamp(lightness)*.463).lerp(scar,clamp(fibrous)*.924);
   tone.toArray(pigment,3*i);fiber[2*i]=a;fiber[2*i+1]=b;
 }
 soften(pigment,mesh,settings.structures.surface);
 geo.setAttribute('color',new T.BufferAttribute(pigment,3));
 geo.setAttribute('muscleAxis',new T.BufferAttribute(fiber,2));
 const previous=material.onBeforeCompile;
 material.customProgramCacheKey=()=> 'superficial-fiber';
 material.onBeforeCompile=shader=>{
   previous(shader);
   shader.uniforms.fascicleRate={value:c.stripe};
   shader.uniforms.threadContrast={value:c.grain};
   shader.vertexShader='attribute vec2 muscleAxis; varying vec2 vFibers;\n'+shader.vertexShader.replace(
     '#include <begin_vertex>','#include <begin_vertex>\n vFibers=muscleAxis;');
   shader.fragmentShader='varying vec2 vFibers; uniform float fascicleRate,threadContrast;\n'+shader.fragmentShader.replace(
     '#include <color_fragment>',`#include <color_fragment>
      float phase=fascicleRate*vFibers.x+0.86*sin(vFibers.y*18.);
      float weight=1.-smoothstep(.12,1.3,fwidth(phase));
      float thin=sin(phase*2.24+.45*sin(phase*1.73))+.44*cos(phase*5.22);
      diffuseColor.rgb*=.82+threadContrast*(thin*weight+sin(phase*.229)*.74);`);
 };
 sheets(s,mesh,geo,material,settings);
 return {pigment,fiber};
}
