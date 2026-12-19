import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons';
import { angleCaption, angleLabel, castingPrompt, differentCast, isProfile, newCastCode, photoSeries, readCast } from './casting-profile';
import type { Angle, Cast } from './casting-profile';
import './realistic-casting.css';

type Portrait = { id:string; angle:Angle; master:string; retryProfile?:boolean };
type Props = {
  savedCode?:string; savedMaster?:string; locked:boolean; existing: Set<string>; acceptedNames:string[];
  launch:{code:string}|null;
  onAdd:(cast:Cast, portrait:Portrait, file:File, caption:string)=>boolean;
};
const GUIDE = 'https://docs.comfy.org/tutorials/flux/flux-2-klein#flux-2-klein-4b-model-downloads';
function imageUrl(id:string) { return `/api/casting/jobs/${encodeURIComponent(id)}/image`; }

export function RealisticCasting({ savedCode, savedMaster, locked, existing, acceptedNames, launch, onAdd }: Props) {
  const [open,setOpen]=useState(false);
  const [cast,setCast]=useState(()=>readCast(savedCode ?? newCastCode())!);
  const [code,setCode]=useState(cast.code);
  const [angle,setAngle]=useState<Angle>(savedMaster?'threeQuarter':'master');
  const [quality,setQuality]=useState<'photo'|'preview'>('photo');
  const [master,setMaster]=useState(savedMaster ?? '');
  const [portrait,setPortrait]=useState<Portrait|null>(savedMaster?{id:savedMaster,angle:'master',master:savedMaster}:null);
  const [job,setJob]=useState<Portrait|null>(null);
  const [pending,setPending]=useState(false);
  const [adding,setAdding]=useState(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const [checkedProfile,setCheckedProfile]=useState('');
  const drawing=useRef(false);
  const launchSeen=useRef<Props['launch']>(null);
  const heading=useRef<HTMLHeadingElement>(null);
  const busy=pending || !!job || adding;
  const canAdd = !locked || savedCode===cast.code && savedMaster===master;
  const redoingProfile=portrait && portrait.angle===angle && isProfile(angle);
  const retryProfile=Boolean(redoingProfile && !portrait?.retryProfile);
  const needsProfileCheck=Boolean(portrait && isProfile(portrait.angle) && checkedProfile!==portrait.id);
  const accepted=(view:Angle)=>canAdd && acceptedNames.some(name=>name.startsWith(`${cast.code}-${view}-`));
  const next=photoSeries.find(view=>!accepted(view) && view!==angle && view!=='master');

  function reset(value:Cast) {
    setCast(value); setCode(value.code); setMaster(''); setPortrait(null); setAngle('master'); setError(''); setMessage(''); setCheckedProfile('');
  }
  function replay() {
    const value=readCast(code);
    if(!value) { setError('Code non reconnu. Essaie cast-27fa9301.'); return; }
    if(value.code===cast.code) { setCode(value.code);setError('');return; }
    reset(value);
  }

  useEffect(()=>{
    if(!launch || launchSeen.current===launch) return;
    setOpen(true);
    requestAnimationFrame(()=>heading.current?.focus());
    if(busy) return;
    launchSeen.current=launch;
    const value=readCast(launch.code);
    if(value && value.code!==cast.code) reset(value);
  },[launch,busy,cast.code]);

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

  async function requestFrame(identity:Cast, view:Angle, reference:string, retry=false) {
    if(busy || drawing.current || (view!=='master' && !reference)) return;
    drawing.current=true; setPending(true); setError(''); setMessage('');
    try {
      const response=await fetch('/api/casting/generate',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({prompt:castingPrompt(identity,view,retry),quality,seed:crypto.getRandomValues(new Uint32Array(1))[0],reference_job:view==='master'?null:reference})});
      const data=await response.json();
      if(!response.ok || typeof data.job_id!=='string') throw new Error(typeof data.detail==='string'?data.detail:'ComfyUI n’a pas pu lancer le portrait.');
      setJob({id:data.job_id,angle:view,master:view==='master'?data.job_id:reference,retryProfile:retry});
      setMessage('Calcul local dans ComfyUI…');
    } catch (issue) {setError(issue instanceof Error && issue.name!=='SyntaxError'?issue.message:'Impossible de joindre le studio local.');}
    finally {setPending(false);drawing.current=false;}
  }

  function reroll() {
    if(busy || drawing.current) return;
    const identity=differentCast(cast);
    reset(identity);
    void requestFrame(identity,'master','');
  }

  function resumeDraft() {
    if(!savedCode || !savedMaster || busy) return;
    const saved=readCast(savedCode);
    if(!saved) return;
    reset(saved);setMaster(savedMaster);setPortrait({id:savedMaster,angle:'master',master:savedMaster});setAngle('threeQuarter');
  }

  async function accept() {
    if(!portrait || portrait.master!==master || !canAdd || needsProfileCheck || busy || existing.has(portrait.id)) return;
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
    <div className="concept-intro"><span className="concept-icon"><Icon name="image" size={19}/></span><div><h3 id="casting-heading" tabIndex={-1} ref={heading}>Personnage aléatoire · Photos réalistes</h3><p>Crée un visage fictif, puis prépare une série de 12 vues pour ton LoRA.</p></div>
      <button className="quiet" type="button" aria-expanded={open} aria-controls="casting-body" onClick={()=>setOpen(!open)}>{open?'Replier':'Ouvrir le casting photo'} <Icon name="chevron" size={14}/></button>
    </div>
    <div className="casting-body" id="casting-body" hidden={!open}>
      <div className="casting-id">
        <div><p className="eyebrow">PERSONNAGE FICTIF · {cast.age} ANS</p><h4>{cast.name}</h4>
          <p>{cast.job}. Dans l’histoire, {cast.name} {cast.incident}.</p><p><strong>Repères visuels :</strong> {cast.look}.</p><p><strong>Morphologie :</strong> {cast.face.join(', ')}.</p>
        </div>
        <div className="casting-controls"><label htmlFor="cast-code">Code du casting</label><div><input id="cast-code" value={code} maxLength={13} spellCheck={false} autoCapitalize="off" disabled={busy} onChange={event=>setCode(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();replay();}}}/>
          <button className="quiet" type="button" disabled={busy} onClick={replay}>Rejouer</button></div><button className="quiet" type="button" disabled={busy} onClick={reroll}><Icon name="refresh" size={15}/> Tirer un autre visage</button>
          <p>Un nouveau visage sans reprendre le portrait précédent. « Rejouer » ne recharge que la fiche.</p>
        </div>
      </div>
      <details className="concept-prompts"><summary>Installer le moteur photo local : FLUX.2 Klein 4B</summary>
        <p>Dans un ComfyUI à jour, installe <strong>flux-2-klein-4b-fp8.safetensors</strong>, <strong>qwen_3_4b.safetensors</strong> et <strong>flux2-vae.safetensors</strong>. Environ 12 Go de fichiers à télécharger une fois. <a href={GUIDE} target="_blank" rel="noreferrer">Fichiers et dossiers dans la doc ComfyUI</a>.</p>
        <p>Le calcul se fait sur ton PC. Aucun modèle n’est téléchargé automatiquement, et Wan 2.2 reste le moteur vidéo.</p>
      </details>
      <div className="casting-scenes">
        <div className={master && portrait && portrait.id!==master?'casting-photos compared':'casting-photos'}>
          {master && portrait && portrait.id!==master && <figure><div className="casting-preview"><img src={imageUrl(master)} alt={`${cast.name} · portrait maître`} onError={()=>setError('Le portrait maître n’est plus disponible dans ComfyUI.')}/></div><figcaption>Portrait maître</figcaption></figure>}
          <figure><div className="casting-preview">
            {portrait ? <img src={imageUrl(portrait.id)} alt={`${cast.name} · ${angleLabel(portrait.angle)}`} onError={()=>setError('Impossible d’afficher le portrait. Vérifie que le PNG existe encore dans ComfyUI.')}/>
              : <div><Icon name="image" size={26}/><p>Aucun portrait généré</p></div>}
          </div>{portrait && <figcaption>{portrait.id===master?'Portrait maître':angleLabel(portrait.angle)}</figcaption>}</figure>
        </div>
        <div className="casting-flow">
          <div className="casting-step"><span>01</span><div><strong>Choisis un portrait maître</strong><p>Visage de face, lumière douce et fond neutre. Ce portrait servira de référence à toutes les autres vues.</p></div></div>
          <div className="lora-field"><label htmlFor="cast-angle">Vue à générer</label><div className="select-wrap"><select id="cast-angle" disabled={busy} value={angle} onChange={event=>setAngle(event.target.value as Angle)}>
            {photoSeries.map(view=><option disabled={view!=='master'&&!master} key={view} value={view}>{accepted(view)?'✓ ':''}{angleLabel(view)}</option>)}
          </select><Icon name="chevron" size={14}/></div></div>
          <div className="lora-field"><label htmlFor="cast-quality">Qualité photo</label><div className="select-wrap"><select id="cast-quality" disabled={busy} value={quality} onChange={event=>setQuality(event.target.value==='preview'?'preview':'photo')}>
            <option value="photo">Photo détaillée · 768 × 1 024</option><option value="preview">Essai léger · 512 × 640</option>
          </select><Icon name="chevron" size={14}/></div></div>
          {isProfile(angle) && <p className="field-note">Profil à 90° : un seul œil visible. Le nez pointe vers {angle==='profile'?'la gauche':'la droite'} de l’image.</p>}
          <button className="primary" type="button" disabled={busy} onClick={()=>void requestFrame(cast,angle,master,retryProfile)}><Icon name="spark" size={16}/>{busy&&!adding?'Calcul en cours…': angle==='master'?'Générer le portrait':redoingProfile?'Refaire ce profil':'Générer cette vue'}</button>
          {portrait?.angle==='master' && portrait.id!==master && <button className="quiet" type="button" disabled={busy} onClick={()=>{
            setMaster(portrait.id);setAngle('threeQuarter');setMessage('Portrait maître validé. Toutes les variantes repartiront de ce visage.');
          }}><Icon name="check" size={16}/> Valider comme portrait maître</button>}
          <div className="casting-step"><span>02</span><div><strong>Vérifie avant d’ajouter</strong><p>Compare les yeux, le nez et la mâchoire. Si le visage a changé, ne garde pas l’image. Vise une dizaine de bonnes références variées, pas dix copies du même portrait.</p></div></div>
          {portrait && isProfile(portrait.angle) && !existing.has(portrait.id) && <label className="casting-profile-check">
            <input type="checkbox" checked={!needsProfileCheck} disabled={busy || !canAdd} onChange={event=>setCheckedProfile(event.target.checked?portrait.id:'')} />
            C’est un vrai profil : un seul œil visible, du bon côté.
          </label>}
          {portrait?.master===master && <button className="quiet" type="button" disabled={busy || !canAdd || needsProfileCheck || existing.has(portrait.id)} onClick={()=>void accept()}>
            <Icon name={existing.has(portrait.id)?'check':'arrow'} size={15}/>{existing.has(portrait.id)?'Vue déjà ajoutée':'Ajouter aux images du LoRA'}
          </button>}
          {master && <div className="casting-series"><p><strong>{photoSeries.filter(accepted).length} / {photoSeries.length} vues</strong> dans le jeu LoRA</p>
            {next && <button className="quiet" type="button" disabled={busy} onClick={()=>setAngle(next)}>Vue suivante à préparer <Icon name="arrow" size={14}/></button>}
            <p>Les légendes proposées sont modifiables à l’étape Légendes.</p>
          </div>}
          {locked && !canAdd && <div>
            <p className="field-note">Tu peux prévisualiser ce nouveau visage. Pour l’ajouter, termine ou exporte le jeu actuel, puis démarre un nouveau projet.</p>
            {savedMaster && <button className="quiet" type="button" disabled={busy} onClick={resumeDraft}>Revenir au visage du projet</button>}
          </div>}
        </div>
      </div>
      <details className="concept-prompts"><summary>Afficher le texte envoyé au moteur local</summary><p>{castingPrompt(cast,angle,retryProfile)}</p></details>
      {message && <p className="lora-message" role="status">{message}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </div>
  </section>;
}
