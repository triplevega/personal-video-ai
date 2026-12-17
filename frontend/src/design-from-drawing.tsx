import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons';
import { readDesign, saveDesign } from './lora-draft';
import { designRefs, MAX_NOTES, moods, newDesign, prepImage, proposals, readyReferences, renderDesign, viewKeys, views } from './design-project';
import type { DesignDraft, Input, Mood, Result, Slot, View } from './design-project';
import type { Reference } from './lora-project';
import './design-from-drawing.css';

type Props = {
  visible: boolean;
  existing: Set<string>;
  lockedDesign?: string;
  onAdd: (batch: string, name: string, references: Reference[]) => string;
  onShowImages: () => void;
};
export function Preview({png,alt}: {png:Blob;alt:string}) {
  const [url,setUrl]=useState('');
  useEffect(()=>{
    const value=URL.createObjectURL(png);setUrl(value);
    return ()=>URL.revokeObjectURL(value);
  },[png]);
  return url?<a className="design-preview" href={url} target="_blank" rel="noopener" aria-label={'Agrandir : '+alt}><img src={url} alt={alt}/></a>:null;
}
export function FilePick({label,file,disabled,change,remove}:{
  label:string;file?:Input;disabled:boolean;change:(file:File)=>void;remove?:()=>void;
}) {
  return <div className="design-file">
    <label><span>{label}</span><input aria-label={label} type="file" accept="image/png,image/jpeg,image/webp" disabled={disabled}
      onChange={event=>{const selected=event.target.files?.[0];event.target.value='';if(selected)change(selected);}}/></label>
    {file&&<div className="design-current-file"><span title={file.name}>{file.name}</span>
      {remove&&<button type="button" className="quiet" disabled={disabled} onClick={remove}>Retirer</button>}</div>}
  </div>;
}

