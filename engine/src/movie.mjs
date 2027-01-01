// Single video track WebM with 1 ms timecodes. Each cluster begins at
// a keyframe, with one absolute seek point relative to the segment body.
const text=new TextEncoder();
function uint(value,len=1){
 if(!Number.isSafeInteger(value)||value<0)throw Error('Invalid WebM integer');
 while(value>=256**len)len++;
 const data=new Uint8Array(len);
 for(let j=len-1;j>=0;j--){data[j]=value%256;value=Math.floor(value/256)}
 return data;
}
function fp(value){
 const d=new DataView(new ArrayBuffer(8));
 d.setFloat64(0,value);
 return new Uint8Array(d.buffer);
}
function vint(n){
 let length=1;
 while(n>=2**(7*length)-1)length++;
 if(length>7)throw Error('WebM file too large');
 return uint(n+2**(7*length),length);
}
function element(id,...values){
 const data=new Blob(values.map(v=>typeof v==='string'?text.encode(v):typeof v==='number'?uint(v):v));
 return new Blob([uint(id),vint(data.size),data]);
}

export function webm({width,height,fps,count}){
 const e=element,app='Fieldwork',scale=1000000;
 const header=e(0x1a45dfa3,e(0x4286,1),e(0x42f7,1),e(0x42f2,4),e(0x42f3,8),e(0x4282,'webm'),e(0x4287,4),e(0x4285,2));
 const info=e(0x1549a966,e(0x2ad7b1,scale),e(0x4d80,app),e(0x5741,app),e(0x4489,fp(count*1000/fps)));
 const video=e(0xe0,e(0xb0,width),e(0xba,height));
 const tracks=e(0x1654ae6b,e(0xae,e(0xd7,1),e(0x73c5,1),e(0x83,1),e(0x86,'V_VP8'),
   e(0x23e383,Math.round(1e9/fps)),e(0x9c,0),video));
 let total=info.size+tracks.size,time=0,n=0,latest=-1,blocks=[];
 const clusters=[],index=[];
 function close(){
   if(!blocks.length)return;
   const cluster=e(0x1f43b675,e(0xe7,time),...blocks);
   index.push(e(0xbb,e(0xb3,time),e(0xb7,e(0xf7,1),e(0xf1,total))));
   total+=cluster.size;clusters.push(cluster);
   blocks=[];
 }
 function add(chunk){
   const at=Math.round(chunk.timestamp/1000),key=chunk.type==='key';
   if(!n&&!key||at<=latest)throw Error('Expected ordered video starting at a keyframe');
   if(key){close();time=at}
   const delta=at-time;
   if(delta>32767)throw Error('Expected a keyframe before cluster overflow');
   const bytes=new Uint8Array(chunk.byteLength+4);
   bytes.set([0x81,delta>>8,delta&255,key?0x80:0]);
   chunk.copyTo(bytes.subarray(4));blocks.push(e(0xa3,bytes));n++;latest=at;
 }
 function finish(){
   if(n!==count)throw Error('Encoder did not deliver all frames');
   close();
   return new Blob([header,e(0x18538067,info,tracks,...clusters,e(0x1c53bb6b,...index))],{type:'video/webm'});
 }
 return {add,finish};
}

export const available=()=>!!(globalThis.VideoEncoder&&globalThis.VideoFrame&&globalThis.isSecureContext);

export async function makeVideo({film,config,range,width,height,fps,options,signal,progress}){
 if(!available())throw Error('This browser lacks WebCodecs. Save a story and render it using the command line.');
 const {start,end}=range;
 if(end-start>config.maxSeconds)throw Error('Render a shorter shot or use the command line for this film.');
 const count=Math.ceil((end-start)*fps-Number.EPSILON*fps);
 const codec={codec:'vp8',width,height,framerate:fps,bitrate:config.rate,latencyMode:'quality',hardwareAcceleration:'prefer-software'};
 const supported=await VideoEncoder.isConfigSupported(codec);
 if(!supported.supported)throw Error('The browser cannot encode this VP8 frame size.');
 const mux=webm({width,height,fps,count});
 let fault=null;
 const handle=err=>{fault=err};
 const enc=new VideoEncoder({output:chunk=>{try{mux.add(chunk)}catch(e){handle(e)}},error:handle});
 const {width:w,height:h}=film.master;
 const key=Math.round(fps*config.keyInterval);
 const micros=i=>Math.round(i*1e6/fps);
 function check(){signal.throwIfAborted();if(fault)throw fault}
 const breathe=()=>new Promise(resolve=>setTimeout(resolve,0));
 try{
   enc.configure(codec);
   film.resize(width,height);
   for(let i=0;i<count;i++){
     check();
     film.frame(start+i/fps,{...options,continuous:i!==0,finish:true});
     const f=new VideoFrame(film.combine(),{timestamp:micros(i),duration:micros(i+1)-micros(i)});
     try{enc.encode(f,{keyFrame:i%key===0})}finally{f.close()}
     progress(i+1,count);
     do{await breathe();check()}while(enc.encodeQueueSize>=config.chunkLimit);
   }
   await enc.flush();check();
   return mux.finish();
 }finally{
   if(enc.state!=='closed')enc.close();
   film.resize(w,h);
 }
}
