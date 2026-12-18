import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons';
import './minimax.css';

type Model='MiniMax-H3'|'MiniMax-H3-Lite';
type Resolution='480P'|'768P'|'2K';
type Ratio='16:9'|'1:1'|'9:16';
type JobStatus='submitting'|'queued'|'running'|'failed'|'unknown'|'archived'|'cancelled'|'expired';
type Job={id:string;model:Model;prompt:string;duration:number;resolution:Resolution;ratio:string;created_at:string;
  status:JobStatus;note?:string;remote_id?:string;video_url?:string};
type Frame={name:string;data:string};
const KEY_URL='https://platform.minimax.io/user-center/basic-information/interface-key';
const PRICES='https://platform.minimax.io/docs/pricing/overview#video';
const CONSOLE='https://platform.minimax.io/';
const STATUS:Record<JobStatus,string>={submitting:'Envoi non confirmé',queued:'En attente',running:'Rendu en cours',
  failed:'Refusé ou échoué',unknown:'Envoi non confirmé',archived:'MP4 archivé',cancelled:'Annulé côté MiniMax',expired:'Expiré'};
const response=async(r:Response)=>{
  const data=await r.json().catch(()=>({}));
  if(!r.ok)throw Error(typeof data.detail==='string'?data.detail:'Impossible de joindre le studio.');
  return data;
};

async function prepareFrame(file:File):Promise<Frame>{
  if(!['image/jpeg','image/webp','image/png'].includes(file.type)||file.size<=0||file.size>10_000_000)
    throw Error('Choisis un JPEG, PNG ou WebP de moins de 10 Mo.');
  const bitmap=await createImageBitmap(file).catch(()=>{throw Error('Cette image ne peut pas être ouverte.');});
  try{
    const w=bitmap.width,h=bitmap.height,a=w/h;
    if(Math.min(w,h)<256||a<.4||a>2.5)throw Error('Pour MiniMax, choisis une image d’au moins 256 × 256 pixels, ni trop large ni trop étroite.');
    const ratio=Math.min(1,1536/Math.max(w,h)), canvas=document.createElement('canvas');
    canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);
    const ctx=canvas.getContext('2d',{alpha:false});
    if(!ctx)throw Error('Le navigateur ne peut pas préparer cette image.');
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    const data=canvas.toDataURL('image/jpeg',.84);
    if(!data.startsWith('data:image/jpeg;base64,')||data.length>2_650_000)throw Error('L’image préparée est trop lourde.');
    return {name:file.name,data};
  }finally{bitmap.close();}
}

