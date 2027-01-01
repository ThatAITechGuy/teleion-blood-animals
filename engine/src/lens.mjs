import {T,vec,finish,dispose} from './common.mjs';

import {daylight,aerial} from './filter-light.mjs';

// A depth-aware gather uses the actual scene depth. Near samples can cover
// a distant background. Distant colors past a focused silhouette are rejected.
const vertex=`
varying vec2 screen;
void main(){
 screen=uv;
 gl_Position=vec4(position.xy,0.,1.);
}`;
const fragment=`
varying vec2 screen;
uniform sampler2D frameColor,frameDepth;
uniform vec2 pitch,clip;
uniform float focus,iris,grain,corner,saturation,contrast,exposure,shoulder,aperture,shadowAnchor;
${aerial}
float depthAt(vec2 p){
 float z=texture2D(frameDepth,p).x;
 return clip.x*clip.y/(clip.y-z*(clip.y-clip.x));
}
float hash(vec2 p){
 vec3 a=fract(vec3(p.xyx)*.1031);a+=dot(a,a.yzx+33.33);return fract((a.x+a.y)*a.z);
}
float coc(float z){
 return iris*min(1.,abs(z-focus)/max(.09,z)*aperture);
}
vec3 curve(vec3 c){
 c=max(vec3(0.),c-vec3(shadowAnchor));
 // Calibrated filmic tone curve preserving deep shadow detail without crushing dark nose leather
 vec3 aces=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14);
 vec3 soft=(c*(2.05*c+.115))/(c*(1.99*c+.67)+.175);
 return clamp(mix(soft,aces,.58),0.,1.);
}
void main(){
 float center=depthAt(screen);
 float blur=coc(center);
 vec3 src=texture2D(frameColor,screen).rgb;
 vec3 result=src;
 float weight=1.;
 float seed=hash(gl_FragCoord.xy);
 vec2 axis=vec2(cos(seed*6.283185),sin(seed*6.283185));
 mat2 spin=mat2(-.7373688,.6754903,-.6754903,-.7373688);
 if(iris>.001){
   for(int i=0;i<SAMPLES;i++){
     float f=sqrt((float(i)+.47)/float(SAMPLES));
     float radius=f*max(.76,blur);
     axis=spin*axis;
     vec2 coord=screen+axis*radius*pitch;
     float d=depthAt(coord);
     float b=coc(d);
     float edge=clamp(1.28+b-radius,.0,1.);
     if(d>center*1.027)edge*=1.-smoothstep(.013,.36,(d-center)/center);
     vec3 sampleColor=texture2D(frameColor,coord).rgb;
     float boost=1.+shoulder*max(0.,dot(sampleColor,vec3(.29,.58,.13))-.53);
     float w=edge*boost;
     weight+=w;result+=w*sampleColor;
   }
 }
 vec3 c=filterLight(result/weight,center,seed);
 float Y=dot(c,vec3(.213,.715,.072));
 c=mix(vec3(Y),c,saturation);
 vec2 v=(screen-.5)*vec2(1.28,1.14);
 float shade=1.-corner*dot(v,v);
 c=curve(c*shade*exposure);
 c=(c-.18)*contrast+.18;
 c+=grain*(seed-.5)*(.21+sqrt(max(0.,Y)));
 gl_FragColor=vec4(c,1.);
 #include <colorspace_fragment>
}
`;

export function lens(renderer,camera,woods,quality,hyper=null){
 const config=woods.render,air=daylight(woods,quality,camera);
 const hr=hyper??{};
 const dofScale=hr.dofScale??0.64;
 const expBoost=hr.exposureBoost??1.03;
 const cBoost=hr.contrastBoost??1.06;
 const shadowAnchor=hr.shadowAnchor??0.018;
 const floating=renderer.extensions.has('EXT_color_buffer_float');
 const buffer=new T.WebGLRenderTarget(1,1,{type:floating?T.HalfFloatType:T.UnsignedByteType,
   depthTexture:new T.DepthTexture(1,1,T.UnsignedIntType),depthBuffer:true,
   samples:quality==='compact'?0:Math.min(4,renderer.capabilities.maxSamples)});
 const shader=new T.ShaderMaterial({depthTest:false,depthWrite:false,vertexShader:vertex,fragmentShader:fragment,
   defines:{RAYS:air.taps,SAMPLES:quality==='cinema'?29:quality==='compact'?9:17},
   uniforms:{...air.u,
     frameColor:{value:buffer.texture},frameDepth:{value:buffer.depthTexture},
     clip:{value:new T.Vector2(camera.near,camera.far)},pitch:{value:new T.Vector2(1,1)},
     focus:{value:1},iris:{value:1},aperture:{value:1},grain:{value:config.noise},
     corner:{value:Math.min(config.corner,0.22)},contrast:{value:config.contrast*cBoost},saturation:{value:config.saturation*0.92},
     exposure:{value:config.mix*expBoost},shoulder:{value:config.highlight},shadowAnchor:{value:shadowAnchor}
   }});
 const screen=new T.Scene(),flat=new T.OrthographicCamera(-1,1,1,-1,0,1);
 const plane=finish(new T.Mesh(new T.PlaneGeometry(2,2),shader),'Depth of field and print',screen);
 const u=shader.uniforms;
 function resize(w,h){
   buffer.setSize(w,h);u.pitch.value.set(1/w,1/h);
 }
 function render(scene,view,options,sample,stage){
   air.update(sample,stage,options.lighting);
   u.focus.value=view.focus??view.eye.distanceTo(view.target);
   u.iris.value=options.depth===false?0:config.lensRadius*dofScale*buffer.height/900*view.aperture;
   u.aperture.value=1.45+config.focusNear/u.focus.value;
   u.exposure.value=config.mix*expBoost*(options.exposure??1);
   renderer.setRenderTarget(buffer);renderer.render(scene,camera);
   renderer.setRenderTarget(null);renderer.render(screen,flat);
 }
 return {resize,render,buffer,dispose(){air.dispose();buffer.dispose();dispose(plane)}};
}
