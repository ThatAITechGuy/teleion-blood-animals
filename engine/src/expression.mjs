import {blinkFor} from './attention.mjs';
import {T,SIDES,vec,mat,quat,TAU,noise,lerp,ramp,clamp,eyeBasis,finish,color,X,Y,Z} from './common.mjs';
import {grid,chart} from './surface.mjs';
import {lips} from './labial.mjs';
import {optics} from './optics.mjs';

function taper(parent,name,material,rings,steps,radius){
 const strip=grid(parent,name,rings,steps,material);
 const point=vec(),dir=vec(),right=vec(),up=vec();
 return (points)=>{
   strip.mutate((q,t,i)=>{
     const j=Math.round(t*steps),p=points[j];
     if(q===0){
       dir.copy(points[Math.min(steps,j+1)]).sub(points[Math.max(0,j-1)]).normalize();
       right.crossVectors(dir,Math.abs(dir.y)>.96?X:Y).normalize();
       up.crossVectors(right,dir);
     }
     const w=radius(t);
     point.copy(p).addScaledVector(right,w*Math.cos(TAU*q)).addScaledVector(up,w*Math.sin(TAU*q));
     point.toArray(strip.pos,3*i);
   });
 };
}

// Draw a patch directly on the foremost hit of the muzzle. The perimeter
// sits on skin. Only the alae and dorsal ridge rise above the surface.
function rhinarium(parent,s,display,asset){
 const d=display.detail,n=s.nose,a=d.variants[asset.id]?.nasal;
 const r=a?{...d.leather,...a}:d.leather;
 const o=vec(...s.neck.origin),ctr=o.clone().add(vec(...n.center));
 const variant=d.variants[asset.id];
 const rx=n.radii[0]*(variant?.noseWidth??1),ry=n.radii[1]*(variant?.noseHeight??1),rz=n.radii[2]*(variant?.noseRelief??1);
 const level=n.radii[1]*(variant?.noseLevel??0);
 const group=finish(new T.Group(),'Nose and nostrils',parent);
 group.position.copy(ctr);
 const map=chart(asset,ctr,X,Y,Z.clone().negate(),rx*r.limit);
 const material=new T.MeshPhysicalMaterial({vertexColors:true,roughness:r.roughness,metalness:r.metal,
   clearcoat:0.72,clearcoatRoughness:0.16,ior:1.376,reflectivity:0.65,side:T.DoubleSide});
 // Dual-scale polygonal cobblestone dermatoglyphics + wet mucosa roughness modulation
 // breaks up specular highlights into organic dome glints while keeping crevices dark.
 material.onBeforeCompile=s=>{
   s.uniforms.poreSettings={value:vec(r.pores,r.facet,r.speck)};
   s.uniforms.pitDepth={value:r.roughPits??0};
   s.vertexShader='varying vec2 nasalUV;\n'+s.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nnasalUV=uv;');
   s.fragmentShader=`
     varying vec2 nasalUV;
     uniform vec3 poreSettings;
     uniform float pitDepth;
     vec2 jitter(vec2 p){
       vec3 t=fract(p.xyx*vec3(.17,.35,.212));t+=dot(t,t.yzx+19.24);
       return fract((t.xx+t.yz)*t.zy);
     }
     vec3 leather(vec2 p){
       vec2 root=floor(p),d=fract(p),delta=vec2(0.);
       float best=4.,next=4.;
       for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
         vec2 a=vec2(float(i),float(j));
         vec2 v=a+jitter(a+root)*.68+.16-d;
         float h=dot(v,v);
         if(h<best){next=best;best=h;delta=v;}else next=min(next,h);
       }
       return vec3(delta,smoothstep(.0,.12,next-best));
     }
   `+s.fragmentShader.replace('#include <color_fragment>',`
     #include <color_fragment>
     vec2 grid=nasalUV*poreSettings.x;
     float resolve=1.-smoothstep(.43,1.98,length(fwidth(grid)));
     vec3 slip=leather(grid);
     vec3 microCell=leather(grid*2.35+slip.xy*.52);
     float dome=slip.z;
     float pit=1.-smoothstep(.04,.24,length(slip.xy));
     float shape=nasalUV.x*2.-1.;
     diffuseColor.rgb*=1.+(dome-.60)*resolve*poreSettings.z
       -pitDepth*resolve*(pit*.75+.42*(1.-microCell.z))*(.5+shape*shape);
   `).replace('#include <roughnessmap_fragment>',`
     #include <roughnessmap_fragment>
     // Wet cobblestone domes glisten (~0.13); inter-polygonal grooves stay matte (~0.44).
     roughnessFactor=mix(roughnessFactor,mix(.44,max(.11,roughnessFactor*.88),dome),resolve*.85);
   `).replace('#include <normal_fragment_maps>',`
     #include <normal_fragment_maps>
     vec3 east=normalize(dFdx(vViewPosition)+vec3(.00001));
     vec3 north=normalize(dFdy(vViewPosition)+vec3(.00001));
     vec2 bumpSlope=slip.xy+microCell.xy*.32;
     normal=normalize(normal+(bumpSlope.x*east+bumpSlope.y*north)*resolve*poreSettings.y);
   `);
 };
 const strip=grid(group,'Nasal leather',d.noseSteps,d.resolution,material);
 const base=color(r.tint??n.color),dark=color(r.shadow),shade=color(0),p=vec();
 const rng=noise(display.sampling.seed),anchor=[],elevation=[];
 const sample=(u,v)=>{
   const h=2*v-1,w=Math.sqrt(clamp(1-h*h));
   const x=(2*u-1)*w**r.corner*(1+r.flare*h);
   const sep=Math.abs(x);
   const y=h+r.wing*sep-r.cleft*Math.exp(-r.smooth*sep*sep)*(1-h*h)
     +(a?a.lateral*(1-h*h)*Math.sin(Math.PI*sep):0);
   const site=map(x*rx,y*ry+level);
   const side=(sep-r.center)/r.width;
   const inner=ramp(1,-1,side);
   const channel=r.level+r.angle*(sep-r.center)+(a?a.curvature*(1-Math.min(1,side*side))-a.cup*inner:0);
   const gap=r.height*(a?1-a.fold*side:1);
   const hole=Math.hypot(side,(y-channel)/Math.max(gap,r.height*r.inner));
   const groove=ramp(r.split,0,sep)*ramp(r.level,-r.level,y);
   const vein=a?ramp(r.center+r.width*r.inner,r.center+r.width,sep)*ramp(1,r.center,sep)*ramp(a.edge,0,Math.abs(y-channel)):0;
   const shadow=clamp(ramp(r.outer,r.inner,hole)+vein);
   const rim=ramp(r.rim,1,hole)*ramp(r.inner,1,hole);
   const edge=clamp(w*Math.sqrt(clamp(1-(2*u-1)**2)));
   const heart=a?a.lobe*Math.cos(Math.PI*x)*ramp(-1,r.level,y):0;
   const profile=r.depth+heart+n.indent*(rim*r.ridge-shadow*r.pit-groove*r.trough);
   const height=d.offset*r.lift+rz*edge*(a?Math.max(0,profile):profile);
   return {site,shadow,rim,groove,height};
 };
 let maxRise=0;
 strip.mutate((u,v,i)=>{
   const {site,shadow,rim,groove,height}=sample(u,v);
   site.at(asset.positions,p).sub(ctr);
   p.z-=height;
   p.toArray(strip.pos,3*i);
   strip.uv.set([u,v],2*i);
   maxRise=Math.max(maxRise,height);
   anchor.push(site);elevation.push(height);
   const gain=1+r.grain*(rng()-.5)+r.round*rim;
   shade.copy(base).multiplyScalar(gain).lerp(dark,Math.max(shadow,groove*r.lip)).toArray(strip.color,i*3);
 });
 function follow(points,inverse,pulse){
   strip.mutate((u,v,i)=>{
     anchor[i].at(points,p).applyMatrix4(inverse).sub(ctr);
     const depth=elevation[i];
     p.z-=depth;
     p.x+=pulse*(u*2-1)*d.lip.arch*depth*Math.sin(v*Math.PI);
     p.toArray(strip.pos,i*3);
   });
 }
 group.userData={maxRise,anchor,follow,bind:strip.pos.slice()};
 return group;
}