export function DesignFromDrawing({visible,existing,lockedDesign,onAdd,onShowImages}:Props) {
  const [open,setOpen]=useState(false);
  const [draft,setDraft]=useState(newDesign);
  const [loaded,setLoaded]=useState(false);
  const [storageLocked,setStorageLocked]=useState(false);
  const [storageError,setStorageError]=useState(false);
  const [busy,setBusy]=useState('');
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [angle,setAngle]=useState<View>('front');
  const [confirm,setConfirm]=useState<'new'|'unlock'|null>(null);
  const inFlight=useRef<AbortController|null>(null);
  const stopAfter=useRef(false);
  const workLock=useRef(false);
  const saveQueue=useRef(Promise.resolve());
  const slot=draft.views[angle]??{};
  const ready=readyReferences(draft);
  const added=ready.filter(({image})=>existing.has(image.id)).length;
  const marked=designRefs(draft,existing);
  const sameLocked=lockedDesign===draft.id;

  useEffect(()=>{
    if(!visible||!open||loaded)return;
    let gone=false;
    void readDesign().then(saved=>{
      if(!gone&&saved){
        if(!saved.id||!Array.isArray(saved.proposals)||!Array.isArray(saved.selected)||!saved.views)throw Error('Invalid design draft');
        setDraft(saved);
      }
    }).catch(()=>{if(!gone)setStorageLocked(true);}).finally(()=>{if(!gone)setLoaded(true);});
    return ()=>{gone=true;};
  },[visible,open,loaded]);
  useEffect(()=>{
    if(!loaded||!draft.source||storageLocked)return;
    const timer=window.setTimeout(()=>{
      saveQueue.current=saveQueue.current.then(()=>saveDesign(draft))
        .then(()=>setStorageError(false),()=>setStorageError(true));
    },160);
    return ()=>window.clearTimeout(timer);
  },[loaded,storageLocked,draft]);
  useEffect(()=>()=>{inFlight.current?.abort();},[]);

  function editSlot(view:View,change:(old:Slot)=>Slot) {
    setDraft(current=>({...current,views:{...current.views,[view]:change(current.views[view]??{})}}));
  }
  async function importFile(file:File,target:'source'|'extra'|View) {
    if(workLock.current)return;
    workLock.current=true;setBusy('Préparation de l’image…');setError('');setNotice('');
    try {
      const prepared=await prepImage(file,file.name);
      if(target==='source'){
        setDraft(d=>({...newDesign(),notes:d.notes,extra:d.extra,source:prepared}));
      } else if(target==='extra'){
        setDraft(d=>({...d,extra:prepared}));
      } else {
        editSlot(target,s=>({...s,guide:prepared}));
      }
    } catch(issue) {setError(issue instanceof Error?issue.message:'Impossible d’ouvrir cette image.');}
    finally{workLock.current=false;setBusy('');}
  }
  function stopQueue() {
    stopAfter.current=true;
    setNotice('Aucun autre rendu ne sera lancé. ComfyUI termine le rendu en cours.');
  }
  async function launch(picks:number[]|View) {
    if(workLock.current||!draft.source)return;
    workLock.current=true;stopAfter.current=false;
    setError('');setNotice('');setConfirm(null);
    const ctrl=new AbortController();inFlight.current=ctrl;
    try {
      if(Array.isArray(picks)){
        for(const candidate of picks){
          if(stopAfter.current)break;
          setBusy(`Proposition ${candidate+1} / 3 · ${proposals[candidate]}`);
          const image=await renderDesign(draft,ctrl.signal,{proposal:candidate});
          setDraft(d=>({...d,proposals:d.proposals.map((p,index)=>index===candidate?image:p)}));
        }
      } else {
        setBusy('Rendu en cours · '+views[picks].label);
        const image=await renderDesign(draft,ctrl.signal,{view:picks});
        editSlot(picks,s=>({...s,latest:image}));
      }
      setNotice(stopAfter.current?'Séquence arrêtée. Les rendus déjà reçus sont conservés.':'Rendu reçu. Compare-le au dessin avant de le valider.');
    } catch(issue) {
      if(!ctrl.signal.aborted)setError(issue instanceof Error?issue.message:'Le rendu n’a pas abouti.');
    } finally {inFlight.current=null;workLock.current=false;setBusy('');}
  }
  function approve(image:Result) {
    setDraft(d=>({...d,master:image,views:{},selected:[]}));
    setNotice('Référence maître validée. Tu peux demander les autres angles.');setError('');
  }
  function keep(view:View,image:Result) {
    setDraft(d=>{
      const previous=d.views[view];
      return {...d,selected:d.selected.filter(id=>id!==previous?.kept?.id),
        views:{...d.views,[view]:{...previous,kept:image}}};
    });
    setNotice(views[view].label+' : vue validée. Coche-la en bas pour l’ajouter au LoRA.');
    setError('');
  }
  function add() {
    if(!marked.length||!draft.source)return;
    const problem=onAdd(draft.id,draft.source.name.replace(/\.[^.]+$/,''),marked);
    setError(problem);
    if(!problem)setNotice(`${marked.length} image(s) ajoutée(s) aux références du LoRA. Leurs légendes sont modifiables.`);
  }
  function restart() {
    if(confirm==='unlock'){
      setDraft(d=>({...d,master:undefined,views:{},selected:[]}));
      setNotice('Choisis une autre proposition comme référence maître.');
    } else {
      const fresh=newDesign();
      setDraft(fresh);setAngle('front');
      if(!storageLocked){
        saveQueue.current=saveQueue.current.then(()=>saveDesign(fresh))
          .then(()=>setStorageError(false),()=>setStorageError(true));
      }
      setNotice('Tu peux importer un nouveau dessin.');
    }
    setConfirm(null);setError('');
  }
  const missing=draft.proposals.reduce<number[]>((out,img,i)=>img?out:[...out,i],[]);
  return <section className="concept-tool design-tool" hidden={!visible} aria-labelledby="drawing-heading">
    <div className="concept-intro"><span className="concept-icon"><Icon name="image" size={19}/></span>
      <div><h3 id="drawing-heading">Depuis un dessin</h3><p>Transforme ton concept en références réalistes, puis garde uniquement les vues fidèles au design.</p></div>
      <button className="quiet" type="button" aria-expanded={open} aria-controls="drawing-body" onClick={()=>setOpen(!open)}>{open?'Replier':'Ouvrir depuis un dessin'} <Icon name="chevron" size={14}/></button>
    </div>
    <div id="drawing-body" className="design-body" hidden={!open}>
      {!loaded ? <p role="status">Ouverture de l’atelier local…</p> : <>
        <div className="design-toolbar">
          <p>ComfyUI local · FLUX.2 Klein 4B · Aucun service en ligne</p>
          {draft.source&&<button type="button" className="quiet" disabled={!!busy} onClick={()=>setConfirm('new')}>Nouveau dessin</button>}
        </div>
        {storageError&&<p className="design-warning" role="status">Sauvegarde locale indisponible. Garde cet onglet ouvert.</p>}
        {storageLocked&&<p className="design-warning" role="status">Brouillon illisible. Cette session ne remplacera pas la copie sauvegardée.</p>}
        {confirm&&<div className="design-confirm" role="group" aria-label="Confirmer le changement">
          <p>{confirm==='new'?'Repartir d’un dessin efface seulement les propositions et les vues de cet atelier. Les images déjà ajoutées au LoRA ne changent pas.':'Changer de référence maître efface les vues dérivées et leur sélection. Les propositions de départ restent disponibles.'}</p>
          <div className="design-actions"><button type="button" className="quiet" onClick={()=>setConfirm(null)}>Annuler</button><button type="button" className="quiet" onClick={restart}>Confirmer</button></div>
        </div>}
        <section className="design-section" aria-labelledby="design-1">
          <h4 id="design-1"><span>01</span> Importer et décrire le design</h4>
          <div className="design-inputs">
            <FilePick label="Dessin original" file={draft.source} disabled={!!busy||missing.length<3} change={file=>void importFile(file,'source')}/>
            <FilePick label="Palette, détail ou seconde vue (facultatif)" file={draft.extra} disabled={!!busy} change={file=>void importFile(file,'extra')}
              remove={()=>setDraft(d=>({...d,extra:undefined}))}/>
          </div>
          <label className="design-notes">À conserver dans toutes les vues
            <textarea maxLength={MAX_NOTES} value={draft.notes} disabled={!!busy} onChange={event=>{const notes=event.target.value;setDraft(d=>({...d,notes}));}}
              placeholder="Ex. Une épaulette gauche uniquement, manteau vert mat, couture orange sur le col."/>
          </label>
          {!draft.source&&<p>Exporte un PNG de Krita ou Photoshop, ou importe un JPEG/WebP. L’original ne sera pas modifié.</p>}
        </section>

        <section className="design-section" aria-labelledby="design-2">
          <h4 id="design-2"><span>02</span> Choisir la référence maître</h4>
          <p>Trois interprétations photo, calculées une par une. Choisis celle qui respecte le mieux la silhouette, les matières et les détails de ton dessin.</p>
          <div className="design-comparison">
            {draft.source&&<article><h5>Dessin original</h5><Preview png={draft.source.png} alt="Dessin original"/></article>}
            {proposals.map((label,i)=>{
              const result=draft.proposals[i];
              const chosen=Boolean(result&&result.id===draft.master?.id);
              return <article key={label} data-chosen={chosen}>
                <h5>{label}</h5>
                {result?<Preview png={result.png} alt={label}/>:<div className="design-empty">En attente</div>}
                {chosen?<p className="design-approved"><Icon name="check" size={14}/> Référence maître</p>:result&&<button className="quiet" type="button" disabled={!!busy||Boolean(draft.master)} onClick={()=>approve(result)}>Valider comme maître</button>}
                {result&&!draft.master&&<button className="quiet" type="button" disabled={!!busy} onClick={()=>void launch([i])}>Régénérer cette proposition</button>}
              </article>;
            })}
          </div>
          <div className="design-actions">
            {!draft.master&&<button className="primary" type="button" disabled={!!busy||!draft.source||!missing.length}
              onClick={()=>void launch(missing)}><Icon name="spark" size={16}/>{busy.startsWith('Proposition')?busy:missing.length===3?'Générer trois propositions':missing.length?'Générer les propositions restantes':'Trois propositions reçues'}</button>}
            {draft.master&&!sameLocked&&<button className="quiet" type="button" disabled={!!busy} onClick={()=>setConfirm('unlock')}>Changer de référence maître</button>}
          </div>
          {sameLocked&&<p>La référence maître reste verrouillée tant que ses images sont utilisées dans ce LoRA.</p>}
        </section>

        <section className="design-section" aria-labelledby="design-3">
          <h4 id="design-3"><span>03</span> Décliner les angles</h4>
          {!draft.master?<p>Valide une référence maître pour ouvrir les vues.</p>:<>
            <p>Chaque vue repart du dessin et de la référence maître. Pour un dos qui n’existe pas dans l’original, importe un croquis de dos ou vérifie la proposition de l’IA.</p>
            <div className="design-angle-buttons" role="group" aria-label="Angle du personnage">
              {viewKeys.map(key=><button type="button" className="quiet" key={key} aria-pressed={angle===key} disabled={!!busy} onClick={()=>{setAngle(key);setError('');}}>
                {draft.views[key]?.kept&&<Icon name="check" size={14}/>} {views[key].label}</button>)}
            </div>
            <div className="design-inputs">
              <FilePick label={`Croquis de ${views[angle].label.toLowerCase()} (facultatif)`} file={slot.guide} disabled={!!busy}
                change={file=>void importFile(file,angle)} remove={()=>editSlot(angle,s=>({...s,guide:undefined}))}/>
              <label className="design-light">Lumière et fond<select value={slot.mood??'neutral'} disabled={!!busy} onChange={event=>{const mood=event.target.value as Mood;editSlot(angle,s=>({...s,mood}));}}>
                {(Object.keys(moods) as Mood[]).map(key=><option key={key} value={key}>{moods[key]}</option>)}
              </select></label>
            </div>
            <div className="design-comparison design-angles">
              <article><h5>Référence maître</h5><Preview png={draft.master.png} alt="Référence maître"/></article>
              {slot.guide&&<article><h5>Croquis de l’angle</h5><Preview png={slot.guide.png} alt="Croquis de l’angle"/></article>}
              {slot.kept&&<article data-chosen="true"><h5>Vue validée</h5><Preview png={slot.kept.png} alt={'Vue validée : '+views[angle].label}/></article>}
              {slot.latest&&slot.latest.id!==slot.kept?.id&&<article><h5>Dernière proposition</h5><Preview png={slot.latest.png} alt={'Proposition : '+views[angle].label}/>
                <button type="button" className="quiet" disabled={!!busy} onClick={()=>keep(angle,slot.latest!)}>Valider cette vue</button></article>}
            </div>
            <div className="design-actions"><button type="button" className="primary" disabled={!!busy} onClick={()=>void launch(angle)}><Icon name="spark" size={16}/>
              {busy.startsWith('Rendu en cours')?busy:(slot.latest?'Régénérer cet angle':'Générer cette vue')+' · '+views[angle].label}</button></div>
            <p>Avant de valider, vérifie le visage, les proportions et le côté des détails asymétriques. Tu peux relancer un angle sans perdre la vue déjà validée.</p>
          </>}
        </section>

        <section className="design-section" aria-labelledby="design-4">
          <h4 id="design-4"><span>04</span> Ajouter les images au LoRA</h4>
          {ready.length?<><p>Seules les images cochées seront ajoutées. Mélange les cadrages et la lumière sans changer de personnage ; complète ensuite les légendes selon ce que tu vois.</p>
            <div className="design-selection">{ready.map(({image,label})=><article key={image.id}><Preview png={image.png} alt={label}/><label>
              <input type="checkbox" checked={existing.has(image.id)||draft.selected.includes(image.id)} disabled={!!busy||existing.has(image.id)}
                onChange={event=>{const check=event.target.checked;setDraft(d=>({...d,selected:check?[...d.selected,image.id]:d.selected.filter(id=>id!==image.id)}));}}/>
              <span>{label}{existing.has(image.id)?' · déjà ajoutée':''}</span></label></article>)}</div>
            <div className="design-actions">
              <button type="button" className="primary" disabled={!!busy||!marked.length} onClick={add}>Ajouter la sélection au LoRA{marked.length?` (${marked.length})`:''}</button>
              {!!added&&<button type="button" className="quiet" onClick={onShowImages}>Ouvrir les images du LoRA</button>}
            </div>
          </>:<p>Les images apparaissent ici après validation. Ton dessin original n’est pas ajouté au jeu d’entraînement.</p>}
        </section>
        <div className="design-feedback">
          {busy&&<div className="design-actions"><p role="status">{busy}</p>{busy.startsWith('Proposition')&&<button className="quiet" type="button" onClick={stopQueue}>Ne pas lancer d’autre rendu</button>}</div>}
          {error&&<p className="design-warning" role="alert">{error}</p>}
          {notice&&<p role="status">{notice}</p>}
        </div>
        <details className="concept-prompts"><summary>Fichiers du moteur et sauvegarde locale</summary>
          <p>Ce parcours réutilise le moteur du Casting réaliste : <code>flux-2-klein-4b-fp8.safetensors</code>, <code>qwen_3_4b.safetensors</code> et <code>flux2-vae.safetensors</code>. Génère une vue à la fois sur un ROG à mémoire limitée. Les fichiers sont envoyés uniquement à ComfyUI local ; les références et rendus y restent sur le disque. Le brouillon reste dans le même navigateur.</p>
        </details>
      </>}
    </div>
  </section>;
}
