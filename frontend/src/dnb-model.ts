/** Original local DSP: detuned oscillators, resonant low-pass and synthetic drum hits.
 *  No recording, sample pack, artist preset or external plug-in is used. */
export type TimbreMode='fm'|'reese'|'sub'|'analog'|'metal';
export type Timbre={mode:TimbreMode;detune:number;cutoff:number;resonance:number;drive:number;sub:number;motion:number;lfo:number};
export type DrumKit={style:'basic'|'break'|'industrial';hats:boolean;ghosts:boolean;punch:number;hatLevel:number};
export const timbreNames:Record<TimbreMode,string>={fm:'FM classique',reese:'Reese bass',sub:'Sub profond',analog:'Nappe analogique',metal:'FM métallique filtrée'};
export const timbreDefaults:Record<TimbreMode,Timbre>={
 fm:{mode:'fm',detune:12,cutoff:1600,resonance:.25,drive:.15,sub:0,motion:0,lfo:1},
 reese:{mode:'reese',detune:22,cutoff:950,resonance:.4,drive:.46,sub:.45,motion:.35,lfo:1.6},
 sub:{mode:'sub',detune:0,cutoff:350,resonance:.1,drive:.12,sub:.25,motion:0,lfo:1},
 analog:{mode:'analog',detune:14,cutoff:2200,resonance:.22,drive:.08,sub:.08,motion:.25,lfo:.38},
 metal:{mode:'metal',detune:6,cutoff:2400,resonance:.55,drive:.3,sub:.12,motion:.5,lfo:2.1}
};
export const timbreLimits={detune:[0,50],cutoff:[80,10000],resonance:[0,.9],drive:[0,1],sub:[0,1],motion:[0,1],lfo:[.1,10]} as const;
const bound=(n:number,lo:number,hi:number)=>Math.min(hi,Math.max(lo,n));
export function normalizeTimbre(raw:unknown):Timbre{
 const r=(raw&&typeof raw==='object'?raw:{}) as Partial<Timbre>;
 const mode=r.mode&&Object.hasOwn(timbreDefaults,r.mode)?r.mode:'fm';
 const defaults=timbreDefaults[mode];
 const n=(k:keyof typeof timbreLimits)=>{const [lo,hi]=timbreLimits[k],v=r[k];return typeof v==='number'&&Number.isFinite(v)?bound(v,lo,hi):defaults[k]};
 return {mode,detune:n('detune'),cutoff:n('cutoff'),resonance:n('resonance'),drive:n('drive'),sub:n('sub'),motion:n('motion'),lfo:n('lfo')};
}
export function normalizeKit(raw:unknown):DrumKit{
 const r=(raw&&typeof raw==='object'?raw:{}) as Partial<DrumKit>;
 return {style:r.style==='break'||r.style==='industrial'?r.style:'basic',hats:r.hats===true,ghosts:r.ghosts===true,punch:typeof r.punch==='number'&&Number.isFinite(r.punch)?bound(r.punch,0,1):.55,hatLevel:typeof r.hatLevel==='number'&&Number.isFinite(r.hatLevel)?bound(r.hatLevel,0,1):.3};
}
export function swingTime(step:number,index:number,swing:number){return index*step+(index%2)*step*bound(Number.isFinite(swing)?swing:0,0,.4)}
function blep(t:number,dt:number){
 if(t<dt){const x=t/dt;return x+x-x*x-1}
 if(t>1-dt){const x=(t-1)/dt;return x*x+x+x+1}
 return 0;
}
function saw(phase:number,increment:number){return 2*phase-1-blep(phase,increment)}
const tau=2*Math.PI;
function lowpass(rate:number,resonance:number){
 let a1=1,a2=0,a3=0,ic1=0,ic2=0;
 const k=2-1.85*resonance;
 return {
  setCutoff(hz:number){const g=Math.tan(Math.PI*bound(hz,40,rate*.44)/rate);a1=1/(1+g*(g+k));a2=g*a1;a3=g*a2;},
  sample(v:number){const v3=v-ic2,v1=a1*ic1+a2*v3,v2=ic2+a2*ic1+a3*v3;ic1=2*v1-ic1;ic2=2*v2-ic2;return v2}
 };
}
/** A stateful voice sampler. One instance for each note, not a shared global filter. */
export function textureSampler(t:Timbre,freq:number,rate:number,ratio:number,index:number){
 const d=t.mode==='reese'||t.mode==='analog'?2**(t.detune/1200):1,d1=bound(freq/d/rate,.000001,.45),d2=bound(freq*d/rate,.000001,.45),sf=bound(freq/2/rate,.000001,.25);
 let p1=0,p2=.19,pSub=0,n=0;
 const filter=lowpass(rate,t.resonance);
 const drive=1+11*t.drive,scale=1/Math.tanh(drive);
 filter.setCutoff(t.cutoff);
 return (progress:number)=>{
  const time=n/rate;
  if((n&15)===0)filter.setCutoff(t.cutoff*2**(2.6*t.motion*Math.sin(tau*t.lfo*time)));
  const sine=Math.sin(tau*p1),sub=Math.sin(tau*pSub);
  let x=0;
  if(t.mode==='reese')x=.52*(saw(p1,d1)+saw(p2,d2));
  else if(t.mode==='sub')x=.85*sine+.15*Math.sin(2*tau*p1);
  else if(t.mode==='analog')x=.34*saw(p1,d1)+.34*saw(p2,d2)+.32*sine;
  else x=Math.sin(tau*p1+index*Math.exp(-2*progress)*Math.sin(tau*time*freq*ratio));
  // Drive the harmonics, then keep the deepest octave clean and centred.
  const colored=filter.sample(Math.tanh(x*drive)*scale);
  const out=colored*(1-.45*t.sub)+sub*.62*t.sub;
  p1=(p1+d1)%1;p2=(p2+d2)%1;pSub=(pSub+sf)%1;n++;
  return out;
 }
}
export type Hit={note:number;velocity:number;short:boolean};
export function breakHits(note:number,stepIndex:number,kit:DrumKit):Hit[]{
 const hits:Hit[]=[];
 if(note>=0)hits.push({note,velocity:note===2?(stepIndex%4===0?.85:.65):1,short:false});
 if(kit.style!=='basic'&&kit.hats&&note!==2&&stepIndex%2===0)hits.push({note:2,velocity:kit.hatLevel*(stepIndex%4===0?.85:.6),short:true});
 if(kit.style!=='basic'&&kit.ghosts&&note!==1&&[3,7,11,15].includes(stepIndex%16))hits.push({note:1,velocity:.22,short:true});
 return hits;
}
/** Synthesized kick, snare and metallic hat, with independent transient/noise layers. */
export function drumSampler(note:number,rate:number,kit:DrumKit,seed:number){
 let phase=0,n=0,random=(seed|0)||1,lp=0,slow=0,hp=0;
 const industrial=kit.style==='industrial';
 const punch=kit.punch;
 return ()=>{
  const t=n++/rate;
  random=(Math.imul(random,1664525)+1013904223)|0;
  const noise=(random>>>0)/2147483648-1;
  lp+=.36*(noise-lp);slow+=.035*(noise-slow);hp=noise-lp;
  const attack=Math.min(1,t/.0015);
  if(note===0){
   phase+=tau*(46+(110+80*punch)*Math.exp(-t*(38+24*punch)))/rate;
   const body=Math.sin(phase)*Math.exp(-t*(11+7*punch));
   const click=hp*Math.exp(-t*180)*(.12+.25*punch);
   return Math.tanh((body+click)*(1.1+punch))*attack;
  }
  if(note===1){
   const body=(.44*Math.sin(tau*176*t)+.18*Math.sin(tau*325*t))*Math.exp(-t*43);
   const crack=(lp-slow)*Math.exp(-t*15)*1.5+hp*Math.exp(-t*70)*.6;
   const metal=industrial?.16*Math.sin(tau*554*t)*Math.sin(tau*913*t)*Math.exp(-t*10):0;
   return Math.tanh((body+crack+metal)*(1.2+punch))*attack;
  }
  const metals=(Math.sign(Math.sin(tau*3107*t))+Math.sign(Math.sin(tau*4481*t))+Math.sign(Math.sin(tau*5639*t)))/3;
  return (.66*hp+.34*metals)*Math.exp(-t*(industrial?23:43))*attack*.74;
 }
}
