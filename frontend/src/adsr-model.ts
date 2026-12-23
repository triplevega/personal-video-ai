export type Adsr={enabled:boolean;attack:number;decay:number;sustain:number;hold:number;release:number};
export const ADSR_LIMITS={attack:[.005,2],decay:[.005,1.5],sustain:[0,1],hold:[0,2],release:[.005,3]} as const;
export type Shape='nappe'|'impact'|'pluck'|'swell';
export const adsrPresets:Record<Shape,Omit<Adsr,'enabled'>>={
 nappe:{attack:.65,decay:.45,sustain:.72,hold:1.6,release:1.8},
 impact:{attack:.005,decay:.11,sustain:.08,hold:.03,release:.12},
 pluck:{attack:.012,decay:.25,sustain:.25,hold:.15,release:.4},
 swell:{attack:2,decay:.3,sustain:.85,hold:1.1,release:2.4}
};
const clamp=(v:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,v));
export function envelopeDefaults(kind:string):Adsr{
 return {enabled:false,...adsrPresets[kind==='pad'?'nappe':kind==='drum'?'impact':'pluck']};
}
export function normalizeAdsr(raw:unknown,kind:string):Adsr{
 const defaults=envelopeDefaults(kind);
 if(!raw||typeof raw!=='object')return defaults;
 const a=raw as Partial<Adsr>;
 const n=(key:keyof typeof ADSR_LIMITS)=>{const [lo,hi]=ADSR_LIMITS[key];const v=a[key];return typeof v==='number'&&Number.isFinite(v)?clamp(v,lo,hi):defaults[key];};
 return {enabled:a.enabled===true,attack:n('attack'),decay:n('decay'),sustain:n('sustain'),hold:n('hold'),release:n('release')};
}
export function envelopeDuration(e:Adsr){return e.attack+e.decay+e.hold+e.release;}
export function envelopePoints(e:Adsr):[number,number][]{
 return [[0,0],[e.attack,1],[e.attack+e.decay,e.sustain],[e.attack+e.decay+e.hold,e.sustain],[envelopeDuration(e),0]];
}
export function envelopeValue(e:Adsr,t:number):number{
 if(t<0)return 0;
 if(t<e.attack)return t/e.attack;
 t-=e.attack;
 if(t<e.decay)return 1+(e.sustain-1)*t/e.decay;
 t-=e.decay;
 if(t<e.hold)return e.sustain;
 t-=e.hold;
 if(t<e.release)return e.sustain*(1-t/e.release);
 return 0;
}
