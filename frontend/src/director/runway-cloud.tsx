import { useState } from 'react';
import config from '../../../config/runway-render.json';
import { Choices } from './panels';
import { allowedSeconds, compilePrompt, uid } from './project';
import type { Film, Scene, Shot, Take } from './project';
import { json } from './engine';

export const runwayModel=(shot:Shot)=>shot.runwayModel||'gen4.5';
export const runwayResolution=(shot:Shot)=>runwayModel(shot)==='gen4.5'?'720p':shot.runwayResolution||'720p';
export const modelLabel=(shot:Shot)=>runwayModel(shot)==='gen4.5'?'Runway Gen-4.5':'Seedance 2.6 via Runway';
export const runwayLabels={wangp:'WanGP · LTX-2.5',wan:'Wan 2.2 5B',wan_rapid:'Wan 2.2 Rapid I2V',kandinsky:'Kandinsky 6 Lite Distill',runway:'Runway'} as const;
export type Credentials={configured:boolean;memory_only:boolean};
export type Quote={prompt:string;model:string;label:string;resolution:string;video_format:Shot['format'];duration_seconds:Shot['seconds'];
  audio:boolean;first?:File;last?:File;confirmed_credits:number;request_id:string};
export function creditEstimate(shot:Shot){
  const rate=runwayModel(shot)==='gen4.5'?config.rates['gen4.5']['720p']:config.rates.seedance2_6[runwayResolution(shot)];
  return rate*shot.seconds;
}
export function makeQuote(film:Film,scene:Scene,shot:Shot):Quote{
  const model=runwayModel(shot);
  const prompt=compilePrompt(film,scene,shot);
  if(!shot.action.trim())throw new Error('Décris l’action du plan.');
  if(!allowedSeconds('runway',shot.quality).includes(shot.seconds))throw new Error('Choisis une durée Runway autorisée.');
  if(prompt.length>(model==='gen4.5'?1000:4000))throw new Error(model==='gen4.5'?'Le prompt dépasse 1 000 caractères. Raccourcis-le ou choisis Seedance 2.6.':'Raccourcis le prompt à 4 000 caractères.');
  if(shot.end && (!shot.start||model==='gen4.5'))throw new Error('Pour utiliser une image de fin, choisis Seedance 2.6 et ajoute aussi l’image de départ.');
  if(!shot.start&&model==='gen4.5'&&shot.format==='square')throw new Error('Gen-4.5 sans image prend Paysage ou Portrait.');
  const find=(id?:string)=>{
    if(!id)return undefined;
    const file=film.assets.find(a=>a.id===id)?.image;
    if(!file)throw new Error('Cette image clé n’est plus disponible.');
    if(!['image/png','image/jpeg'].includes(file.type)||file.size>config.maxImageBytes||!file.size)throw new Error('Pour Runway, choisis un PNG ou JPEG de 3,3 Mo maximum par image.');
    return file;
  };
  return {prompt,model,label:modelLabel(shot),resolution:runwayResolution(shot),video_format:shot.format,duration_seconds:shot.seconds,
    audio:model==='seedance2_6'&&shot.withAudio,first:find(shot.start),last:find(shot.end),confirmed_credits:creditEstimate(shot),request_id:uid()};
}
async function dataUri(file:File|undefined,model:string){
  if(!file)return undefined;
  const bitmap=await createImageBitmap(file);
  const ratio=bitmap.width/bitmap.height;
  const bounds=model==='gen4.5'?[.5,2]:[.4,2.5];
  const size=Math.min(bitmap.width,bitmap.height);bitmap.close();
  if(size<300||ratio<bounds[0]||ratio>bounds[1])throw new Error('Pour Runway, utilise une image d’au moins 300 px par côté, dans des proportions compatibles.');
  return await new Promise<string>((resolve,reject)=>{
    const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(new Error('Image clé illisible.'));
    reader.readAsDataURL(file);
  });
}
export async function renderRunway(quote:Quote):Promise<Take>{
  const {first,last,label:_,...info}=quote;
  const body={...info,first:await dataUri(first,info.model),last:await dataUri(last,info.model)};
  const result=await json<{prompt_id:string}>('/api/runway/generate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).catch(error=>{
    if(error instanceof TypeError)throw new Error('Envoi non confirmé. Vérifie l’historique Runway Dev avant de relancer : des crédits ont pu être consommés.');
    throw error;
  });
  if(!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(result.prompt_id))throw new Error('Runway n’a pas confirmé le numéro de rendu. Vérifie son historique avant de relancer.');
  return {id:result.prompt_id,phase:'queued',created:Date.now(),engine:'runway',prompt:quote.prompt,modelLabel:quote.label};
}
export function RunwaySettings({shot,change,credentials,update,onError}:{shot:Shot;change:(patch:Partial<Shot>)=>void;credentials:Credentials;update:(value:Credentials)=>void;onError:(message:string)=>void}){
  const [key,setKey]=useState('');
  const [busy,setBusy]=useState(false);
  async function submit(remove=false){
    if(busy)return;
    setBusy(true);onError('');
    try{
      const data=await json<Credentials>('/api/runway/session',{method:remove?'DELETE':'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(remove?{}:{key:key.trim()})});
      setKey('');update(data);
    }catch(error){onError(error instanceof Error?error.message:'Clé Runway indisponible.');}
    finally{setBusy(false);}
  }
  return <>
    <p className="d-cloud-tag">EN LIGNE · CRÉDITS RUNWAY DEV</p>
    <p className="d-hint">Le compte d’abonnement Runway ne fournit pas ces crédits API. <a className="d-link" href="https://dev.runwayml.com/" target="_blank" rel="noreferrer">Ouvrir Runway Dev ↗</a></p>
    {credentials.configured?<p className="d-hint">Clé présente dans le serveur local.{credentials.memory_only&&<> <button type="button" disabled={busy} onClick={()=>void submit(true)}>Retirer</button></>}</p>:<div className="d-key-form">
      <label className="d-field"><span>Clé API Runway Dev</span><input type="password" autoComplete="off" maxLength={512} value={key} onChange={event=>setKey(event.target.value)} placeholder="Colle-la ici, pas dans le chat"/></label>
      <button type="button" disabled={busy||key.trim().length<8} onClick={()=>void submit()}>Utiliser pour cette session</button>
    </div>}
    <Choices label="Modèle Runway" value={runwayModel(shot)} options={[{value:'gen4.5',label:'Gen-4.5'},{value:'seedance2_6',label:'Seedance 2.6'}]} onChange={v=>change({runwayModel:v==='seedance2_6'?'seedance2_6':'gen4.5'})}/>
    <Choices label="Résolution Runway" value={runwayResolution(shot)} options={runwayModel(shot)==='gen4.5'?['720p']:['720p','1080p']} onChange={v=>change({runwayResolution:v==='1080p'?'1080p':'720p'})}/>
    {runwayModel(shot)==='seedance2_6'&&<label className="d-check"><input type="checkbox" checked={shot.withAudio} onChange={e=>change({withAudio:e.target.checked})}/> Générer le son</label>}
    <p className="d-hint">Estimation pour une prise : <strong>{creditEstimate(shot)} crédits API</strong>. Aucun envoi sans confirmation.</p>
  </>;
}
export function RunwayConfirm({quote,onConfirm,onCancel}:{quote:Quote;onConfirm:()=>void;onCancel:()=>void}){
  const images=[quote.first?.name,quote.last?.name].filter(Boolean).join(', ');
  return <section className="d-confirm" role="dialog" aria-modal="false" aria-labelledby="d-cloud-confirm">
    <strong id="d-cloud-confirm">Autoriser ce rendu en ligne ?</strong>
    <p>{quote.label} · {quote.resolution} · {quote.duration_seconds} s · {quote.confirmed_credits} crédits API estimés.</p>
    <p>Runway recevra le prompt et {images?'les images suivantes : '+images:'aucune image'}. Les crédits web ne sont pas utilisés.</p>
    <details><summary>Relire le prompt à envoyer</summary><pre>{quote.prompt}</pre></details>
    <div className="d-row"><button type="button" onClick={onCancel} autoFocus>Annuler</button><button type="button" className="d-primary" onClick={onConfirm}>Confirmer l’envoi payant</button></div>
  </section>;
}
