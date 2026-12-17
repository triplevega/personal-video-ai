import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons';
import { FilePick, Preview } from './design-from-drawing';
import { MAX_NOTES, moods, prepImage, renderPhotoView, viewKeys, views } from './design-project';
import type { Mood, Slot, View } from './design-project';
import { readPhotoCharacter, savePhotoCharacter } from './lora-draft';
import { newPhotoCharacter, photoInput, photoReferences, selectedPhotos } from './photo-character-model';
import type { Reference } from './lora-project';

type Props={
  visible:boolean;
  existing:Set<string>;
  canJoinManual:boolean;
  onAdd:(batch:string,label:string,refs:Reference[],joinManual:boolean)=>string;
  onShowImages:()=>void;
};
export function CharacterFromPhotos({visible,existing,canJoinManual,onAdd,onShowImages}:Props) {
  const [open,setOpen]=useState(false);
  const [loaded,setLoaded]=useState(false);
  const [storageLocked,setStorageLocked]=useState(false);
  const [storageError,setStorageError]=useState(false);
  const [d,setDraft]=useState(newPhotoCharacter);
  const [angle,setAngle]=useState<View>('three-quarter');
  const [busy,setBusy]=useState('');
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [reset,setReset]=useState(false);
  const [joinManual,setJoinManual]=useState(false);
  const working=useRef(false);
  const controller=useRef<AbortController|null>(null);
  const saves=useRef(Promise.resolve());
  const slot=d.views[angle]??{};
  const ready=photoReferences(d);
  const marked=selectedPhotos(d,existing);
  const added=ready.filter(({image})=>existing.has(image.id)).length;

  useEffect(()=>{
    if(!visible||!open||loaded)return;
    let gone=false;
    void readPhotoCharacter().then(saved=>{
      if(!saved||gone)return;
      if(!saved.id||!Array.isArray(saved.support)||saved.support.length!==2||!Array.isArray(saved.checked)||!saved.views)
        throw Error('Brouillon illisible');
      setDraft(saved);
    }).catch(()=>{if(!gone)setStorageLocked(true);}).finally(()=>{if(!gone)setLoaded(true);});
    return ()=>{gone=true;};
  },[visible,open,loaded]);
  useEffect(()=>{
    if(!loaded||storageLocked)return;
    const t=window.setTimeout(()=>{
      saves.current=saves.current.then(()=>savePhotoCharacter(d)).then(()=>setStorageError(false),()=>setStorageError(true));
    },140);
    return ()=>window.clearTimeout(t);
  },[d,loaded,storageLocked]);
  useEffect(()=>()=>controller.current?.abort(),[]);

  function editView(key:View,change:(old:Slot)=>Slot){
    setDraft(old=>({...old,views:{...old.views,[key]:change(old.views[key]??{})}}));
  }
  async function importFile(file:File,target:'source'|0|1){
    if(working.current)return;
    working.current=true;setBusy('Préparation de la photo…');setError('');setNotice('');
    try {
      const prepared=await photoInput(await prepImage(file,file.name));
      const other=target==='source'?d.support:[d.source,d.support[target===0?1:0]];
      if(other.some(x=>x?.id===prepared.id)){setError('Cette photo fait déjà partie des références. Choisis un autre angle.');return;}
      if(target==='source')setDraft(old=>({...old,source:prepared}));
      else setDraft(old=>{
        const support=[...old.support] as typeof old.support;
        const id=support[target]?.id;support[target]=prepared;
        return {...old,support,checked:old.checked.filter(key=>key!==id)};
      });
      setNotice('Photo prête. Elle reste dans le navigateur tant que tu ne demandes pas de rendu local.');
    } catch(e){setError(e instanceof Error?e.message:'Impossible d’ouvrir cette photo.');}
    finally{working.current=false;setBusy('');}
  }
  function removeSupport(target:0|1){
    setDraft(old=>{
      const support=[...old.support] as typeof old.support;
      const id=support[target]?.id;support[target]=null;
      return {...old,support,checked:old.checked.filter(key=>key!==id)};
    });
  }
  async function launch(){
    if(!d.source||working.current)return;
    const view=angle;
    working.current=true;setError('');setNotice('');setBusy('Calcul en cours · '+views[view].label);
    const ctrl=new AbortController();controller.current=ctrl;
    try{
      const latest=await renderPhotoView(d.source,d.support.filter(x=>x!==null),view,slot.mood??'neutral',d.notes,ctrl.signal);
      editView(view,old=>({...old,latest}));
      setNotice('Vue reçue. Compare ses traits et ses détails à la photo principale avant de la valider.');
    }catch(e){if(!ctrl.signal.aborted)setError(e instanceof Error?e.message:'Le rendu n’a pas abouti.');}
    finally{controller.current=null;working.current=false;setBusy('');}
  }
  function approve(){
    const latest=slot.latest;
    if(!latest||latest.id===slot.kept?.id)return;
    setDraft(old=>({...old,checked:[...old.checked.filter(id=>id!==old.views[angle]?.kept?.id),latest.id],
      views:{...old.views,[angle]:{...old.views[angle],kept:latest}}}));
    setError('');setNotice('Vue validée et cochée. Elle ne sera ajoutée qu’à la prochaine confirmation.');
  }
  function add(){
    if(!marked.length||working.current)return;
    const problem=onAdd(d.id,d.name.trim()||'Personnage depuis des photos',marked,canJoinManual&&joinManual);
    setError(problem);
    if(!problem){setJoinManual(false);setNotice(`${marked.length} image(s) ajoutée(s). Tu pourras préciser leurs légendes dans le projet LoRA.`);}
  }

  return <section className="concept-tool design-tool" hidden={!visible} aria-labelledby="photo-character-heading">
    <div className="concept-intro"><span className="concept-icon"><Icon name="portrait" size={19}/></span>
      <div><h3 id="photo-character-heading">Depuis des photos</h3><p>Pars d’un visage existant, décline-le sous plusieurs angles et garde seulement les vues fidèles.</p></div>
      <button className="quiet" type="button" aria-expanded={open} aria-controls="photo-character-body" onClick={()=>setOpen(!open)}>{open?'Replier':'Ouvrir depuis des photos'} <Icon name="chevron" size={14}/></button>
    </div>
    <div id="photo-character-body" className="design-body" hidden={!open}>
      {!loaded?<p role="status">Ouverture de l’atelier local…</p>:<>
        <div className="design-toolbar"><p>Photos et brouillon locaux · FLUX.2 Klein 4B pour les nouvelles vues</p>
          {d.source&&<button className="quiet" type="button" disabled={!!busy} onClick={()=>setReset(true)}>Changer de personnage</button>}</div>
        {storageError&&<p className="design-warning" role="status">Sauvegarde locale indisponible. Garde cet onglet ouvert.</p>}
        {storageLocked&&<p className="design-warning" role="status">Brouillon illisible. Cette session ne remplacera pas la copie sauvegardée.</p>}
        {reset&&<div className="design-confirm" role="group" aria-label="Confirmer le changement de personnage">
          <p>Cette action remet à zéro cet atelier photo. Elle ne modifie ni tes fichiers d’origine, ni les images déjà ajoutées au LoRA.</p>
          <div className="design-actions"><button type="button" className="quiet" onClick={()=>setReset(false)}>Annuler</button>
            <button type="button" className="quiet" disabled={!!busy} onClick={()=>{setDraft(newPhotoCharacter());setAngle('three-quarter');setError('');setNotice('Importe la nouvelle photo principale.');setJoinManual(false);setReset(false);}}>Réinitialiser l’atelier photo</button></div>
        </div>}
        <section className="design-section" aria-labelledby="photo-character-1">
          <h4 id="photo-character-1"><span>01</span> Fixer l’identité</h4>
          <p>Choisis un portrait net, sans filtre. Les deux photos facultatives doivent montrer la même personne, idéalement sous d’autres angles. Utilise des photos que tu as le droit d’utiliser.</p>
          <div className="design-inputs">
            <FilePick label="Photo principale" file={d.source} disabled={!!busy||!!d.source} change={f=>void importFile(f,'source')}/>
            <FilePick label="Photo complémentaire 1 (facultative)" file={d.support[0]??undefined} disabled={!!busy||!d.source}
              change={f=>void importFile(f,0)} remove={()=>removeSupport(0)}/>
            <FilePick label="Photo complémentaire 2 (facultative)" file={d.support[1]??undefined} disabled={!!busy||!d.source}
              change={f=>void importFile(f,1)} remove={()=>removeSupport(1)}/>
          </div>
          <label className="design-notes">Nom du personnage (facultatif)<input type="text" maxLength={70} value={d.name} disabled={!!busy}
            onChange={e=>setDraft(old=>({...old,name:e.target.value}))} placeholder="Ex. Mara Vale"/></label>
          <label className="design-notes">Détails à préserver (facultatif)
            <textarea maxLength={MAX_NOTES} value={d.notes} disabled={!!busy} onChange={e=>setDraft(old=>({...old,notes:e.target.value}))}
              placeholder="Ex. Carré brun, taches de rousseur, petite encoche au sourcil gauche."/></label>
        </section>

        <section className="design-section" aria-labelledby="photo-character-2">
          <h4 id="photo-character-2"><span>02</span> Calculer et vérifier une vue</h4>
          {!d.source?<p>Importe la photo principale pour choisir un angle.</p>:<>
            <p>Chaque vue repart des photos, jamais du rendu précédent. Le dos et les détails invisibles sont des interprétations.</p>
            <div className="design-angle-buttons" role="group" aria-label="Angle photo du personnage">
              {viewKeys.map(key=><button type="button" className="quiet" key={key} aria-pressed={angle===key} disabled={!!busy}
                onClick={()=>{setAngle(key);setError('');setNotice('');}}>{d.views[key]?.kept&&<Icon name="check" size={14}/>} {views[key].label}</button>)}
            </div>
            <label className="design-light">Lumière et fond<select value={slot.mood??'neutral'} disabled={!!busy} onChange={e=>{
              const mood=e.target.value as Mood;editView(angle,old=>({...old,mood}));
            }}>{(Object.keys(moods) as Mood[]).map(key=><option key={key} value={key}>{moods[key]}</option>)}</select></label>
            <div className="design-comparison design-angles">
              <article><h5>Photo principale</h5><Preview png={d.source.png} alt="Photo principale à comparer"/></article>
              {slot.kept&&<article data-chosen="true"><h5>Vue validée</h5><Preview png={slot.kept.png} alt={'Vue photo validée : '+views[angle].label}/></article>}
              {slot.latest&&slot.latest.id!==slot.kept?.id&&<article><h5>Dernière proposition</h5><Preview png={slot.latest.png} alt={'Proposition photo : '+views[angle].label}/>
                <button className="quiet" type="button" disabled={!!busy} onClick={approve}>Valider cette vue photo</button></article>}
            </div>
            <div className="design-actions"><button type="button" className="primary" disabled={!!busy} onClick={()=>void launch()}><Icon name="spark" size={16}/>
              {busy.startsWith('Calcul en cours')?busy:(slot.latest?'Régénérer cette vue':'Générer cette vue')+' · '+views[angle].label}</button></div>
            <p>Vérifie le nez, les yeux et les marques distinctives. Régénérer une vue ne supprime pas celle que tu as déjà validée.</p>
          </>}
        </section>

        <section className="design-section" aria-labelledby="photo-character-3">
          <h4 id="photo-character-3"><span>03</span> Ajouter au jeu LoRA</h4>
          {!ready.length?<p>Les photos et les vues validées apparaissent ici. Tu peux sélectionner les photos sources sans lancer de calcul.</p>:<>
            <p>Seules les images cochées sont ajoutées. Les photos importées ici sont préparées en PNG ; leurs fichiers d’origine ne sont pas modifiés.</p>
            <div className="design-selection">
              {ready.map(({image,label})=><article key={image.id}><Preview png={image.png} alt={'Sélection : '+label}/>
                <label><input type="checkbox" checked={existing.has(image.id)||d.checked.includes(image.id)} disabled={!!busy||existing.has(image.id)}
                  onChange={e=>{const check=e.target.checked;setDraft(old=>({...old,checked:check?[...old.checked,image.id]:old.checked.filter(id=>id!==image.id)}));}}/>
                  <span>{label}{existing.has(image.id)?' · déjà ajoutée':''}</span></label></article>)}
            </div>
            {canJoinManual&&<label className="photo-character-merge"><input type="checkbox" checked={joinManual} disabled={!!busy}
              onChange={e=>setJoinManual(e.target.checked)}/> Les images déjà importées dans ce LoRA montrent le même personnage.</label>}
            <div className="design-actions">
              <button type="button" className="primary" disabled={!!busy||!marked.length} onClick={add}>Ajouter les photos sélectionnées au LoRA{marked.length?` (${marked.length})`:''}</button>
              {!!added&&<button type="button" className="quiet" onClick={onShowImages}>Ouvrir les images du LoRA</button>}
            </div>
          </>}
        </section>
        <div className="design-feedback">
          {busy&&<p role="status">{busy}</p>}
          {error&&<p className="design-warning" role="alert">{error}</p>}
          {notice&&<p role="status">{notice}</p>}
        </div>
        <details className="concept-prompts"><summary>Fonctionnement hors ligne</summary>
          <p>ComfyUI local et les mêmes trois fichiers FLUX.2 Klein 4B que le Casting réaliste sont nécessaires uniquement pour générer les vues. La préparation du jeu n’entraîne pas le LoRA ; fais l’entraînement séparément dans AI Toolkit. Les photos et les résultats restent dans ce navigateur et, si tu lances un rendu, dans les dossiers locaux de ComfyUI.</p>
        </details>
      </>}
    </div>
  </section>;
}