export function expression(root,s,asset,display,observation=null){
 const d=display.detail, o=vec(...s.neck.origin);
 const parent=finish(new T.Group(),'Facial details',root);
 parent.matrixAutoUpdate=false;
 const eyes=optics(parent,s,asset,d,observation);
 const nose=rhinarium(parent,s,display,asset);
 const material=(value,roughness)=>new T.MeshStandardMaterial({color:value,roughness,side:T.DoubleSide});
 const whiskerMaterial=(value,roughness)=>{
   const wm=new T.MeshPhysicalMaterial({color:value,roughness:Math.min(roughness,0.28),
     clearcoat:0.72,clearcoatRoughness:0.18,ior:1.55,side:T.DoubleSide});
   // Translucent alpha-keratin catchlight along backlit vibrissae shafts
   wm.onBeforeCompile=sh=>{
     sh.fragmentShader=sh.fragmentShader.replace('#include <opaque_fragment>',`
       float wFres=pow(1.-abs(dot(normalize(vNormal),normalize(vViewPosition))),2.4);
       outgoingLight+=vec3(.52,.44,.34)*wFres*.65;
       #include <opaque_fragment>
     `);
   };
   return wm;
 };
 const fanSpec=d.variants[asset.id]?.fan,edge=d.variants[asset.id]?.labial;
 const lip=material(edge?.tone??d.lip.tone,.794),follicle=material(fanSpec?.base??'#62463a',.87);
 const hairs=whiskerMaterial(fanSpec?.whisker??s.mouth.whiskerColor,fanSpec?.gloss??.28);
 const n=s.nose,m=s.mouth;
 const anchor=[],records=[],rand=noise(display.sampling.seed);
 const steps=d.whiskerSteps,inverse=mat(),shift=vec();
 const start=n.center[2]*d.lip.muzzle;
 const lipStart=lerp(n.center[1]-n.radii[1],m.end[0],d.lip.thickness);
 const seam=lips(parent,s,asset,d),line=[];
 const lower=seam.sides[0].rows[0];
 for(let i=0;i<=d.tubeSteps;i++){
   const y=lerp(n.center[1]-n.radii[1]*d.lip.groove,lower.y,i/d.tubeSteps);
   const site=seam.front(0,y,false);
   if(site)line.push({site,p:vec()});
 }
 const groove=line.length>1?taper(parent,'Philtrum',lip,d.tubeSteps,line.length-1,()=>m.depth*d.lip.thickness*(edge?.depth??1)):null;
 for(const [index,side] of SIDES.entries()){
   const {map}=seam.sides[index],p=vec();
   for(let i=0;i<m.whiskerCount;i++){
     const t=i/m.whiskerCount;
     const variant=d.variants[asset.id];
     const [bottom,top,hang,spread]=variant?.field??d.brows.field;
     const z=lerp(start,m.end[1],(fanSpec?.start??d.lip.setback)+(fanSpec?.curve??variant?.range??d.brows.arc)*((i%d.lip.rows)/d.lip.rows)+rand()*spread);
     const y=lipStart+s.skull[1]*(lerp(bottom,top,t)+spread*rand());
     const site=map(z,y,false);
     if(!site||site.depth<=0)continue;
     const startPos=site.at(asset.positions),len=m.whiskerLength*(.576+rand()*.493);
     const base=finish(new T.Mesh(new T.SphereGeometry(d.whiskerRoot*(d.brows.width+d.brows.tip*rand()),d.tubeSteps,d.tubeSteps),follicle),'Whisker pad '+side+' '+i,parent);
     base.scale.set(d.lip.node,1,1).multiplyScalar(fanSpec?.root??1);
     base.position.copy(startPos);
     const whisker=taper(parent,'Vibrissa '+side+' '+i,hairs,d.tubeSteps,steps,t=>lerp(d.whiskerRoot*(fanSpec?.width??1),d.whiskerTip,t));
     const slope=(t-d.brows.arc)*d.brows.fold+rand()*spread+hang,fan=rand();
     const spreadAngle=fanSpec?(t-d.brows.arc)*fanSpec.spread+fanSpec.upper+fanSpec.tilt*(fan-.5):0;
     const points=Array.from({length:steps+1},(_,j)=>{
       const t=j/steps;
       if(fanSpec){
         const reach=fanSpec.reach*len;
         const vertical=spreadAngle-fanSpec.decline*t+fanSpec.arch*t*(1-t);
         const sideReach=side*(fanSpec.direct-fanSpec.gather*t);
         const sweep=fanSpec.sweep+fanSpec.end*fan+fanSpec.turn*t;
         return startPos.clone().addScaledVector(p.set(sideReach,vertical,sweep),reach*t);
       }
       return startPos.clone().addScaledVector(p.set(side*(.81-.216*t),slope-.283*t,fan*.595+.406*t-.12),t*len);
     });
     whisker(points);
     anchor.push(site);
     records.push({whisker,points,side,len,site,base,phase:i,fan:fanSpec,rest:points.map(pt=>pt.clone())});
   }
 }
 const brow=d.brows,hairline=whiskerMaterial(brow.tone,Math.min(brow.drop,.34));
 for(const side of SIDES){
   const {center,u,v,n}=eyeBasis(s,side),w=s.eyes.width;
   const find=chart(asset,center,u,v,n,w*brow.span);
   for(let i=0;i<brow.count;i++){
     const ratio=i/(brow.count-1);
     const x=lerp(brow.inner,brow.outer,ratio),y=brow.raise-brow.fold*ratio+rand()*brow.flare;
     const site=find(w*x,w*y,false);
     if(!site||Math.abs(site.depth)>w)continue;
     const startPos=site.at(asset.positions),len=m.whiskerLength*brow.reach*(brow.size+rand()*brow.tilt);
     const whisker=taper(parent,'Vibrissa above orbit '+side+' '+i,hairline,d.tubeSteps,steps,t=>brow.thickness*lerp(d.whiskerRoot,d.whiskerTip,t));
     const spread=brow.tilt*(rand()-brow.arc);
     const points=Array.from({length:steps+1},(_,j)=>{
       const t=j/steps;
       return startPos.clone().addScaledVector(n,len*t*(brow.forward+spread))
         .addScaledVector(v,len*t*(brow.bias-brow.fold*ratio-brow.arc*t+spread))
         .addScaledVector(u,len*t*(brow.tilt+brow.fold*t));
     });
     const base=finish(new T.Mesh(new T.SphereGeometry(d.whiskerRoot*brow.size,d.tubeSteps,d.tubeSteps),follicle),'Whisker root '+side+' '+i,parent);
     anchor.push(site);
     records.push({whisker,points,side,len,site,base,phase:i,fan:fanSpec,rest:points.map(pt=>pt.clone())});
   }
 }
 const rotation=quat();
 function update(frame,pose,time,skin=asset.positions,coat=true){
   parent.matrix.copy(frame);
   parent.matrixWorldNeedsUpdate=true;
   rotation.setFromRotationMatrix(frame);
   inverse.copy(frame).invert();
   eyes.update(pose,rotation,skin,inverse,coat);
   nose.userData.follow(skin,inverse,pose.sniff);
   seam.draw(skin,inverse,pose);
   if(groove)groove(line.map(({site,p})=>site.at(skin,p).applyMatrix4(inverse).addScaledVector(Z,-d.offset*d.lip.thickness)));
   for(const r of records){
     r.site.at(skin,r.base.position).applyMatrix4(inverse);
     shift.subVectors(r.base.position,r.rest[0]);
     const tilt=d.flick*(Math.sin(time*4.57+r.phase*.39)+pose.sniff);
     for(let j=0;j<=steps;j++){
       const t=j/steps;
       r.points[j].copy(r.rest[j]).add(shift);
       r.points[j].y+=tilt*t*t*r.len;
       r.points[j].z-=pose.sniff*t*t*r.len*.19;
       if(r.fan){
         const load=pose.sniff+blinkFor(pose,r.side)*r.fan.step;
         r.points[j].x+=r.side*load*r.len*r.fan.pulse*t*t;
         r.points[j].y+=pose.sniff*r.len*r.fan.pulse*t;
       }
     }
     r.whisker(r.points);
   }
 }
 eyes.paint(s.styles[0]);
 return {eyes,parent,nose,seam,records,update,paint(style){eyes.paint(style);seam.paint(style)},anchor};
}
