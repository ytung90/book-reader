// Runs the Kokoro voice away from the page so scrolling stays smooth.
import {KokoroTTS,env} from './kokoro.web.js';
env.wasmPaths=new URL('./',import.meta.url).href;
let tts;
function wav(parts,rate,pause){
  const gap=Math.round(rate*pause),n=parts.reduce((s,p)=>s+p.length,0)+gap,b=new ArrayBuffer(44+n*2),d=new DataView(b),w=(o,s)=>{for(let i=0;i<s.length;i++)d.setUint8(o+i,s.charCodeAt(i))};
  w(0,'RIFF');d.setUint32(4,36+n*2,true);w(8,'WAVEfmt ');d.setUint32(16,16,true);d.setUint16(20,1,true);d.setUint16(22,1,true);d.setUint32(24,rate,true);d.setUint32(28,rate*2,true);d.setUint16(32,2,true);d.setUint16(34,16,true);w(36,'data');d.setUint32(40,n*2,true);
  const o=new Int16Array(b,44);let k=0;for(const p of parts)for(const x of p)o[k++]=Math.max(-1,Math.min(1,x))*32767;return b;
}
// Opus in an Ogg file: about 14 MB an hour instead of 170. Returns null where the browser cannot encode it.
const CRC=new Uint32Array(256).map((_,i)=>{let r=i<<24;for(let k=0;k<8;k++)r=r&0x80000000?(r<<1)^0x04c11db7:r<<1;return r>>>0});
async function opus(pcm,rate,pause){
  if(!self.AudioEncoder)return null;const cfg={codec:'opus',sampleRate:rate,numberOfChannels:1,bitrate:32000};
  if(!(await AudioEncoder.isConfigSupported(cfg).catch(()=>({}))).supported)return null;
  const all=new Float32Array(pcm.length+Math.round(rate*pause));all.set(pcm);
  const packets=[];let head=null,bad=null;
  const enc=new AudioEncoder({output:(c,m)=>{if(m?.decoderConfig?.description&&!head){const d=m.decoderConfig.description;head=new Uint8Array(d.buffer?d.buffer.slice(d.byteOffset,d.byteOffset+d.byteLength):d)}const b=new Uint8Array(c.byteLength);c.copyTo(b);packets.push([b,(c.duration||20000)*.048])},error:e=>bad=e});
  enc.configure(cfg);const data=new AudioData({format:'f32',sampleRate:rate,numberOfFrames:all.length,numberOfChannels:1,timestamp:0,data:all});enc.encode(data);data.close();await enc.flush();enc.close();
  if(bad||!packets.length)return null;
  if(!head){head=new Uint8Array(19);const v=new DataView(head.buffer);head.set(new TextEncoder().encode('OpusHead'));head[8]=1;head[9]=1;v.setUint16(10,312,true);v.setUint32(12,rate,true)}
  const skip=head[10]|head[11]<<8,out=[];let no=0;
  const put=(list,gran,flag)=>{const seg=[];for(const p of list){let n=p.length;while(n>=255){seg.push(255);n-=255}seg.push(n)}
    const size=list.reduce((s,p)=>s+p.length,0),b=new Uint8Array(27+seg.length+size),v=new DataView(b.buffer);b.set([79,103,103,83,0,flag]);v.setBigInt64(6,BigInt(Math.round(gran)),true);v.setUint32(14,1,true);v.setUint32(18,no++,true);b[26]=seg.length;b.set(seg,27);
    let o=27+seg.length;for(const p of list){b.set(p,o);o+=p.length}let c=0;for(const x of b)c=(c<<8^CRC[c>>>24^x])>>>0;v.setUint32(22,c,true);out.push(b)};
  put([head],0,2);const tag=new Uint8Array(24);tag.set(new TextEncoder().encode('OpusTags'));tag[8]=8;tag.set(new TextEncoder().encode('Kokoro  '),12);put([tag],0,0);
  let at=0;const end=skip+all.length*48000/rate;
  for(let i=0;i<packets.length;i+=40){const part=packets.slice(i,i+40);at+=part.reduce((s,p)=>s+p[1],0);const last=i+40>=packets.length;put(part.map(p=>p[0]),last?Math.min(at,end):at,last?4:0)}
  return new Blob(out,{type:'audio/ogg; codecs=opus'});
}
onmessage=async({data:m})=>{
  try{
    if(m.load){
      const got={};
      tts=await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX',{dtype:m.load.split(':')[1],device:m.load.split(':')[0],
        progress_callback:p=>{if(p.status==='progress'&&p.total>1e6){got[p.file]=[p.loaded,p.total];const v=Object.values(got);postMessage({progress:v.reduce((s,x)=>s+x[0],0),total:v.reduce((s,x)=>s+x[1],0)})}}});
      postMessage({id:m.id,ok:true});
    }else{
      const t=performance.now(),a=await tts.generate(m.text,{voice:m.voice}),secs=a.audio.length/a.sampling_rate,ms=performance.now()-t;
      if(!secs||a.audio.every(x=>!x))throw Error('The voice made no sound for this passage.');
      const wavFile=()=>new Blob([wav([a.audio],a.sampling_rate,m.pause)],{type:'audio/wav'});
      const sound=await opus(a.audio,a.sampling_rate,m.pause).catch(()=>null)||wavFile();postMessage({id:m.id,sound,secs,ms});
    }
  }catch(e){postMessage({id:m.id,error:String(e?.message||e)})}
};
