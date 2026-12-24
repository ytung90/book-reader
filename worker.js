// Runs the Kokoro voice away from the page so scrolling stays smooth.
import {KokoroTTS,env} from './kokoro.web.js';
env.wasmPaths=new URL('./',import.meta.url).href;
let tts;
function wav(parts,rate,pause){
  const gap=Math.round(rate*pause),n=parts.reduce((s,p)=>s+p.length,0)+gap,b=new ArrayBuffer(44+n*2),d=new DataView(b),w=(o,s)=>{for(let i=0;i<s.length;i++)d.setUint8(o+i,s.charCodeAt(i))};
  w(0,'RIFF');d.setUint32(4,36+n*2,true);w(8,'WAVEfmt ');d.setUint32(16,16,true);d.setUint16(20,1,true);d.setUint16(22,1,true);d.setUint32(24,rate,true);d.setUint32(28,rate*2,true);d.setUint16(32,2,true);d.setUint16(34,16,true);w(36,'data');d.setUint32(40,n*2,true);
  const o=new Int16Array(b,44);let k=0;for(const p of parts)for(const x of p)o[k++]=Math.max(-1,Math.min(1,x))*32767;return b;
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
      const b=wav([a.audio],a.sampling_rate,m.pause);postMessage({id:m.id,wav:b,secs,ms},[b]);
    }
  }catch(e){postMessage({id:m.id,error:String(e?.message||e)})}
};
