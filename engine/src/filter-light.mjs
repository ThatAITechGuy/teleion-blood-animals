// A periodic optical mask at crown height. Tracing towards the sun and
// along the eye ray in the same frame keeps moving fur, dust and soil in
// the same patch of light. One mask approximates the collection of crowns.
import {T,vec,color,noise,clamp,lerp,smooth} from './common.mjs';

function gaps(c){
 const side=c.size,rng=noise(c.phase),samples=new Float32Array(side*side);
 for(const [n,amount] of c.octaves){
   const table=Float32Array.from({length:n*n},()=>rng()-.5);
   for(let j=0;j<side;j++){
     const y=j*n/side,b=Math.floor(y),v=smooth(y-b);
     const row=n*b,next=n*((b+1)%n);
     for(let i=0;i<side;i++){
       const x=i*n/side,a=Math.floor(x),k=(a+1)%n,u=smooth(x-a);
       const low=lerp(table[row+a],table[row+k],u);
       const high=lerp(table[next+a],table[next+k],u);
       samples[i+side*j]+=lerp(low,high,v)*amount;
     }
   }
 }
 const data=Uint8Array.from(samples,x=>Math.round(255*smooth((.5+x-c.density)/c.spread+.5)));
 const map=new T.DataTexture(data,side,side,T.RedFormat);
 map.wrapS=map.wrapT=T.RepeatWrapping;
 map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter;
 map.generateMipmaps=true;map.needsUpdate=true;
 return map;
}

export const aerial=`
uniform mat4 worldFromView;
uniform vec2 viewScale, gustOffset;
uniform sampler2D sunMask;
uniform vec3 directSun,lightTint;
uniform vec4 volume;
uniform vec2 roof;
uniform vec3 eyeOrigin;
float gap(vec3 p,float lod){
 vec2 at=p.xz+(roof.x-p.y)*directSun.xz/max(.16,directSun.y);
 return textureLod(sunMask,at*roof.y+gustOffset,lod).r;
}
vec3 filterLight(vec3 base,float distanceZ,float seed){
 if(volume.x+volume.y<=.0001)return base;
 vec3 delta=(worldFromView*vec4((screen*2.-1.)*viewScale,-1.,0.)).xyz;
 vec3 pos=eyeOrigin+delta*distanceZ;
 vec3 ray=normalize(delta);
 float reach=min(length(delta)*distanceZ,volume.z);
 float visible=1.-smoothstep(roof.x*.7,roof.x+.5,pos.y);
 float mask=gap(pos,clamp(.39*distanceZ,.63,2.78));
 float amount=volume.x*(1.-smoothstep(volume.z*.83,1.7*volume.z,distanceZ))*visible;
 vec3 sunlight=vec3(.925,.915,.904)+vec3(.59,.523,.389)*mask-vec3(.205,.176,.133)*(1.-mask);
 base*=mix(vec3(1.),sunlight,amount);
 float total=0.;
 if(volume.y>0.) {
   for(int j=0;j<RAYS;j++){
     float f=(float(j)+.28+.44*seed)/float(RAYS);
     vec3 p=eyeOrigin+ray*(reach*f);
     total+=gap(p,1.46)*(1.-smoothstep(.68*roof.x,roof.x,p.y));
   }
 }
 float towards=clamp(dot(ray,directSun)*.5+.5,0.,1.);
 float gain=volume.y*(.55+1.21*towards*towards)*reach/volume.z;
 return base+lightTint*gain*(total/float(RAYS))*(.86+.14*seed);
}
`;

export function daylight(config,quality,camera){
 const c=config.canopy,mask=gaps(c);
 const u={
   worldFromView:{value:camera.matrixWorld},eyeOrigin:{value:camera.position},
   viewScale:{value:new T.Vector2()},gustOffset:{value:new T.Vector2()},
   sunMask:{value:mask},directSun:{value:vec()},lightTint:{value:color(c.color)},
   volume:{value:new T.Vector4(c.dapple,c.strength,c.reach,0)},
   roof:{value:new T.Vector2(c.height,1/c.width)}
 };
 function update(sample,stage,light={}){
   const sun=stage.key;
   const d=u.directSun.value.subVectors(sun.position,sun.target.position).normalize();
   const t=sample.time*c.motion,wind=light.wind??1;
   u.gustOffset.value.set(c.offset[0]+(c.turn*Math.sin(t)+c.gust*Math.sin(.39*t))*wind/c.width,
     c.offset[1]+c.drift*Math.sin(t*.53)*wind/c.width);
   const scale=Math.tan(camera.fov*Math.PI/360);
   u.viewScale.value.set(scale*camera.aspect,scale);
   u.lightTint.value.set(c.color).lerp(sun.color,.46);
   const k=clamp(sun.intensity/config.sky.autumn.sunPower,0,2);
   u.volume.value.set(c.dapple*k*(light.dapple??1),c.strength*k*(light.shafts??1),c.reach,0);
 }
 return {u,update,taps:c.taps[quality],dispose:()=>mask.dispose()};
}

// Bending is bounded by the square of the blade height, so the soil and
// stem bases stay put. Instanced shoots bend from the petiole to the tip.
// Attenuated backlight through the lamina is separate from front shading.
export function leavesInWind(material,field,stems=false){
 material.customProgramCacheKey=()=>stems?'low-cover':'crown';
 material.onBeforeCompile=shader=>{
   Object.assign(shader.uniforms,field.uniforms);
   const pre=`uniform float gustClock,gustScale,transmit;
     uniform vec3 throughSun,transmitTint;
     varying float vTransmission;
   `;
   const pos=stems?'position':'(instanceMatrix*vec4(position,1.)).xyz';
   const offset=stems?'transformed+=bend;':
     'transformed+=transpose(mat3(instanceMatrix))*bend/max(.00001,dot(instanceMatrix[0].xyz,instanceMatrix[0].xyz));';
   const keep=stems?'clamp(p.y*p.y*1.76,.0,1.)':'smoothstep(.025,.36,p.y)*position.z';
   shader.vertexShader=pre+shader.vertexShader.replace('#include <begin_vertex>',`
     #include <begin_vertex>
     vec3 p=`+pos+`;
     float w=gustClock+dot(p.xz,vec2(.73,-.54));
     float motion=.49*sin(w)+.24*sin(gustClock*2.71+p.y*2.34+p.z*2.)+.27*cos(w*.694+p.y);
     float freedom=`+keep+`;
     vec3 bend=vec3(.86,.093,.64)*motion*gustScale*freedom;
     `+offset+`
     vec3 toEye=normalize(cameraPosition-p);
     float backLit=max(0.,dot(throughSun,-toEye));
     vTransmission=(.14+.86*backLit*backLit)*(.36+.64*min(1.,p.y*2.3));
   `);
   shader.fragmentShader=pre+shader.fragmentShader.replace('#include <opaque_fragment>',`
     outgoingLight+=transmitTint*transmit*diffuseColor.rgb*vTransmission;
     #include <opaque_fragment>
   `);
 };
 return material;
}
export function windField(cfg){
 const c=cfg.canopy;
 const uniforms={gustClock:{value:0},gustScale:{value:0},transmit:{value:c.transmission},
   throughSun:{value:vec()},transmitTint:{value:color(c.color)}};
 function update(t,key,options={}){
   uniforms.gustClock.value=t;
   uniforms.gustScale.value=c.normal*(options.wind??1);
   uniforms.throughSun.value.subVectors(key.position,key.target.position).normalize();
   uniforms.transmitTint.value.copy(key.color).multiplyScalar(key.intensity);
 }
 return {uniforms,update};
}