export function MiniMaxPanel({active,wanImage,prompt,onPrompt,onArchived}:{
  active:boolean;wanImage:File|null;prompt:string;onPrompt:(value:string)=>void;onArchived:(id:string)=>void;
}){
  const [key,setKey]=useState('');
  const [model,setModel]=useState<Model>('MiniMax-H3-Lite');
  const [resolution,setResolution]=useState<Resolution>('480P');
  const [duration,setDuration]=useState(4);
  const [ratio,setRatio]=useState<Ratio>('16:9');
  const [audio,setAudio]=useState(true);
  const [frame,setFrame]=useState<Frame|null>(null);
  const [lastFrame,setLastFrame]=useState<Frame|null>(null);
  const [busy,setBusy]=useState('');
  const [confirm,setConfirm]=useState(false);
  const [error,setError]=useState('');
  const [note,setNote]=useState('');
  const [jobs,setJobs]=useState<Job[]>([]);
  const locked=useRef(false);
  const flight=useRef<AbortController|null>(null);
  const confirmButton=useRef<HTMLButtonElement>(null);

  useEffect(()=>{
    if(!active){
      setConfirm(false);
      flight.current?.abort();
      return;
    }
    const ctrl=new AbortController();
    fetch('/api/minimax/tasks',{signal:ctrl.signal,cache:'no-store'}).then(response).then(data=>{
      if(!ctrl.signal.aborted&&Array.isArray(data))setJobs(data);
    }).catch(()=>{if(!ctrl.signal.aborted)setError('Impossible de lire la liste locale de tes tâches MiniMax.');});
    return ()=>ctrl.abort();
  },[active]);
  useEffect(()=>()=>flight.current?.abort(),[]);
  useEffect(()=>{if(confirm)confirmButton.current?.focus();},[confirm]);
  // Use same-tab memory only; never put the password into localStorage, history or a URL.
  const keyReady=/^[A-Za-z0-9._~-]{12,512}$/.test(key.trim());

  function updateJob(job:Job){setJobs(old=>[job,...old.filter(j=>j.id!==job.id)].slice(0,50));}
  function done(job:Job){
    updateJob(job);
    if(job.status==='archived'){setNote('MP4 récupéré : il est dans la bibliothèque et disponible dans Montage.');onArchived(job.id);}
    else if(job.status==='queued'||job.status==='running')setNote('Tâche enregistrée. Clique sur Actualiser et récupérer le MP4 quand le rendu a eu le temps de finir.');
    else if(job.note)setError(job.note);
  }
  async function pick(file?:File|null, isEnd=false){
    if(!file||locked.current||(isEnd&&!frame))return;
    locked.current=true;setBusy('Préparation de l’image…');setError('');setNote('');setConfirm(false);
    try{(isEnd?setLastFrame:setFrame)(await prepareFrame(file));}
    catch(e){setError(e instanceof Error?e.message:'Image invalide.');}
    finally{locked.current=false;setBusy('');}
  }
  async function submit(){
    if(!active||!confirm||locked.current||!keyReady||!prompt.trim())return;
    locked.current=true;setConfirm(false);setBusy('Envoi à MiniMax…');setError('');setNote('');
    const body={job_id:crypto.randomUUID(),model,resolution,duration,ratio,audio,prompt:prompt.trim(),first_frame:frame?.data,last_frame:lastFrame?.data,confirmed:true};
    const ctrl=new AbortController();flight.current=ctrl;
    try{
      const data=await fetch('/api/minimax/tasks',{method:'POST',signal:ctrl.signal,headers:{
        'Content-Type':'application/json','X-VStudio-MiniMax-Key':key.trim(),
      },body:JSON.stringify(body)}).then(response);
      if(!ctrl.signal.aborted)done(data);
    }catch(e){if(!ctrl.signal.aborted)setError(e instanceof TypeError?'L’envoi n’a pas été confirmé. Vérifie la console MiniMax avant de relancer.':e instanceof Error?e.message:'Erreur MiniMax.');}
    finally{flight.current=null;locked.current=false;setBusy('');}
  }
  async function sync(id:string){
    if(!active||locked.current||!keyReady)return;
    locked.current=true;setBusy('Vérification et récupération…');setError('');setNote('');
    const ctrl=new AbortController();flight.current=ctrl;
    try{
      const data=await fetch('/api/minimax/tasks/'+encodeURIComponent(id)+'/sync',{method:'POST',signal:ctrl.signal,
        headers:{'X-VStudio-MiniMax-Key':key.trim()}}).then(response);
      if(!ctrl.signal.aborted)done(data);
    }catch(e){if(!ctrl.signal.aborted)setError(e instanceof Error?e.message:'Impossible de suivre le rendu.');}
    finally{flight.current=null;locked.current=false;setBusy('');}
  }

  return <aside className="panel inspector minimax-panel" aria-labelledby="minimax-title" hidden={!active}>
    <div className="panel-head"><div className="section-icon"><Icon name="video" size={20}/></div>
      <div><h2 id="minimax-title">MiniMax H3 en ligne</h2><p>Option payante · Connexion Internet requise</p></div></div>
    <div className="form-content">
      <p className="minimax-warning">MiniMax reçoit le prompt et uniquement les images jointes ici. Aucune génération ni actualisation n’est lancée en arrière-plan.</p>
      <div className="field">
        <label htmlFor="minimax-key">Clé API MiniMax · paiement à l’usage</label>
        <input id="minimax-key" type="password" value={key} maxLength={512} onChange={e=>{setConfirm(false);setKey(e.target.value);}}
          autoComplete="new-password" spellCheck={false} autoCapitalize="off" disabled={!!busy}/>
        <p className="field-note"><a href={KEY_URL} target="_blank" rel="noopener noreferrer">Obtenir une clé API</a> · elle n’est ni sauvegardée ni envoyée dans le chat.</p>
        {key&&<button type="button" className="quiet" disabled={!!busy} onClick={()=>{setKey('');setConfirm(false);}}>Effacer la clé de cet onglet</button>}
      </div>
      <div className="field">
        <label htmlFor="minimax-prompt">Description du plan MiniMax</label>
        <textarea id="minimax-prompt" value={prompt} maxLength={4000} disabled={!!busy} onChange={e=>{setConfirm(false);onPrompt(e.target.value);}}
          placeholder="Décris le sujet, le mouvement, la caméra et, si tu veux, l’ambiance sonore."/>
        <p className="field-note">La description est partagée avec Wan pour comparer le même plan. Elle n’est pas envoyée en changeant de moteur.</p>
      </div>
      <div className="field">
        <label htmlFor="minimax-frame">Première image MiniMax · facultative</label>
        <input id="minimax-frame" type="file" accept="image/png,image/jpeg,image/webp" disabled={!!busy} onChange={e=>{
          const file=e.target.files?.[0];e.target.value='';void pick(file);
        }}/>
        {wanImage&&!frame&&<button type="button" className="quiet" disabled={!!busy} onClick={()=>void pick(wanImage)}>Joindre l’image du mode Wan</button>}
        {frame&&<div className="minimax-frame"><img src={frame.data} alt="Première image jointe à MiniMax"/><span>{frame.name}</span>
          <button type="button" className="quiet" disabled={!!busy} onClick={()=>{setFrame(null);setLastFrame(null);setConfirm(false);}}>Retirer l’image MiniMax</button></div>}
      </div>
      {frame&&<div className="field">
        <label htmlFor="minimax-last-frame">Image de fin MiniMax · facultative</label>
        <input id="minimax-last-frame" type="file" accept="image/png,image/jpeg,image/webp" disabled={!!busy} onChange={e=>{
          const file=e.target.files?.[0];e.target.value='';void pick(file,true);
        }}/>
        {lastFrame&&<div className="minimax-frame"><img src={lastFrame.data} alt="Image de fin jointe à MiniMax"/><span>{lastFrame.name}</span>
          <button type="button" className="quiet" disabled={!!busy} onClick={()=>{setLastFrame(null);setConfirm(false);}}>Retirer l’image de fin MiniMax</button></div>}
        <p className="field-note">Pour une transition plus cohérente, choisis deux images cadrées au même format.</p>
      </div>}
      <div className="select-grid">
        <div className="field"><label htmlFor="minimax-model">Modèle en ligne</label><select id="minimax-model" value={model} disabled={!!busy}
          onChange={e=>{setConfirm(false);const value=e.target.value as Model;setModel(value);setResolution(value==='MiniMax-H3'?'768P':'480P');}}>
          <option value="MiniMax-H3-Lite">H3 Lite · essai</option><option value="MiniMax-H3">H3 · qualité</option>
        </select></div>
        <div className="field"><label htmlFor="minimax-resolution">Résolution</label><select id="minimax-resolution" disabled={!!busy} value={resolution}
          onChange={e=>{setConfirm(false);setResolution(e.target.value as Resolution);}}>
          {model==='MiniMax-H3-Lite'&&<option value="480P">480p</option>}<option value="768P">768p</option>{model==='MiniMax-H3'&&<option value="2K">2K</option>}
        </select></div>
        <div className="field"><label htmlFor="minimax-duration">Durée</label><select id="minimax-duration" disabled={!!busy} value={duration}
          onChange={e=>{setConfirm(false);setDuration(Number(e.target.value));}}>{Array.from({length:12},(_,i)=><option key={i+4} value={i+4}>{i+4} secondes</option>)}</select></div>
        <div className="field"><label htmlFor="minimax-ratio">Format</label><select id="minimax-ratio" disabled={!!busy||!!frame} value={frame?'adaptive':ratio}
          onChange={e=>{setConfirm(false);setRatio(e.target.value as Ratio);}}>{frame&&<option value="adaptive">Selon l’image</option>}
          <option value="16:9">Paysage</option><option value="1:1">Carré</option><option value="9:16">Portrait</option></select></div>
      </div>
      <label className="minimax-check"><input type="checkbox" checked={audio} disabled={!!busy} onChange={e=>{setConfirm(false);setAudio(e.target.checked);}}/> Générer le son avec la vidéo</label>
      <p className="field-note"><a href={PRICES} target="_blank" rel="noopener noreferrer">Vérifier le tarif officiel MiniMax</a></p>
      {!confirm?<button type="button" className="primary" disabled={!keyReady||!prompt.trim()||!!busy} onClick={()=>{setError('');setNote('');setConfirm(true);}}>
        Préparer l’envoi à MiniMax</button>:<div className="minimax-confirm" role="group" aria-label="Confirmer l’envoi à MiniMax">
        <strong>{model.replace('MiniMax-','')} · {duration} s · {resolution} · {audio?'avec son':'sans son'}</strong>
        <p>Envoi à MiniMax du prompt{frame?<> et de l’image de départ « {frame.name} »{lastFrame?<> et de l’image de fin « {lastFrame.name} »</>:null}</>:' seulement (aucune image)'}. Le fournisseur peut facturer ce rendu.</p>
        <div className="stage-actions"><button type="button" className="quiet" onClick={()=>setConfirm(false)}>Annuler</button>
          <button type="button" className="primary" ref={confirmButton} onClick={()=>void submit()}>Confirmer l’envoi payant</button></div>
      </div>}
      {busy&&<p role="status">{busy}</p>}
      {error&&<p className="form-error" role="alert">{error}</p>}
      {note&&<p className="field-note" role="status">{note}</p>}
    </div>
    {!!jobs.length&&<div className="form-content minimax-jobs">
      <h3>Tâches MiniMax</h3>
      <p className="field-note">Actualise une tâche existante sans repayer un nouveau rendu. Changer de moteur n’annule pas une tâche déjà soumise chez MiniMax.</p>
      {jobs.map(job=><article key={job.id} className="minimax-job">
        <strong>{job.prompt.slice(0,120)}</strong>
        <small>{STATUS[job.status]??'À vérifier'} · {job.duration} s · {job.resolution}</small>
        {(job.status==='queued'||job.status==='running')&&<button type="button" className="quiet" disabled={!!busy||!keyReady}
          onClick={()=>void sync(job.id)}>Actualiser et récupérer le MP4</button>}
        {job.status==='archived'&&<button type="button" className="quiet" onClick={()=>onArchived(job.id)}>Ouvrir le MP4 archivé</button>}
        {job.note&&<small>{job.note}</small>}
        {['submitting','unknown'].includes(job.status)&&<a href={CONSOLE} target="_blank" rel="noopener noreferrer">Vérifier dans la console MiniMax</a>}
      </article>)}
    </div>}
  </aside>;
}
