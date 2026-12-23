import {normalizeFx,fxTail,type TrackFX} from './sound-fx-model';
export type Room='none'|'room'|'hall'|'cathedral'|'studio'|'plate'|'tunnel'|'warehouse'|'darkhall'|'cavern';
export type SoundTrack={id:string;audio_id:string;title:string;duration:number;start:number;in_point:number;out_point:number;level:number;pan:number;pitch:number;room:Room;wet:number;lowcut:number;highcut:number;fade_in:number;fade_out:number;mute:boolean;loop?:boolean;fx?:TrackFX};
export type AudioAsset={id:string;title:string;duration:number};
export type SoundExport=AudioAsset&{fingerprint:string};
export type SoundProject={id:string;name:string;tracks:SoundTrack[];master:number;duration:number;last?:SoundExport};
export const soundKey='v-studio:sound-projects:1';
export const reverbTimes:Record<Room,number>={none:0,room:.9,hall:2.8,cathedral:6,studio:.35,plate:1.7,tunnel:2.4,warehouse:3.4,darkhall:4.4,cavern:7.2};
export const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));
export function makeTrack(a:AudioAsset, start=0):SoundTrack{return {id:crypto.randomUUID(),audio_id:a.id,title:a.title,duration:a.duration,start,in_point:0,out_point:Math.min(a.duration,300-start),level:.8,pan:0,pitch:0,room:'none',wet:.25,lowcut:20,highcut:20000,fade_in:0,fade_out:0,mute:false,loop:false}}
export function makeProject(name='Nouvelle bande-son'):SoundProject{return {id:crypto.randomUUID(),name,tracks:[],master:.8,duration:40}}
export function choir(s:SoundTrack):SoundTrack[]{
  const center={...s,room:'cathedral' as const,wet:.35,level:.72};
  return [center,{...center,id:crypto.randomUUID(),title:s.title+' · gauche',start:clamp(s.start+.035,0,300),pan:-.35,pitch:-.5,level:.18},{...center,id:crypto.randomUUID(),title:s.title+' · droite',start:clamp(s.start+.055,0,300),pan:.35,pitch:.4,level:.18}];
}
export function mixPayload(p:SoundProject){
  return {title:p.name,duration:p.duration,master:p.master,tracks:p.tracks.map(({audio_id,start,in_point,out_point,level,pan,pitch,room,wet,lowcut,highcut,fade_in,fade_out,mute,loop,fx})=>({audio_id,start,in_point,out_point,level,pan,pitch,room,wet,lowcut,highcut,fade_in,fade_out,mute,...(loop===true?{loop:true}:{}),...(fx?{fx:normalizeFx(fx)}:{})}))};
}
export function trackEnd(t:SoundTrack,duration:number){return t.loop===true?Math.max(t.start,duration):t.start+t.out_point-t.in_point}
export function naturalDuration(p:SoundProject){
 return clamp(Math.ceil(Math.max(1,...p.tracks.map(t=>t.loop===true?Math.max(p.duration,t.start+t.out_point-t.in_point):t.start+t.out_point-t.in_point+(t.wet>0?(reverbTimes[t.room]??0):0)+fxTail(t.fx)))*100)/100,1,300)
}
