import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons';
import { angleCaption, angles, castingPrompt, newCastCode, readCast } from './casting-profile';
import type { Angle, Cast } from './casting-profile';
import './realistic-casting.css';

type Portrait = { id:string; angle:Angle; master:string };
type Props = {
  savedCode?:string; savedMaster?:string; locked:boolean; existing: Set<string>;
  onAdd:(cast:Cast, portrait:Portrait, file:File, caption:string)=>boolean;
};
const GUIDE = 'https://docs.comfy.org/tutorials/flux/flux-2-klein#flux-2-klein-4b-model-downloads';
function imageUrl(id:string) { return `/api/casting/jobs/${encodeURIComponent(id)}/image`; }

export function RealisticCasting({ savedCode, savedMaster, locked, existing, onAdd }: Props) {
  const [open,setOpen]=useState(false);
  const [cast,setCast]=useState(()=>readCast(savedCode ?? newCastCode())!);
  const [code,setCode]=useState(cast.code);
  const [angle,setAngle]=useState<Angle>('master');
  const [master,setMaster]=useState(savedMaster ?? '');
  const [portrait,setPortrait]=useState<Portrait|null>(savedMaster?{id:savedMaster,angle:'master',master:savedMaster}:null);
  const [job,setJob]=useState<Portrait|null>(null);
  const [pending,setPending]=useState(false);
  const [adding,setAdding]=useState(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const drawing=useRef(false);
  const busy=pending || !!job || adding;
  const canAdd = !locked || savedCode===cast.code && savedMaster===master;

  function reset(value:Cast) {
    setCast(value); setCode(value.code); setMaster(''); setPortrait(null); setAngle('master'); setError(''); setMessage('');
  }
  function replay() {
    const value=readCast(code);
    if(!value) { setError('Code non reconnu. Essaie cast-27fa9301.'); return; }
    if(value.code===cast.code) { setCode(value.code);setError('');return; }
    reset(value);
  }

  useEffect(()=>{
    if(!job) return;
    let active=true;
    const controller=new AbortController();
    let timer:ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const response=await fetch(`/api/casting/jobs/${encodeURIComponent(job!.id)}`,{signal:controller.signal});
        const data=await response.json();
        if(!active) return;
        if(!response.ok || data.status==='failed') {
          setError(typeof data.detail==='string'?data.detail:'Le portrait n’a pas pu être calculé.');
          setJob(null); return;
        }
        if(data.status==='ready') {
          setPortrait(job); setJob(null);
          setMessage(job!.angle==='master'?'Vérifie le visage puis valide-le comme portrait maître.':'Compare cette vue avec le portrait maître. Garde-la seulement si le visage correspond.');
          return;
        }
        timer=setTimeout(()=>void poll(),2200);
      } catch {
        if(active) {
          setError('ComfyUI ne répond pas. Vérifie le moteur puis relance le calcul.');
          setJob(null);
        }
      }
    }
    void poll();
    return ()=>{active=false;controller.abort();clearTimeout(timer);};
  },[job]);

  async function generate() {
    if(busy || drawing.current || (angle!=='master' && !master)) return;
    drawing.current=true; setPending(true); setError(''); setMessage('');
    try {
      const response=await fetch('/api/casting/generate',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({prompt:castingPrompt(cast,angle),seed:crypto.getRandomValues(new Uint32Array(1))[0],reference_job:angle==='master'?null:master})});
      const data=await response.json();
      if(!response.ok || typeof data.job_id!=='string') throw new Error(typeof data.detail==='string'?data.detail:'ComfyUI n’a pas pu lancer le portrait.');
      setJob({id:data.job_id,angle,master:angle==='master'?data.job_id:master});
      setMessage('Calcul local dans ComfyUI…');
    } catch (issue) {setError(issue instanceof Error && issue.name!=='SyntaxError'?issue.message:'Impossible de joindre le studio local.');}
    finally {setPending(false);drawing.current=false;}
  }

  async function accept() {
    if(!portrait || portrait.master!==master || !canAdd || busy || existing.has(portrait.id)) return;
    setAdding(true);setError('');setMessage('');
    try {
      const response=await fetch(imageUrl(portrait.id));
      if(!response.ok) throw new Error('Le PNG n’est plus disponible dans ComfyUI.');
      const png=await response.blob();
      if(png.type!=='image/png') throw new Error('Le fichier renvoyé n’est pas un PNG.');
      const added=onAdd(cast,portrait,new File([png],`${cast.code}-${portrait.angle}-${portrait.id.slice(0,8)}.png`,{type:'image/png'}),angleCaption(portrait.angle));
      if(!added) throw new Error('Cette vue ne peut pas être ajoutée : autre personnage ou limite d’images atteinte.');
      setMessage('Vue ajoutée aux images d’entraînement.');
    } catch(issue) {setError(issue instanceof Error?issue.message:'Impossible d’ajouter la référence.');}
    finally {setAdding(false);}
  }

  return <section className="casting-tool" aria-labelledby="casting-heading">
    <div className="concept-intro"><span className="concept-icon"><Icon name="image" size={19}/></span><div><h3 id="casting-heading">Casting réaliste</h3><p>Un adulte fictif, dans un quotidien où quelque chose cloche.</p></div>
      <button className="quiet" type="button" aria-expanded={open} aria-controls="casting-body" onClick={()=>setOpen(!open)}>{open?'Replier':'Ouvrir le casting'} <Icon name="chevron" size={14}/></button>
    </div>
    <div className="casting-body" id="casting-body" hidden={!open}>
      <div className="casting-id">
        <div><p className="eyebrow">PERSONNAGE FICTIF · {cast.age} ANS</p><h4>{cast.name}</h4>
          <p>{cast.job}. Dans l’histoire, {cast.name} {cast.incident}.</p><p><strong>Repères visuels :</strong> {cast.look}.</p>
        </div>
        <div className="casting-controls"><label htmlFor="cast-code">Code du casting</label><div><input id="cast-code" value={code} maxLength={13} spellCheck={false} autoCapitalize="off" disabled={busy} onChange={event=>setCode(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();replay();}}}/>
          <button className="quiet" type="button" disabled={busy} onClick={replay}>Rejouer</button></div><button className="quiet" type="button" disabled={busy} onClick={()=>reset(readCast(newCastCode())!)}><Icon name="refresh" size={15}/> Nouveau casting</button>
        </div>
      </div>
      <details className="concept-prompts"><summary>Installer le moteur photo local : FLUX.2 Klein 4B</summary>
        <p>Dans un ComfyUI à jour, installe <strong>flux-2-klein-4b-fp8.safetensors</strong>, <strong>qwen_3_4b.safetensors</strong> et <strong>flux2-vae.safetensors</strong>. Environ 12 Go de fichiers à télécharger une fois. <a href={GUIDE} target="_blank" rel="noreferrer">Fichiers et dossiers dans la doc ComfyUI</a>.</p>
        <p>Le calcul se fait sur ton PC. Aucun modèle n’est téléchargé automatiquement, et Wan 2.2 reste le moteur vidéo.</p>
      </details>
      <div className="casting-scenes">
        <div className="casting-preview">
          {portrait ? <img src={imageUrl(portrait.id)} alt={`${cast.name} · ${portrait.angle==='master'?'portrait maître':angles[portrait.angle]}`} onError={()=>setError('Impossible d’afficher le portrait. Vérifie que le PNG existe encore dans ComfyUI.')}/>
            : <div><Icon name="image" size={26}/><p>Aucun portrait généré</p></div>}
        </div>
        <div className="casting-flow">
          <div className="casting-step"><span>01</span><div><strong>Choisis un portrait maître</strong><p>Visage de face, lumière douce et fond neutre. Ce portrait servira de référence à toutes les autres vues.</p></div></div>
          <div className="lora-field"><label htmlFor="cast-angle">Vue à générer</label><div className="select-wrap"><select id="cast-angle" disabled={busy} value={angle} onChange={event=>setAngle(event.target.value as Angle)}>
            <option value="master">Portrait de face</option>
            {Object.entries(angles).map(([key,label])=><option disabled={!master} key={key} value={key}>{label}</option>)}
          </select><Icon name="chevron" size={14}/></div></div>
          <button className="primary" type="button" disabled={busy} onClick={()=>void generate()}><Icon name="spark" size={16}/>{busy&&!adding?'Calcul en cours…': angle==='master'?'Générer le portrait':'Générer cette vue'}</button>
          {portrait?.angle==='master' && portrait.id!==master && <button className="quiet" type="button" disabled={busy || (locked && savedMaster!==portrait.id)} onClick={()=>{
            setMaster(portrait.id);setAngle('threeQuarter');setMessage('Portrait maître validé. Toutes les variantes repartiront de ce visage.');
          }}><Icon name="check" size={16}/> Valider comme portrait maître</button>}
          <div className="casting-step"><span>02</span><div><strong>Vérifie avant d’ajouter</strong><p>Compare les yeux, le nez et la mâchoire. Si le visage a changé, ne garde pas l’image. Vise une dizaine de bonnes références variées, pas dix copies du même portrait.</p></div></div>
          {portrait?.master===master && <button className="quiet" type="button" disabled={busy || !canAdd || existing.has(portrait.id)} onClick={()=>void accept()}>
            <Icon name={existing.has(portrait.id)?'check':'arrow'} size={15}/>{existing.has(portrait.id)?'Vue déjà ajoutée':'Ajouter aux images du LoRA'}
          </button>}
          {locked && !canAdd && <p className="field-note">Ce projet a déjà d’autres références. Démarre un nouveau projet pour ne pas mélanger deux visages.</p>}
        </div>
      </div>
      <details className="concept-prompts"><summary>Afficher le texte envoyé au moteur local</summary><p>{castingPrompt(cast,angle)}</p></details>
      {message && <p className="lora-message" role="status">{message}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </div>
  </section>;
}
