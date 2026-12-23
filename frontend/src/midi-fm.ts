import type {GrooveVoice} from './groove-model';
import {normalizeAdsr,envelopeDuration,envelopePoints,envelopeValue} from './adsr-model';
import {normalizeTimbre,normalizeKit,textureSampler,drumSampler} from './dnb-model';
export function drumNote(note:number){return note===36?0:note===38||note===40?1:note===42||note===46?2:note%3}
export class LiveFm {
 private ctx:AudioContext|null=null;
 private count=0;
 async start(){if(!this.ctx)this.ctx=new AudioContext({latencyHint:'interactive'});await this.ctx.resume();}
 close(){if(this.ctx){void this.ctx.close();this.ctx=null;}this.count=0;}
 play(v:GrooveVoice,note:number,velocity:number){
  const c=this.ctx;if(!c||c.state!=='running'||this.count>=12)return;
  if(v.kind==='pad'&&v.chord&&v.chord!=='single'){
   const single={...v,chord:'single' as const,level:v.level*.4};
   for(const interval of [0,v.chord==='minor'?3:v.chord==='major'?4:2,7])this.play(single,note+interval,velocity);
   return;
  }
  const shape=normalizeAdsr(v.adsr,v.kind),duration=shape.enabled?envelopeDuration(shape):v.decay;
  const timbre=normalizeTimbre(v.timbre),kit=normalizeKit(v.kit);
  if((v.kind!=='drum'&&timbre.mode!=='fm')||(v.kind==='drum'&&kit.style!=='basic')){
   const rate=c.sampleRate,n=Math.ceil(duration*rate),buffer=c.createBuffer(1,n,rate),data=buffer.getChannelData(0);
   const tex=v.kind==='drum'?null:textureSampler(timbre,440*2**((note-69)/12),rate,v.ratio,v.index);
   const drum=v.kind==='drum'?drumSampler(drumNote(note),rate,kit,note*1231):null;
   for(let j=0;j<n;j++){
    const t=j/rate,progress=t/duration;
    const amp=shape.enabled?envelopeValue(shape,t):drum?1:Math.min(1,t/(v.kind==='pad'?.08:.008))*Math.exp(-4.3*progress)*Math.min(1,(1-progress)*8);
    data[j]=(tex?tex(progress):drum!())*amp*Math.min(1,(n-j)/96);
   }
   this.count++;const src=c.createBufferSource(),gain=c.createGain(),pan=c.createStereoPanner();
   src.buffer=buffer;gain.gain.value=v.level*velocity*.65;pan.pan.value=v.pan;
   src.connect(gain).connect(pan).connect(c.destination);
   src.onended=()=>{this.count=Math.max(0,this.count-1);src.disconnect();gain.disconnect();pan.disconnect();};
   src.start();return;
  }
  this.count++;const now=c.currentTime,stop=now+duration+.02;
  const gain=c.createGain(),pan=c.createStereoPanner();pan.pan.value=v.pan;
  const strength=v.level*velocity*.65;
  if(shape.enabled){
   const points=envelopePoints(shape);gain.gain.setValueAtTime(0,now);
   for(const [t,value] of points.slice(1))gain.gain.linearRampToValueAtTime(strength*value,now+t);
  }else{
   gain.gain.setValueAtTime(.0001,now);gain.gain.exponentialRampToValueAtTime(Math.max(.0001,strength),now+Math.min(.04,v.decay*.25));gain.gain.exponentialRampToValueAtTime(.0001,stop-.005);
  }
  gain.connect(pan).connect(c.destination);
  let sources:AudioScheduledSourceNode[]=[];
  if(v.kind==='drum'&&drumNote(note)!==0){
   const buffer=c.createBuffer(1,Math.ceil(c.sampleRate*duration),c.sampleRate),x=buffer.getChannelData(0);let last=0;
   for(let i=0;i<x.length;i++){const n=Math.random()*2-1;x[i]=drumNote(note)===2?(n-last)*.5:n*.65+.35*Math.sin(2*Math.PI*180*i/c.sampleRate);last=n;}
   const b=c.createBufferSource();b.buffer=buffer;b.connect(gain);sources=[b];
  }else{
   const carrier=c.createOscillator(),freq=v.kind==='drum'?44:440*2**((note-69)/12);
   carrier.frequency.value=freq;carrier.connect(gain);sources=[carrier];
   if(v.kind==='drum'){carrier.frequency.setValueAtTime(150,now);carrier.frequency.exponentialRampToValueAtTime(44,now+.06);}
   else{const mod=c.createOscillator(),depth=c.createGain();mod.frequency.value=freq*v.ratio;depth.gain.setValueAtTime(Math.max(.0001,freq*v.ratio*v.index),now);depth.gain.exponentialRampToValueAtTime(.0001,stop);mod.connect(depth).connect(carrier.frequency);sources.push(mod);}
  }
  sources[0].onended=()=>{this.count=Math.max(0,this.count-1);gain.disconnect();pan.disconnect();sources.forEach(a=>a.disconnect())};
  sources.forEach(a=>{a.start(now);a.stop(stop)});
 }
}
