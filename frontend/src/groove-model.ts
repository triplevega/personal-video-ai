import {normalizeAdsr,envelopeDuration,envelopeValue,type Adsr} from './adsr-model';
import {normalizeTimbre,normalizeKit,timbreDefaults,textureSampler,drumSampler,breakHits,swingTime,type Timbre,type DrumKit} from './dnb-model';
export type VoiceKind='bass'|'pad'|'lead'|'drum';
export type GrooveVoice={kind:VoiceKind;title:string;notes:number[];root:number;ratio:number;index:number;decay:number;level:number;pan:number;chord?:'single'|'minor'|'major'|'sus2';adsr?:Adsr;timbre?:Timbre;kit?:DrumKit};
export type Groove={bpm:number;bars:number;voices:GrooveVoice[];keepTail?:boolean;swing?:number};
export const grooveKey='v-studio:groovebox:1';
export const noteNames=['Do','Do♯','Ré','Ré♯','Mi','Fa','Fa♯','Sol','Sol♯','La','La♯','Si'];
const makeNotes=(steps:Record<number,number>)=>Array.from({length:16},(_,i)=>steps[i]??-1);
export function groovePreset(kind:'rituel'|'tension'|'dnb'|'ambient'|'techstep'|'liquid'|'empty'):Groove{
 const g:Groove={bpm:kind==='techstep'?172:kind==='liquid'?166:kind==='dnb'?164:kind==='tension'?104:kind==='ambient'?64:72,bars:4,voices:[
  {kind:'bass',title:'Basse FM',notes:makeNotes({0:0,6:0,8:6,14:0}),root:36,ratio:1,index:2.6,decay:.55,level:.34,pan:0},
  {kind:'pad',title:'Nappe FM',notes:makeNotes({0:0,8:6}),root:48,ratio:2,index:1.55,decay:2.2,level:.24,pan:-.12},
  {kind:'lead',title:'Signal FM',notes:makeNotes({3:7,11:6,15:3}),root:60,ratio:1.5,index:3.1,decay:.6,level:.18,pan:.28},
  {kind:'drum',title:'Percussions',notes:makeNotes({0:0,8:0,12:1}),root:36,ratio:2,index:3,decay:.18,level:.3,pan:0}
 ]};
 if(kind==='dnb'){g.voices[0].notes=makeNotes({0:0,3:0,6:3,8:0,11:7,14:3});g.voices[1].notes=makeNotes({0:0,8:3});g.voices[2].notes=makeNotes({2:7,10:10});g.voices[3].notes=makeNotes({0:0,2:2,4:1,6:2,7:0,8:2,10:0,12:1,14:2,15:2});g.voices[0].decay=.18}
 if(kind==='tension'){g.voices[0].notes=makeNotes({0:0,4:0,8:1,12:0});g.voices[2].notes=makeNotes({3:1,7:6,11:1,15:6});g.voices[3].notes=makeNotes({0:0,4:0,8:0,12:0});}
 if(kind==='ambient'){
  g.voices[0]={...g.voices[0],root:24,ratio:1,index:.65,decay:3.6,level:.24,notes:makeNotes({0:0,8:3})};
  g.voices[1]={...g.voices[1],root:48,ratio:2,index:.85,decay:4,level:.3,chord:'sus2',notes:makeNotes({0:0,8:3})};
  g.voices[2]={...g.voices[2],root:60,ratio:1,index:1.9,decay:1.7,level:.16,notes:makeNotes({2:7,5:2,7:9,10:7,14:3})};
  g.voices[3]={...g.voices[3],decay:.7,level:.14,notes:makeNotes({0:0,8:0,14:2})};
 }
 if(kind==='techstep'||kind==='liquid'){
  const dark=kind==='techstep';
  g.swing=dark?.10:.15;
  g.voices[0]={...g.voices[0],root:36,level:.48,notes:makeNotes(dark?{0:0,3:0,6:3,8:0,10:6,14:3}:{0:0,4:0,8:3,11:5,14:3}),timbre:{...timbreDefaults[dark?'reese':'sub']},adsr:{enabled:true,attack:.01,decay:.08,sustain:.72,hold:.13,release:.12}};
  g.voices[1]={...g.voices[1],root:48,level:.25,chord:dark?'sus2':'minor',timbre:{...timbreDefaults.analog,cutoff:dark?1250:2200},notes:makeNotes({0:0,8:3}),adsr:{enabled:true,attack:.2,decay:.28,sustain:.68,hold:.7,release:.9}};
  g.voices[2]={...g.voices[2],root:60,level:.16,ratio:1.5,index:3.2,timbre:{...timbreDefaults[dark?'metal':'analog'],cutoff:dark?1700:2700},notes:makeNotes({3:7,7:6,11:10,15:3}),adsr:{enabled:true,attack:.012,decay:.08,sustain:.32,hold:.06,release:.22}};
  g.voices[3]={...g.voices[3],notes:makeNotes({0:0,4:1,6:0,8:2,10:0,12:1,14:2}),level:.55,decay:.24,kit:{style:dark?'industrial':'break',hats:true,ghosts:true,punch:dark?.72:.45,hatLevel:.3}};
 }
 if(kind==='empty')g.voices.forEach(v=>v.notes=makeNotes({}));
 return g;
}
export function parseGroove(raw:string|null):Groove|null{
 try{const g=JSON.parse(raw??'null');if(g&&Number.isFinite(g.bpm)&&g.bpm>=50&&g.bpm<=180&&Number.isInteger(g.bars)&&g.bars>=1&&g.bars<=8&&g.voices?.length===4&&g.voices.every((v:GrooveVoice,i:number)=>v.kind===['bass','pad','lead','drum'][i]&&v.notes?.length===16&&v.notes.every(n=>Number.isInteger(n)&&n>=-1&&n<=(i===3?2:11))&&[v.root,v.ratio,v.index,v.decay,v.level,v.pan].every(Number.isFinite)&&v.root>=24&&v.root<=84&&v.ratio>=.25&&v.ratio<=8&&v.index>=0&&v.index<=12&&v.decay>=.05&&v.decay<=4&&v.level>=0&&v.level<=1&&Math.abs(v.pan)<=1))return {...g,keepTail:g.keepTail===true,swing:Math.max(0,Math.min(.4,Number.isFinite(g.swing)?g.swing:0)),voices:g.voices.map((v:GrooveVoice)=>({...v,adsr:normalizeAdsr(v.adsr,v.kind),timbre:normalizeTimbre(v.timbre),kit:normalizeKit(v.kit)}))};}catch{}
 return null;
}
export function loadGroove():Groove{try{return parseGroove(localStorage.getItem(grooveKey))??groovePreset('rituel')}catch{return groovePreset('rituel')}}
// Original compact phase-modulation synthesizer, not FM-1 firmware.
export function renderGroove(g:Groove,only?:number):Blob {
 const rate=48000,step=60/g.bpm/4;
 const shapes=g.voices.map(v=>normalizeAdsr(v.adsr,v.kind));
 const timbres=g.voices.map(v=>normalizeTimbre(v.timbre)),kits=g.voices.map(v=>normalizeKit(v.kit));
 const at=(n:number)=>swingTime(step,n,g.swing??0);
 const lengths=g.voices.map((v,i)=>shapes[i].enabled?envelopeDuration(shapes[i]):v.decay);
 let duration=g.bars*16*step;
 if(g.keepTail){
  // Same duration for all exported stems; no phase misalignment in the project.
  for(let i=0;i<g.voices.length;i++)for(let n=0;n<16*g.bars;n++){
    const note=g.voices[i].notes[n%16];
    if(g.voices[i].kind==='drum'&&kits[i].style!=='basic'){
     for(const hit of breakHits(note,n,kits[i]))duration=Math.max(duration,at(n)+(hit.short?Math.min(.095,lengths[i]):lengths[i]));
    }else if(note>=0)duration=Math.max(duration,at(n)+lengths[i]);
  }
 }
 const frames=Math.round(duration*rate);
 const left=new Float32Array(frames),right=new Float32Array(frames);
 let rng=34211;const noise=()=>{rng=(Math.imul(rng,1664525)+1013904223)|0;return (rng>>>0)/2147483648-1};
 for(let lane=0;lane<g.voices.length;lane++){
  if(only!==undefined&&lane!==only)continue;
  const v=g.voices[lane],shape=shapes[lane],voiceLength=lengths[lane],timbre=timbres[lane],kit=kits[lane];const gl=Math.sqrt((1-v.pan)/2)*v.level,gr=Math.sqrt((1+v.pan)/2)*v.level;
  for(let n=0;n<16*g.bars;n++){
   const note=v.notes[n%16];const start=Math.round(at(n)*rate);
   if(v.kind==='drum'&&kit.style!=='basic'){
    for(const [h,hit] of breakHits(note,n,kit).entries()){
     const len=Math.min(frames-start,Math.ceil((hit.short?Math.min(.095,voiceLength):voiceLength)*rate));
     const sample=drumSampler(hit.note,rate,kit,3411+n*13+h*1207);
     for(let j=0;j<len;j++){
      const t=j/rate,fade=Math.min(1,(len-j)/96);
      const amp=shape.enabled&&!hit.short?envelopeValue(shape,t):1;
      const x=sample()*amp*fade*hit.velocity;
      left[start+j]+=x*gl;right[start+j]+=x*gr;
     }
    }
    continue;
   }
   if(note<0)continue;
   const length=Math.min(frames-start,Math.ceil(voiceLength*rate));
   const f=440*2**((v.root+note-69)/12);const w=2*Math.PI*f/rate;
   const intervals=v.kind==='pad'&&v.chord&&v.chord!=='single'?[1,2**((v.chord==='minor'?3:v.chord==='major'?4:2)/12),2**(7/12)]:[1];
   const advanced=v.kind!=='drum'&&timbre.mode!=='fm'?intervals.map(k=>textureSampler(timbre,f*k,rate,v.ratio,v.index)):null;
   let phase=0,prevNoise=0;
   for(let j=0;j<length;j++){
    const t=j/rate,progress=t/voiceLength;
    let x:number;
    if(v.kind==='drum'){
     const attack=shape.enabled?envelopeValue(shape,t):Math.min(1,t/.003),rel=shape.enabled?1:Math.exp(-7*progress);
     if(note===0){phase+=2*Math.PI*(44+105*Math.exp(-t*40))/rate;x=Math.sin(phase)*attack*rel;}
     else if(note===1){const z=noise();x=(.65*z+.35*Math.sin(2*Math.PI*180*t))*attack*rel;}
     else{const z=noise();x=(z-prevNoise)*.55*attack*(shape.enabled?1:Math.exp(-12*progress));prevNoise=z;}
    }else{
     const attack=shape.enabled?envelopeValue(shape,t):Math.min(1,t/(v.kind==='pad'?.08:.008)),release=shape.enabled?1:Math.exp(-4.3*progress)*Math.min(1,(1-progress)*8);
     const mod=v.index*Math.exp(-2.2*progress);
     x=0;
     if(advanced){for(const sample of advanced)x+=sample(progress);}else for(const interval of intervals){const phase=w*j*interval;
      let y=Math.sin(phase+mod*Math.sin(phase*v.ratio));
      if(v.kind==='pad')y=.67*y+.33*Math.sin(phase*1.005+mod*.8*Math.sin(phase*v.ratio*1.005));
      x+=y;
     }
     x*=attack*release/intervals.length;
    }
    const p=start+j;left[p]+=x*gl;right[p]+=x*gr;
   }
  }
 }
 const wav=new ArrayBuffer(44+frames*4),d=new DataView(wav);
 const tag=(i:number,s:string)=>{for(let k=0;k<s.length;k++)d.setUint8(i+k,s.charCodeAt(k))};
 tag(0,'RIFF');d.setUint32(4,wav.byteLength-8,true);tag(8,'WAVE');tag(12,'fmt ');d.setUint32(16,16,true);d.setUint16(20,1,true);d.setUint16(22,2,true);d.setUint32(24,rate,true);d.setUint32(28,rate*4,true);d.setUint16(32,4,true);d.setUint16(34,16,true);tag(36,'data');d.setUint32(40,frames*4,true);
 let peak=.85;for(let i=0;i<frames;i++)peak=Math.max(peak,Math.abs(left[i]),Math.abs(right[i]));const gain=.85/peak;
 for(let i=0;i<frames;i++){const fade=Math.min(1,i/96,(frames-1-i)/240);d.setInt16(44+4*i,Math.round(left[i]*gain*fade*32767),true);d.setInt16(46+4*i,Math.round(right[i]*gain*fade*32767),true);}
 return new Blob([wav],{type:'audio/wav'});
}
