import {WanGPStatus,wangpSizes} from '../wangp-controls';
import { useEffect, useId, useState } from 'react';
import { Icon } from '../icons';
import { allowedSeconds, angles, framings, lenses, lights, moves, palettes } from './project';
import type { Asset, Film, Scene, Shot } from './project';

export function useImage(file?:File) {
  const [url,set]=useState('');
  useEffect(()=>{
    if(!file){set('');return;}
    const source=URL.createObjectURL(file);set(source);
    return ()=>URL.revokeObjectURL(source);
  },[file]);
  return file?url:'';
}
export const sampleUrl=(sample?:number)=>sample?'/director/plan-0'+sample+'.svg':'';
export function Picture({file,sample,className}:{file?:File;sample?:number;className?:string}){
  const url=useImage(file)||sampleUrl(sample);
  return url?<img className={className} src={url} alt=""/>:<div className={'d-blank '+(className||'')}><Icon name="image" size={32}/></div>;
}
export function Choices({label,value,options,onChange}:{label:string;value:string|number;options:readonly (string|number|{value:string;label:string})[];onChange:(value:string)=>void}){
  const id=useId();
  return <label className="d-field"><span id={id}>{label}</span><select aria-labelledby={id} value={value} onChange={event=>onChange(event.target.value)}>{options.map(option=>{
    const v=typeof option==='object'?option.value:option;
    return <option key={v} value={v}>{typeof option==='object'?option.label:option}</option>;
  })}</select></label>;
}
export function Keyframe({label,id,assets,onChange,onImport}:{label:string;id?:string;assets:Asset[];onChange:(id?:string)=>void;onImport:(file:File)=>void}){
  const file=assets.find(a=>a.id===id)?.image;
  return <section className="d-key">
    <Picture file={file}/>
    <div><Choices label={label} value={id||''} options={[{value:'',label:'Aucune image'},...assets.filter(a=>a.image).map(a=>({value:a.id,label:a.name}))]} onChange={v=>onChange(v||undefined)}/>
    <label className="d-upload">Importer une image<input aria-label={'Importer '+label.toLowerCase()} type="file" accept="image/png,image/jpeg,image/webp" onChange={event=>{const file=event.target.files?.[0];event.target.value='';if(file)onImport(file);}}/></label></div>
  </section>;
}
export function Direction({shot,change}:{shot:Shot;change:(patch:Partial<Shot>)=>void}){
  return <>
    <div className="d-fields">
      <Choices label="Cadrage" value={shot.framing} options={framings} onChange={v=>change({framing:v})}/>
      <Choices label="Angle" value={shot.angle} options={angles} onChange={v=>change({angle:v})}/>
      <Choices label="Focale" value={shot.lens} options={lenses.map(v=>({value:String(v),label:v+' mm'}))} onChange={v=>change({lens:Number(v)})}/>
      <Choices label="Ouverture" value={shot.aperture} options={['f/1.8','f/2.8','f/4','f/5.6','f/8','f/11']} onChange={v=>change({aperture:v})}/>
    </div>
    <Choices label="Mouvement" value={shot.move} options={moves} onChange={v=>change({move:v})}/>
    <Choices label="Lumière" value={shot.light} options={lights} onChange={v=>change({light:v})}/>
    <p className="d-hint">Ces indications enrichissent le prompt. Elles ne pilotent pas une caméra 3D ni une optique physique.</p>
  </>;
}
export function RenderSettings({shot,change}:{shot:Shot;change:(patch:Partial<Shot>)=>void}){
  return <>
    <Choices label="Moteur vidéo" value={shot.engine} options={[{value:'wan',label:'Wan 2.2 · 5B'},{value:'wan_rapid',label:'Wan 2.2 Rapid I2V · GGUF local'},{value:'wangp',label:'WanGP · LTX-2.5 Distilled'},...(shot.engine==='kandinsky'?[{value:'kandinsky',label:'Kandinsky 6 · ancien plan'}]:[]),{value:'runway',label:'Runway · en ligne'}]} onChange={v=>change({engine:v==='wangp'?'wangp':v==='runway'?'runway':v==='kandinsky'?'kandinsky':v==='wan_rapid'?'wan_rapid':'wan'})}/>
    <div className="d-fields">
      <Choices label="Format" value={shot.format} options={[{value:'landscape',label:'Paysage'},{value:'portrait',label:'Portrait'},{value:'square',label:'Carré'}]} onChange={v=>change({format:v as Shot['format']})}/>
      <Choices label="Durée" value={shot.seconds} options={allowedSeconds(shot.engine,shot.quality).map(v=>({value:String(v),label:'≈ '+v+' s'}))} onChange={v=>change({seconds:Number(v) as Shot['seconds']})}/>
    </div>
    {shot.engine!=='runway'&&<Choices label="Qualité" value={shot.quality} options={[{value:'fast',label:'Rapide'},{value:'detailed',label:'Détaillée'},...(shot.engine==='wan_rapid'?[]:[{value:'maximum',label:'HD expérimental'}])]} onChange={v=>change({quality:v as Shot['quality']})}/>}
    {shot.engine==='wangp'&&<><WanGPStatus/><p className="d-hint">Budget : {wangpSizes[shot.quality][shot.format]} px · son inclus</p><label className="d-field"><span>Graine WanGP (facultative)</span><input type="number" min={0} max={4294967295} value={shot.wangpSeed??''} onChange={e=>change({wangpSeed:e.target.value})}/></label></>}
    {shot.engine==='kandinsky'&&<Choices label="Variante Kandinsky" value={shot.kandinskyVariant??'distill'} options={[{value:'distill',label:'Lite Distill INT8 · rapide'},{value:'base',label:'Lite Base INT8 · entraînement'}]} onChange={v=>change({kandinskyVariant:v==='base'?'base':'distill',kandinskyLora:undefined,kandinskyLoraStrength:undefined,kandinskyLoraToken:undefined})}/>}
    {shot.engine==='kandinsky'&&<label className="d-check"><input type="checkbox" checked={shot.withAudio} onChange={e=>change({withAudio:e.target.checked})}/> Générer le son (décodeur audio requis)</label>}
    {shot.end&&shot.engine!=='runway'&&shot.engine!=='wangp'&&<p className="d-hint">{shot.engine==='wan'?'Deux images : le nœud de première/dernière image Wan doit être installé dans ComfyUI.':(shot.engine==='wan_rapid'?'Wan Rapid':'Kandinsky')+' ne prend pas d’image de fin. Retire-la ou passe sur Wan 5B.'}</p>}
  </>;
}
export function World({film,scene,patchFilm,patchScene}:{film:Film;scene:Scene;patchFilm:(v:Partial<Film>)=>void;patchScene:(v:Partial<Scene>)=>void}){
  return <>
    <label className="d-field"><span>Titre du film</span><input value={film.title} maxLength={70} onChange={e=>patchFilm({title:e.target.value})}/></label>
    <label className="d-field"><span>Direction artistique du film</span><textarea rows={3} value={film.style} maxLength={500} onChange={e=>patchFilm({style:e.target.value})}/></label>
    <Choices label="Palette du film" value={film.palette} options={palettes} onChange={v=>patchFilm({palette:v})}/>
    <label className="d-field"><span>Titre de la scène</span><input value={scene.title} maxLength={70} onChange={e=>patchScene({title:e.target.value})}/></label>
    <label className="d-field"><span>Intention de la scène</span><textarea rows={3} value={scene.intent} maxLength={500} onChange={e=>patchScene({intent:e.target.value})}/></label>
  </>;
}
