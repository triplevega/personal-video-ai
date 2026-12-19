import { useEffect, useRef, useState } from 'react';
import { strToU8, zipSync } from 'fflate';
import { Icon } from './icons';
import { formats,limits,projectError } from './lora-project';
import type { Draft } from './lora-project';
import './kandinsky-training.css';

export type TrainedKandinsky={id:string;label:string;token:string};
type Config={configured:boolean;trainer:string;snapshot:string;dit:string};
type Phase='preflight'|'latents'|'captions'|'training'|'validation';
type Job={id:string;name:string;token:string;profile:string;steps:number;phase:Phase;status:string;message?:string;log?:string;published?:TrainedKandinsky};
const url='/api/kandinsky/training';
const blank:Config={configured:false,trainer:'',snapshot:'',dit:''};
const phases:Record<Phase,string>={preflight:'Vérification du GPU',latents:'Préparation des photos',captions:'Préparation des légendes',training:'Entraînement du LoRA',validation:'Vérification des poids'};
const statuses:Record<string,string>={queued:'Préparation',running:'En cours',completed:'LoRA prêt',failed:'Échec',cancelled:'Arrêté',stopping:'Arrêt demandé',interrupted:'Suivi interrompu'};
const activeJob=(job?:Job)=>!!job&&['queued','running','stopping'].includes(job.status);
const configGuide='https://github.com/triplevega/personal-video-ai/blob/v-studio-ii-direction/docs/entrainer-kandinsky.md';
async function request<T>(path:string,init?:RequestInit):Promise<T>{
  const response=await fetch(url+path,init), data=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(typeof data.detail==='string'?data.detail:'L’atelier local ne répond pas ou refuse ces réglages.');
  return data as T;
}
async function archive(draft:Draft){
  const issue=projectError(draft,4);
  if(issue)throw Error(issue);
  const files:Record<string,Uint8Array>={};
  if(draft.refs.length>limits.count || draft.refs.reduce((n,r)=>n+r.file.size,0)>limits.total)throw Error('Le jeu d’images dépasse la taille maximale.');
  for(const [index,ref] of draft.refs.entries()){
    if(!formats[ref.file.type]||!ref.file.size||ref.file.size>limits.file)throw Error('Une image dépasse la limite ou a un format non pris en charge.');
    const name='ref-'+String(index+1).padStart(3,'0');
    files[name+'.'+formats[ref.file.type]]=new Uint8Array(await ref.file.arrayBuffer());
    files[name+'.txt']=strToU8(ref.caption.trim());
  }
  return new Blob([new Uint8Array(zipSync(files,{level:0}))],{type:'application/zip'});
}
export function KandinskyTraining({draft,onUse}:{draft:Draft;onUse:(entry:TrainedKandinsky)=>void}){
  const [config,setConfig]=useState<Config>(blank);
  const [job,setJob]=useState<Job>();
  const [history,setHistory]=useState<Job[]>([]);
  const [showConfig,setShowConfig]=useState(false);
  const [profile,setProfile]=useState<'smoke'|'project'>('smoke');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [warning,setWarning]=useState('');
  const [notice,setNotice]=useState('');
  const running=activeJob(job);
  const lock=useRef(false);
  const reason=projectError(draft,4);
  const smokeDone=job?.profile==='smoke'&&job.status==='completed'||history.some(j=>j.profile==='smoke'&&j.status==='completed');
  useEffect(()=>{
    let live=true;
    void request<Config>('/setup').then(data=>{if(live)setConfig({...blank,...data});}).catch(e=>{if(live)setError(e.message);});
    void request<Job[]>('/jobs').then(rows=>{if(live){setHistory(rows);setJob(rows[0]);}}).catch(e=>{if(live)setError(e.message);});
    return ()=>{live=false;};
  },[]);
  useEffect(()=>{
    if(!job?.id)return;
    const id=job.id;
    let live=true;
    let timer:ReturnType<typeof setTimeout>;
    async function poll(){
      try{
        const next=await request<Job>('/jobs/'+id);
        if(!live)return;
        setJob(next);setWarning('');
        if(activeJob(next))timer=setTimeout(()=>void poll(),1800);
        else setHistory(rows=>[next,...rows.filter(j=>j.id!==id)]);
      }catch(e){if(live){setWarning('Suivi temporairement indisponible. N’arrête pas le serveur pour relancer.');timer=setTimeout(()=>void poll(),4000);}}
    }
    void poll();
    return ()=>{live=false;clearTimeout(timer);};
  },[job?.id]);
  async function act(run:()=>Promise<void>){
    if(lock.current)return;
    lock.current=true;setBusy(true);setError('');setNotice('');
    try{await run();}
    catch(e){setError(e instanceof Error?e.message:'Impossible de terminer cette action.');}
    finally{lock.current=false;setBusy(false);}
  }
  async function save(){
    const data=await request<Config>('/setup',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({trainer:config.trainer,snapshot:config.snapshot,dit:config.dit})});
    setConfig(data);setShowConfig(false);setNotice('Chemins enregistrés. Ferme ComfyUI avant de lancer le test pour libérer la mémoire.');
  }
  async function start(){
    if(reason||!config.configured||running)return;
    const payload=await archive(draft);
    const query=new URLSearchParams({name:draft.name.trim(),token:draft.token.trim(),profile});
    const result=await request<Job>('/jobs?'+query,{method:'POST',headers:{'Content-Type':'application/zip'},body:payload});
    setJob(result);
  }
  async function stop(){
    if(!job)return;
    await request('/jobs/'+job.id+'/stop',{method:'POST'});
    setJob({...job,status:'stopping'});
  }
  async function use(){
    if(job?.status!=='completed')return;
    const item=await request<TrainedKandinsky>('/jobs/'+job.id+'/publish',{method:'POST'});
    setJob({...job,published:item});onUse(item);
  }
  return <section className="k-train" aria-label="Entraîner pour Kandinsky">
    <div className="k-train-title"><span className="section-icon"><Icon name="spark" size={18}/></span><div><h3>Entraîner pour Kandinsky</h3><p className="field-note">Local · Lite Base INT8 · expérimental</p></div></div>
    <p className="field-note">v studio réutilise les photos et légendes de ce projet. L’entraînement vise Lite Base, pas Lite Distill. Aucun fichier ne part en ligne.</p>
    <button className="quiet" type="button" aria-expanded={showConfig} onClick={()=>setShowConfig(!showConfig)} disabled={running}>{config.configured?'Réglages du moteur':'Configurer le moteur (une fois)'}</button>
    {showConfig&&<div className="k-train-fields">
      <p className="field-note"><a href={configGuide} target="_blank" rel="noreferrer">Guide d’installation Musubi et Kandinsky Lite</a>. Cette préparation est nécessaire la première fois.</p>
      <label className="lora-field"><span>Dossier Musubi</span><input value={config.trainer} maxLength={512} onChange={e=>setConfig({...config,trainer:e.target.value})} placeholder="C:\\IA\\musubi-tuner" /></label>
      <label className="lora-field"><span>Dossier des composants Kandinsky Lite</span><input value={config.snapshot} maxLength={512} onChange={e=>setConfig({...config,snapshot:e.target.value})} placeholder="C:\\IA\\kandinsky-lite" /></label>
      <label className="lora-field"><span>Chemin du modèle Lite Base INT8 (facultatif si ComfyUI ouvert)</span><input value={config.dit} maxLength={640} onChange={e=>setConfig({...config,dit:e.target.value})} placeholder="Détection automatique dans ComfyUI" /></label>
      <button className="quiet" type="button" disabled={busy||!config.trainer.trim()||!config.snapshot.trim()} onClick={()=>void act(save)}>Vérifier et enregistrer</button>
    </div>}
    <div className="k-train-fields">
      <label className="lora-field"><span>Profil Kandinsky</span><select value={profile} disabled={running||busy} onChange={e=>setProfile(e.target.value==='project'?'project':'smoke')}>
        <option value="smoke">Test GPU · 3 étapes · 256 px</option>
        <option value="project" disabled={!smokeDone}>Projet · 200 étapes · 384 px</option>
      </select></label>
      <p className="field-note">Le test vérifie que le calcul démarre, pas la qualité du visage. Ferme ComfyUI avant l’entraînement. Garde le serveur v studio ouvert.</p>
      {reason&&<p className="field-note">{reason}</p>}
      <div className="k-train-buttons">
        <button className="quiet" type="button" disabled={!config.configured||!!reason||running||busy} onClick={()=>void act(start)}>{busy?'Action en cours…':'Lancer l’entraînement'}</button>
        {running&&<button className="quiet" type="button" disabled={busy||job?.status==='stopping'} onClick={()=>void act(stop)}>Arrêter l’entraînement</button>}
      </div>
    </div>
    {history.length>1&&<label className="lora-field"><span>Entraînements récents</span><select value={job?.id??''} disabled={running||busy} onChange={e=>setJob(history.find(j=>j.id===e.target.value))}>
      {job&&!history.some(j=>j.id===job.id)&&<option value={job.id}>{job.name}</option>}
      {history.map(j=><option key={j.id} value={j.id}>{j.name} · {statuses[j.status]}</option>)}
    </select></label>}
    {job&&<div className="k-train-fields">
      <p role="status"><strong>{statuses[job.status]??job.status}</strong> · {phases[job.phase]} · {job.name}</p>
      {job.status==='running'&&<progress max={5} value={Object.keys(phases).indexOf(job.phase)+1} aria-label="Étape du parcours d’entraînement"/>}
      {job.message&&<p className={job.status==='failed'?'form-error':'field-note'}>{job.message}</p>}
      {job.log&&<details><summary>Journal local</summary><pre>{job.log}</pre></details>}
      {job.status==='completed'&&<div className="k-train-buttons">
        <a className="quiet" href={url+'/jobs/'+job.id+'/weights'} download>Télécharger les poids</a>
        <button className="quiet" type="button" disabled={busy} onClick={()=>void act(use)}>Utiliser dans Réalisation</button>
      </div>}
      {job.status==='completed'&&<p className="field-note">Rouvre ComfyUI pour utiliser ce LoRA dans un plan. Le plan actif passera à Kandinsky Lite Base, sans lancer de rendu.</p>}
    </div>}
    {error&&<p className="form-error" role="alert">{error}</p>}
    {notice&&<p className="lora-message" role="status">{notice}</p>}
    {warning&&<p className="field-note" role="status">{warning}</p>}
  </section>;
}
