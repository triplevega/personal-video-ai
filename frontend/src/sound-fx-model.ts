export type Modulation='none'|'chorus'|'flanger'|'phaser';
export type TrackFX={enabled:boolean;low_db:number;mid_db:number;high_db:number;drive:number;compress:number;comp_threshold:number;comp_ratio:number;comp_attack:number;comp_release:number;crush:number;bits:number;downsample:number;modulation:Modulation;mod_amount:number;mod_rate:number;delay_mix:number;delay_ms:number;feedback:number};
export const defaultFx:TrackFX={enabled:true,low_db:0,mid_db:0,high_db:0,drive:0,compress:0,comp_threshold:-18,comp_ratio:4,comp_attack:8,comp_release:120,crush:0,bits:10,downsample:2,modulation:'none',mod_amount:.25,mod_rate:.5,delay_mix:0,delay_ms:174,feedback:.35};
export const limits={low_db:[-12,12],mid_db:[-12,12],high_db:[-12,12],drive:[0,1],compress:[0,1],comp_threshold:[-40,0],comp_ratio:[1,12],comp_attack:[.1,100],comp_release:[20,1000],crush:[0,1],bits:[4,16],downsample:[1,12],mod_amount:[0,1],mod_rate:[.1,2],delay_mix:[0,1],delay_ms:[30,1000],feedback:[0,.8]} as const;
export type NumericFX=keyof typeof limits;
export function normalizeFx(raw:unknown):TrackFX{
 const r=(raw&&typeof raw==='object'?raw:{}) as Partial<TrackFX>,o={...defaultFx};
 for(const k of Object.keys(limits) as NumericFX[]){const v=r[k];if(typeof v==='number'&&Number.isFinite(v)){const [lo,hi]=limits[k];o[k]=Math.max(lo,Math.min(hi,v));}}
 o.bits=Math.round(o.bits);o.downsample=Math.round(o.downsample);
 o.enabled=r.enabled!==false;
 if(r.modulation==='chorus'||r.modulation==='flanger'||r.modulation==='phaser')o.modulation=r.modulation;
 return o;
}
export function delayTaps(fx:TrackFX){return Array.from({length:4},(_,i)=>fx.delay_mix*.8*fx.feedback**i).filter(x=>x>=.001)}
export function fxTail(raw:TrackFX|undefined){if(!raw)return 0;const f=normalizeFx(raw);if(!f.enabled)return 0;return (f.modulation!=='none'&&f.mod_amount>0?.08:0)+f.delay_ms*delayTaps(f).length/1000}
export function fxActive(raw:TrackFX|undefined){if(!raw)return false;const f=normalizeFx(raw);return f.enabled&&!!(f.low_db||f.mid_db||f.high_db||f.drive||f.compress||f.crush||(f.modulation!=='none'&&f.mod_amount)||delayTaps(f).length)}
export const fxPresets:Record<string,Partial<TrackFX>>={
 'Break percutant':{low_db:3,mid_db:1.5,high_db:2,drive:.14,compress:.68,comp_threshold:-18,comp_ratio:4,comp_attack:10,comp_release:80},
 'Reese saturée':{low_db:2,mid_db:3,high_db:-2,drive:.42,compress:.36,comp_threshold:-16,comp_ratio:3,modulation:'flanger',mod_amount:.18,mod_rate:.4},
 'Stab métallique':{mid_db:2,drive:.25,modulation:'flanger',mod_amount:.48,mod_rate:.8,delay_mix:.24,feedback:.36,crush:.12,bits:10},
 'Nappe large':{low_db:-2,high_db:-1,modulation:'chorus',mod_amount:.38,mod_rate:.26,delay_mix:.20,delay_ms:349,feedback:.45},
 'Écho spatial':{low_db:-3,high_db:-2,modulation:'phaser',mod_amount:.24,mod_rate:.35,delay_mix:.44,delay_ms:349,feedback:.6},
 'Voix radio':{low_db:-7,mid_db:5,high_db:-6,drive:.12,compress:.35,crush:.16,bits:11,downsample:2,delay_mix:.1},
 'Grain numérique':{high_db:-1,drive:.12,crush:.55,bits:8,downsample:4}
};
