import { useEffect, useRef, useState } from 'react';
import { archivedCreationLink } from './creation-bridge';
import { Icon } from './icons';
import { prepImage } from './design-project';
import { formats as validFiles, limits } from './lora-project';
import lookGroups from '../../config/image-look-presets.json';
import { horrorPresets } from './horror-presets';
import {MAX_STILL_REFERENCES,StillReferenceFields,orderedRefs,stillRoles,type StillExtra,type StillRole} from './still-reference-fields';
import './stills.css';

const neutralLook = {id:'neutral',label:'Sans style imposé',hint:'Seule ta description guide le style.'};
const looks = new Map([neutralLook, ...lookGroups.flatMap(group=>group.presets)].map(look=>[look.id,look]));
const formats = {landscape:'Paysage',square:'Carré',portrait:'Portrait'} as const;
const qualities = {preview:'Essai',detail:'Détaillée'} as const;
const resolution = {
  preview:{landscape:'640 × 384',portrait:'384 × 640',square:'512 × 512'},
  detail:{landscape:'896 × 512',portrait:'512 × 896',square:'768 × 768'},
} as const;
const recipes = {
  decor:'Un couloir de bureau désert, caméra à hauteur des yeux, moquette grise, lumière froide des néons, une porte éclairée tout au fond.',
  character:'Portrait de trois-quarts d’une gardienne de nuit, cheveux courts, imperméable vert sombre, lumière diffuse d’une fenêtre, fond neutre.',
  object:'Terminal d’accès mural en acier brossé, traces de doigts, une diode orange, éclairage latéral, fond sobre, vue de trois-quarts.',
};
type Look=string;
type Format=keyof typeof formats;
type Quality=keyof typeof qualities;
type ImageModel={id:string;label:string;file:string|null;ready:boolean;missing:string[]};
const defaultModel='flux-klein';
const atomicId='atomic-local';
const atomicLabel='Atomic Chat · modèle local actif';
const modelLabels:Record<string,string>={
  'flux-klein':'FLUX.2 Klein 4B · Rapide','flux-klein-base':'FLUX.2 Klein 4B · Base',
  'flux-klein-9b':'FLUX.2 Klein 9B · Rapide','flux-klein-9b-base':'FLUX.2 Klein 9B · Base',
  'z-image-turbo':'Z-Image Turbo · Texte → image',
  [atomicId]:atomicLabel,
};
const modelLabel=(id?:string)=>modelLabels[id??defaultModel]??id?.replace(/^sd:/,'')??modelLabels[defaultModel];
type Job={model?:string;model_file?:string|null;id:string;created_at:string;prompt:string;image_format:Format;quality:Quality;look:Look;seed:number;
  has_reference:boolean;reference_roles?:string[];state:'queued'|'ready'|'failed';image_url:string|null;error:string|null};
type Props={mode?:'images'|'horreur';active:boolean;storyPrompt:string;clearStoryPrompt:()=>void;reference:File|null;onReference:(file:File|null)=>void;hasVideoImage:boolean;onSendVideo:(file:File)=>Promise<void>};
const libraryBatch=24;
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const defaultLastId='v-studio:last-still-v1';
const keyFor=(job:Job)=>'/api/stills/jobs/'+job.id+'/file';

function lastStill(lastId:string) {
  try {const id=localStorage.getItem(lastId);return id&&uuid.test(id)?id:'';}
  catch{return '';}
}
async function requestJson(response:Response, fallback:string) {
  const payload=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(typeof payload.detail==='string'?payload.detail:fallback);
  return payload;
}
async function decoded(file:File) {
  if(!validFiles[file.type]||!file.size||file.size>limits.file)throw Error('Choisis un PNG, JPEG ou WebP de 10 Mo maximum.');
  try{const bitmap=await createImageBitmap(file);bitmap.close();}
  catch{throw Error('Cette image ne peut pas être ouverte.');}
}

export function StillsStudio({mode='images',active,reference,onReference,hasVideoImage,onSendVideo,storyPrompt,clearStoryPrompt}:Props) {
  const horror=mode==='horreur';
  const lastId=horror?defaultLastId+'-horreur':defaultLastId;
  const dom=(suffix:string)=>horror?'horreur-'+suffix:suffix;
  const [recipe,setRecipe]=useState<string>('vitrine');
  const chosenRecipe=horrorPresets.find(p=>p.id===recipe);
  const [prompt,setPrompt]=useState('');
  const [look,setLook]=useState<Look>('neutral');
  const [format,setFormat]=useState<Format>('landscape');
  const [quality,setQuality]=useState<Quality>('preview');
  const [seed,setSeed]=useState('');
  const [model,setModel]=useState(()=>{try{return localStorage.getItem(lastId+'-model')||defaultModel;}catch{return defaultModel;}});
  const [models,setModels]=useState<ImageModel[]>([]);
  const [atomicModel,setAtomicModel]=useState<ImageModel>({id:atomicId,label:atomicLabel,file:null,ready:false,missing:['Détection du serveur local…']});
  const [modelsLoading,setModelsLoading]=useState(false);
  const [modelsError,setModelsError]=useState('');
  const modelRevision=useRef(0);
  const atomic=model===atomicId;
  const selectedModel=atomic?atomicModel:models.find(item=>item.id===model);
  const [extras,setExtras]=useState<StillExtra[]>([]);
  const refCount=extras.length+Number(!!reference);
  const referenceLimit=refCount>MAX_STILL_REFERENCES;
  const supportsRoles=model.startsWith('flux-klein');
  const referenceUnsupported=((model==='z-image-turbo'||atomic)&&refCount>0)||(!supportsRoles&&extras.length>0);
  const modelReady=!!selectedModel?.ready&&(atomic||!modelsError)&&!modelsLoading;
  async function loadModels(){
    const rev=++modelRevision.current;
    setModelsLoading(true);setModelsError('');
    const detection=async()=>{
      try{
        const data:ImageModel[]=await requestJson(await fetch('/api/stills/models'),'Impossible de détecter les modèles.');
        if(!Array.isArray(data))throw Error('Liste des modèles invalide.');
        if(rev===modelRevision.current)setModels(data);
      }catch(error){if(rev===modelRevision.current){setModels([]);setModelsError(error instanceof Error?error.message:'ComfyUI indisponible.');}}
    };
    const detectAtomic=async()=>{
      try{
        const data:ImageModel=await requestJson(await fetch('/api/stills/atomic-status'),'Atomic Chat indisponible.');
        if(data.id!==atomicId)throw Error('Réponse Atomic Chat invalide.');
        if(rev===modelRevision.current)setAtomicModel(data);
      }catch{if(rev===modelRevision.current)setAtomicModel({id:atomicId,label:atomicLabel,file:null,ready:false,missing:['Ouvre Atomic Chat et active son serveur API local sur le port 1337.']});}
    };
    await Promise.all([detection(),detectAtomic()]);
    if(rev===modelRevision.current)setModelsLoading(false);
  }
  useEffect(()=>{if(active)void loadModels();},[active]);
  useEffect(()=>{try{localStorage.setItem(lastId+'-model',model);}catch{/* Session only. */}},[lastId,model]);
  const [jobs,setJobs]=useState<Job[]>([]);
  const [showMore,setShowMore]=useState(true);
  const [jobId,setJobId]=useState(()=>lastStill(lastId));
  const [job,setJob]=useState<Job|null>(null);
  const [refresh,setRefresh]=useState(0);
  const [sending,setSending]=useState(false);
  const [loadingFile,setLoadingFile]=useState(false);
  const [formError,setFormError]=useState('');
  const [viewerError,setViewerError]=useState('');
  const [libError,setLibError]=useState('');
  const [notice,setNotice]=useState('');
  const [refUrl,setRefUrl]=useState('');
  const [pendingFile,setPendingFile]=useState<{target:'reference'|'video';source:Job}|null>(null);
  const fileInput=useRef<HTMLInputElement>(null);
  const promptRef=useRef<HTMLTextAreaElement>(null);
  const stageTop=useRef<HTMLDivElement>(null);
  const libraryRevision=useRef(0);
  const initialized=useRef(false);
  const cache=useRef(new WeakMap<File,string>());

  useEffect(()=>{
    if(!reference){setRefUrl('');return;}
    const url=URL.createObjectURL(reference);setRefUrl(url);
    return ()=>URL.revokeObjectURL(url);
  },[reference]);

  async function load(offset=0) {
    const rev=++libraryRevision.current;setLibError('');
    try{
      const data:Job[]=await requestJson(await fetch(`/api/stills/jobs?limit=${libraryBatch}&offset=${offset}`),'Impossible de charger la bibliothèque.');
      if(rev!==libraryRevision.current||!Array.isArray(data))return;
      setJobs(previous=>{
        if(!offset)return data;
        const seen=new Set(previous.map(j=>j.id));
        return [...previous,...data.filter(j=>!seen.has(j.id))];
      });
      setShowMore(data.length===libraryBatch);
      if(!initialized.current){
        initialized.current=true;
        if(!horror&&!jobId&&data.length)setJobId(data[0].id);
      }
    }catch(error){if(rev===libraryRevision.current)setLibError(error instanceof Error?error.message:'La bibliothèque est indisponible.');}
  }

  useEffect(()=>{if(active)void load();},[active]);
  // Once launched, polling continues while the user visits another tab so that the PNG can be archived.
  useEffect(()=>{
    if(!jobId||(!active&&!initialized.current))return;
    const controller=new AbortController();
    const start=Date.now();
    let timer:number|undefined,fails=0;
    async function poll(){
      try{
        const result:Job=await requestJson(await fetch('/api/stills/jobs/'+jobId,{signal:controller.signal}),'Impossible de vérifier le rendu.');
        if(controller.signal.aborted)return;
        setJob(result);setViewerError('');fails=0;
        setJobs(previous=>previous.map(j=>j.id===result.id?result:j));
        if(result.state==='queued'){
          if(Date.now()-start>(result.model===atomicId?31:15)*60*1000){setViewerError('Vérifie le moteur de rendu, puis clique sur Vérifier le rendu.');return;}
          timer=window.setTimeout(poll,1600);
        }
      }catch(error){
        if(!controller.signal.aborted){
          if(++fails>=3)setViewerError(error instanceof Error?error.message:'Rendu indisponible.');
          else timer=window.setTimeout(poll,1400);
        }
      }
    }
    void poll();
    return ()=>{controller.abort();window.clearTimeout(timer);};
  },[jobId,refresh,active]);

  function open(image:Job) {
    setJob(image);setJobId(image.id);setViewerError('');setNotice('');setPendingFile(null);setRefresh(r=>r+1);
    try{localStorage.setItem(lastId,image.id);}catch{/* Archive remains on disk. */}
  }
  async function importReference(file?:File) {
    if(!file||loadingFile||sending)return;
    if(!reference&&refCount>=MAX_STILL_REFERENCES){setFormError('Retire une référence avant d’ajouter une composition.');return;}
    setLoadingFile(true);setFormError('');
    try{await decoded(file);onReference(file);}
    catch(error){setFormError(error instanceof Error?error.message:'Image illisible.');}
    finally{setLoadingFile(false);}
  }
  async function importExtras(role:StillRole,files:File[]) {
    if(!files.length||loadingFile||sending||!supportsRoles)return;
    if(refCount+files.length>MAX_STILL_REFERENCES){setFormError('Six références maximum au total. Sélectionne moins d’images ou retire une référence.');return;}
    setLoadingFile(true);setFormError('');
    try{
      for(const file of files)await decoded(file);
      setExtras(previous=>[...previous,...files.map(file=>({id:crypto.randomUUID(),file,role,note:''}))]);
    }catch(error){setFormError(error instanceof Error?error.message:'Image illisible.');}
    finally{setLoadingFile(false);}
  }
  function example(key:keyof typeof recipes) {
    if(prompt.trim()){
      setNotice('Le texte est conservé. Vide le champ si tu veux y insérer un exemple.');
      promptRef.current?.focus();return;
    }
    setPrompt(recipes[key]);setLook(key==='decor'?'photo':key==='object'?'concept':'photo');
    setNotice('');promptRef.current?.focus();
  }
  function loadHorrorPrompt(){
    if(!chosenRecipe||sending)return;
    if(prompt.trim()&&prompt!==chosenRecipe.prompt&&!window.confirm('Remplacer la description actuelle par ce préréglage ?'))return;
    setPrompt(chosenRecipe.prompt);
    setFormat(chosenRecipe.format);
    setLook('neutral');
    setFormError('');
    setNotice('Description chargée. Aucun rendu n’a été lancé.');
    promptRef.current?.focus();
  }
  async function loadFilmReference(){
    if(!chosenRecipe||!('ref' in chosenRecipe)||sending||loadingFile)return;
    if(reference&&!window.confirm('Remplacer la référence actuelle par le concept original du film ?'))return;
    setLoadingFile(true);setFormError('');
    try {
      const response=await fetch('/projets/la-serrure/'+chosenRecipe.ref);
      if(!response.ok)throw Error('Concept indisponible. Installe la mise à jour La Serrure ou importe ton dessin depuis ton disque.');
      const blob=await response.blob();
      const f=new File([blob],'La Serrure - '+chosenRecipe.ref,{type:blob.type});
      await decoded(f);
      onReference(f);
      setNotice('Concept chargé en local. Vérifie le cadrage avant le rendu.');
    }catch(error){setFormError(error instanceof Error?error.message:'Impossible de lire ce concept.');}
    finally{setLoadingFile(false);}
  }
  async function generate() {
    if(sending||loadingFile||!prompt.trim()||!modelReady||referenceUnsupported||referenceLimit)return;
    const text=prompt.trim();
    const fixedSeed=seed.trim()===''?undefined:Number(seed);
    if(fixedSeed!==undefined&&(!Number.isInteger(fixedSeed)||fixedSeed<0||fixedSeed>4294967295)){
      setFormError('La graine doit être un entier entre 0 et 4 294 967 295.');return;
    }
    setSending(true);setFormError('');setNotice('');
    try {
      async function upload(file:File){
        const cached=cache.current.get(file);if(cached)return cached;
        const image=await prepImage(file,file.name);
        const reply=await requestJson(await fetch('/api/design/references',{method:'POST',headers:{'Content-Type':'image/png'},body:image.png}),
          'Impossible d’envoyer la référence à ComfyUI.');
        if(typeof reply.name!=='string'||!/^ref-[0-9a-f]{64}\.png$/.test(reply.name))throw Error('ComfyUI n’a pas confirmé la référence.');
        cache.current.set(file,reply.name);return reply.name as string;
      }
      const ref=reference?await upload(reference):undefined;
      const extra_references:{source:string;role:StillRole;note:string}[]=[];
      const used=new Set(ref?[ref]:[]);
      for(const extra of orderedRefs(extras)){
        const source=await upload(extra.file);
        if(used.has(source))throw Error('Une même image est chargée plusieurs fois. Retire le doublon avant le rendu.');
        used.add(source);extra_references.push({source,role:extra.role,note:extra.note});
      }
      const result:Job=await requestJson(await fetch('/api/stills/generate',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({prompt:text,image_format:format,quality,look,seed:fixedSeed,reference:ref,extra_references,model})}),'La génération n’a pas démarré.');
      if(!uuid.test(result.id))throw Error('Identifiant de rendu invalide.');
      libraryRevision.current+=1;
      setJobs(prev=>[result,...prev.filter(j=>j.id!==result.id)]);
      open(result);
    }catch(error){setFormError(error instanceof Error?error.message:'Impossible de générer l’image.');}
    finally{setSending(false);}
  }

  async function useJob(target:'reference'|'video',source:Job,confirmed=false){
    if(loadingFile||sending)return;
    if(target==='reference'&&!reference&&refCount>=MAX_STILL_REFERENCES){setViewerError('Retire une référence avant d’ajouter une composition.');return;}
    if(!confirmed&&((target==='video'&&hasVideoImage)||(target==='reference'&&reference))){
      setPendingFile({target,source});return;
    }
    setPendingFile(null);setLoadingFile(true);setViewerError('');
    try {
      const response=await fetch(keyFor(source));
      if(!response.ok)await requestJson(response,'PNG indisponible.');
      const blob=await response.blob();
      if(blob.type!=='image/png'||!blob.size||blob.size>limits.file)throw Error('Le PNG ne peut pas être réutilisé.');
      const file=new File([blob],`v-studio-image-${source.id.slice(0,8)}.png`,{type:'image/png'});
      if(target==='video')await onSendVideo(file);
      else {
        onReference(file);
        setNotice('PNG placé en référence. Aucune nouvelle génération lancée.');
      }
    }catch(error){setViewerError(error instanceof Error?error.message:'Impossible de reprendre l’image.');}
    finally{setLoadingFile(false);}
  }

  function reuseOptions(source:Job){
    setModel(source.model??defaultModel);setPrompt(source.prompt);setLook(looks.has(source.look)?source.look:neutralLook.id);setFormat(source.image_format);setQuality(source.quality);setSeed(String(source.seed));
    setNotice('Réglages et graine repris. Vérifie les références : elles ne sont pas reprises automatiquement.');
    promptRef.current?.focus();
  }
  return <main className="studio stills-studio" id={mode+'-studio'} tabIndex={-1} hidden={!active}>
    <div className="workspace-title">
      <div><p className="eyebrow"><span/> {horror?'PRÉPRODUCTION · HORS LIGNE':'CRÉATION FIXE · HORS LIGNE'}</p><h1>{horror?'Atelier Horreur':'Atelier images'}</h1>
        <p className="subtitle">{horror?'Fabrique les images clés de ton film : créatures, décors et inserts. ComfyUI calcule sur ce PC, sans service de génération en ligne.':'Crée un décor, un accessoire ou une image de départ à animer. Associe tes personnages, décors et lumières pour composer une image.'}</p></div>
      <span className="stills-model"><Icon name="image" size={16}/> Moteur local · {atomic?"Atomic Chat":"ComfyUI"}</span>
    </div>

    <div className="stills-workspace">
      <section className="panel" aria-labelledby={dom('stills-create')}>
        <div className="panel-head"><div className="section-icon"><Icon name="spark"/></div><div><h2 id={dom('stills-create')}>Créer une image</h2><p>Une image par rendu</p></div></div>
        <form className="stills-form" onSubmit={event=>{event.preventDefault();void generate();}}>
          {horror?<section className="horror-recipes" aria-label="Préréglages d’horreur">
            <label>Préréglage de mise en scène<select value={recipe} onChange={event=>setRecipe(event.target.value)} disabled={sending||loadingFile}>
              {horrorPresets.map(preset=><option key={preset.id} value={preset.id}>{preset.title}</option>)}
            </select></label>
            <p>{chosenRecipe?.hint}</p>
            <div className="stills-actions">
              <button type="button" className="quiet" disabled={sending} onClick={loadHorrorPrompt}>Charger la description</button>
              {chosenRecipe&&'ref' in chosenRecipe&&<button type="button" className="quiet" disabled={sending||loadingFile} onClick={()=>void loadFilmReference()}>Charger le concept de La Serrure</button>}
            </div>
            <p>Tu peux modifier le texte avant de rendre. Le modèle garde ses propres limites de génération.</p>
          </section>:<div className="stills-recipes" role="group" aria-label="Exemples pour commencer">
            <button type="button" className="quiet" onClick={()=>example('decor')}>Exemple décor</button>
            <button type="button" className="quiet" onClick={()=>example('character')}>Exemple personnage</button>
            <button type="button" className="quiet" onClick={()=>example('object')}>Exemple accessoire</button>
          </div>}
          {storyPrompt&&<div className="story-inbox">
            <strong>{horror?'Image clé proposée par l’épisode':'Portrait proposé par le casting'}</strong>
            <p>{storyPrompt}</p>
            {refCount>0&&<p>{horror?'Une référence est déjà chargée. Vérifie qu’elle correspond à ce plan avant de rendre.':'Une image de référence est déjà chargée. Retire-la avant le rendu si elle montre un autre personnage.'}</p>}
            <div className="story-actions">
              <button type="button" className="quiet" disabled={sending} onClick={()=>{
                setPrompt(storyPrompt);setFormat(horror?'landscape':'portrait');setLook(horror?'neutral':'photo');setFormError('');setNotice('Description insérée. Aucun rendu n’a été lancé.');clearStoryPrompt();promptRef.current?.focus();
              }}>{prompt.trim()?'Remplacer la description actuelle':'Utiliser la description'}</button>
              <button type="button" className="quiet" onClick={clearStoryPrompt}>Ignorer</button>
            </div>
          </div>}
          <div className="stills-model-picker">
            <label htmlFor={dom('still-model')}>Modèle de génération</label>
            <select id={dom('still-model')} value={model} disabled={sending||modelsLoading} onChange={event=>{setModel(event.target.value);setFormError('');}}>
              {!selectedModel&&<option value={model}>{modelLabel(model)} · {modelsLoading?'détection…':'non détecté'}</option>}
              <optgroup label="Modèles d’image natifs">
                {models.filter(item=>!item.id.startsWith('sd:')).map(item=><option key={item.id} value={item.id}>{item.label}{item.ready?'':' · composants manquants'}</option>)}
              </optgroup>
              <optgroup label="Moteur externe local">
                <option value={atomicId}>{atomicLabel}{atomicModel.ready?'':' · API non détectée'}</option>
              </optgroup>
              {models.some(item=>item.id.startsWith('sd:'))&&<optgroup label="Checkpoints complets (SD 1.5 / SDXL uniquement)">
                {models.filter(item=>item.id.startsWith('sd:')).map(item=><option key={item.id} value={item.id}>{item.label}</option>)}
              </optgroup>}
            </select>
            <button type="button" className="quiet" disabled={modelsLoading||sending} onClick={()=>void loadModels()}><Icon name="refresh" size={15}/> {modelsLoading?'Détection…':'Actualiser les modèles'}</button>
            {!atomic&&modelsError&&<p className="stills-error" role="alert">{modelsError}</p>}
            {!atomic&&selectedModel?.ready&&<p className="stills-model-file" title={selectedModel.file??''}>Détecté dans ComfyUI : {selectedModel.file}</p>}
            {selectedModel&&!selectedModel.ready&&<p className="stills-error">{atomic?'API locale : ':'Composants manquants : '}{selectedModel.missing.join(', ')}</p>}
            {!selectedModel&&!modelsLoading&&!modelsError&&<p className="stills-error">Ce modèle n’est plus détecté. Sélectionne un modèle installé.</p>}
            {atomic?<div className="stills-atomic-info">
              <strong>{atomicModel.ready?'API locale détectée':'Configuration Atomic Chat'}</strong>
              <p>Dans Atomic Chat, ouvre Images, télécharge ton modèle et clique sur Run. Active Local API Server (127.0.0.1:1337). Le studio utilise uniquement le modèle image actif, jamais un fournisseur cloud.</p>
              <p>FLUX.3 Klein, Qwen-Image 2.1 Turbo et les autres modèles locaux compatibles sont sélectionnés dans Atomic Chat. Les variantes d’encodeur ne garantissent pas une différence visuelle. L’API ne liste pas les modèles d’images ni leurs réglages : seuls le texte, la résolution et la graine sont envoyés.</p>
              <a href="https://atomic.chat/" target="_blank" rel="noreferrer">Ouvrir le site Atomic Chat ↗</a>
              <p>Ferme ComfyUI et Ollama pendant le premier essai. Les références par image ne sont pas prises en charge par cette API locale.</p>
            </div>:model.startsWith('sd:')?<p>Choisis uniquement un checkpoint SD 1.5 ou SDXL complet et standard (pas un inpaint, Turbo, LoRA ou modèle vidéo). La famille ne peut pas être vérifiée par le nom du fichier.</p>:model.includes('9b')?<p>9B est plus gourmand en mémoire. Commence en profil Essai sur le ROG.</p>:model.endsWith('base')?<p>La version Base utilise davantage d’étapes : 20 en Essai, 50 en Détaillée.</p>:model==='z-image-turbo'?<p>Génération depuis le texte seulement dans cet atelier.</p>:<p>Le choix rapide par défaut, compatible avec les références.</p>}
          </div>
          <label>Description de l’image<textarea ref={promptRef} value={prompt} maxLength={1800} required
            onChange={event=>{setPrompt(event.target.value);setNotice('');}} placeholder="Sujet, lieu, cadrage et lumière. Ex. Couloir désert, plan large, néons froids."/></label>
          <div className="stills-file">
            <label htmlFor={dom('still-reference')}>Composition / cadrage (facultatif)</label>
            <input id={dom('still-reference')} ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" disabled={loadingFile||sending||(model==='z-image-turbo'||atomic)||(!reference&&refCount>=MAX_STILL_REFERENCES)}
              onChange={event=>{const file=event.target.files?.[0];event.target.value='';void importReference(file);}}/>
            {reference&&<div className="stills-file-thumb">
              {refUrl&&<img src={refUrl} alt="Référence 1 : composition"/>}
              <strong title={reference.name}>{reference.name}</strong>
              <button type="button" className="icon-btn" aria-label="Retirer la référence" disabled={sending||loadingFile} onClick={()=>onReference(null)}><Icon name="close" size={15}/></button>
            </div>}
            {referenceUnsupported?<p className="stills-error">Ces références ne sont pas compatibles avec ce modèle. Choisis FLUX.2 Klein ou retire les références. Atomic Chat et Z-Image utilisent le texte seul dans cet atelier. Aucune image n’est ignorée.</p>:model.startsWith('sd:')?<p>Le modèle transforme la référence par img2img (intensité 0,65, recadrage centré au format choisi).</p>:<p>Un dessin, une photo ou un PNG du Plateau 3D pour guider le cadrage. Facultatif si tu utilises les catégories « Références par rôle ».</p>}
          </div>
          {referenceLimit&&<p className="stills-error">Six références maximum au total. Retire une image avant de lancer le rendu.</p>}
          <div className="stills-look">
            <label htmlFor={dom('still-look')}>Direction visuelle</label>
            <select id={dom('still-look')} value={look} onChange={event=>setLook(event.target.value)} aria-describedby={dom('still-look-hint')}>
              <option value={neutralLook.id}>{neutralLook.label}</option>
              {lookGroups.map(group=><optgroup key={group.group} label={group.group}>
                {group.presets.map(preset=><option key={preset.id} value={preset.id}>{preset.label}</option>)}
              </optgroup>)}
            </select>
            <p id={dom('still-look-hint')}>{(looks.get(look)??neutralLook).hint}</p>
          </div>
          <div className="stills-form-columns">
            <label>Format de l’image<select value={format} onChange={event=>setFormat(event.target.value as Format)}>
              {(Object.keys(formats) as Format[]).map(id=><option key={id} value={id}>{formats[id]}</option>)}
            </select></label>
            <label>Profil de calcul<select value={quality} onChange={event=>setQuality(event.target.value as Quality)}>
              {(Object.keys(qualities) as Quality[]).map(id=><option key={id} value={id}>{qualities[id]}</option>)}
            </select></label>
          </div>
          <p className="stills-size">{resolution[quality][format]} px · PNG</p>
          <details className="concept-prompts"><summary>Graine et modèles</summary>
            <label>Graine (vide = aléatoire)<input type="number" step={1} min={0} max={4294967295} value={seed} onChange={event=>setSeed(event.target.value)}/></label>
            <p>Garde la même graine pour comparer deux réglages. Le modèle sélectionné et ses composants restent sur ton PC.</p>
          </details>
          <button type="submit" className="primary" disabled={sending||loadingFile||!prompt.trim()||!modelReady||referenceUnsupported||referenceLimit}><Icon name="spark" size={17}/>{sending?'Envoi…':'Générer l’image'}</button>
          {formError&&<p className="stills-error" role="alert">{formError}</p>}
          {notice&&<p className="stills-notice" role="status">{notice}</p>}
        </form>
      </section>

      <div className="stills-right">
          <StillReferenceFields refs={extras} hasComposition={!!reference} busy={sending||loadingFile} enabled={supportsRoles} dom={dom}
            onAdd={(role,files)=>void importExtras(role,files)} onRemove={id=>{setExtras(prev=>prev.filter(item=>item.id!==id));setFormError('');}}
            onNote={(id,note)=>setExtras(prev=>prev.map(item=>item.id===id?{...item,note}:item))}/>

        <section className="panel" aria-labelledby={dom('stills-monitor')}>
          <div className="panel-head" ref={stageTop}><div className="section-icon"><Icon name="image"/></div>
            <div><h2 id={dom('stills-monitor')}>Aperçu de l’image</h2><p>{job?.state==='ready'?'PNG archivé dans le studio':job?.state==='queued'?'Rendu en file ou en cours':'Génère une image ou ouvre la bibliothèque.'}</p></div></div>
          <div className="stills-view" data-ready={job?.state==='ready'}>
            {job?.state==='ready'?<img src={keyFor(job)} alt={job.prompt}/>:<div><Icon name="image" size={29}/>
              <p>{job?.state==='queued'?(job.model===atomicId?'Atomic Chat prépare l’image.':'ComfyUI prépare l’image.'):job?.state==='failed'?'Ce rendu n’a pas produit d’image.':'Tes images apparaissent ici.'}</p></div>}
          </div>
          {job&&<div className="stills-result">
            <p><strong>{job.prompt}</strong></p><p>{resolution[job.quality][job.image_format]} px · {modelLabel(job.model)} · {looks.get(job.look)?.label??'Style d’une autre version'} · Graine {job.seed}</p>{job.model_file&&<p className="stills-model-file">{job.model_file}</p>}
            {!!job.reference_roles?.length&&<p>Références utilisées : {job.reference_roles.map(role=>role==='composition'?'Composition':stillRoles[role as StillRole]?.title??role).join(' · ')}</p>}
            {job.error&&<p className="stills-error" role="alert">{job.error}</p>}
            {job.state==='ready'&&<div className="stills-actions">
              <a href={keyFor(job)} className="quiet" download={`v-studio-image-${job.id.slice(0,8)}.png`}><Icon name="download" size={15}/> Télécharger le PNG</a>
              <button type="button" className="quiet" disabled={loadingFile} onClick={()=>void useJob('reference',job)}>Repartir de cette image</button>
              <button type="button" className="primary" disabled={loadingFile} onClick={()=>void useJob('video',job)}>Utiliser dans Vidéo</button>
              <a className="quiet" href={archivedCreationLink('image',job.id)}>Utiliser dans Réalisation</a>
            </div>}
            <div className="stills-actions"><button type="button" className="quiet" onClick={()=>reuseOptions(job)}>Reprendre les réglages</button>
              {job.state==='queued'&&<button type="button" className="quiet" onClick={()=>setRefresh(r=>r+1)}>Vérifier le rendu</button>}</div>
          </div>}
          {pendingFile&&<div className="stills-confirm" role="group" aria-label="Remplacement de l’image">
            <p>{pendingFile.target==='video'?'Vidéo contient déjà une image de départ.':'Une référence est déjà chargée.'} La remplacer par ce PNG ?</p>
            <div className="stills-actions">
              <button type="button" className="quiet" onClick={()=>setPendingFile(null)}>Annuler</button>
              <button type="button" className="quiet" onClick={()=>void useJob(pendingFile.target,pendingFile.source,true)}>Remplacer l’image</button>
            </div>
          </div>}
          {viewerError&&<p className="stills-error stills-inline-error" role="alert">{viewerError}</p>}
        </section>

        <section className="panel" aria-labelledby={dom('stills-library')}>
          <div className="panel-head"><div className="section-icon"><Icon name="drive"/></div><div><h2 id={dom('stills-library')}>Bibliothèque d’images</h2><p>{horror?'Archives locales partagées avec l’atelier Images.':'PNG conservés dans le dossier data du studio.'}</p></div>
            <button type="button" className="icon-btn stills-refresh" aria-label="Actualiser la bibliothèque d’images" onClick={()=>void load()}><Icon name="refresh" size={15}/></button></div>
          <div className="stills-library">
            {libError&&<p className="stills-error" role="alert">{libError}</p>}
            {!jobs.length&&!libError&&<p>Aucun rendu enregistré pour l’instant.</p>}
            {jobs.length>0&&<ul className="stills-grid">{jobs.map(item=><li key={item.id}>
              <button type="button" className="stills-thumb" aria-pressed={jobId===item.id} onClick={()=>{open(item);stageTop.current?.scrollIntoView({block:'nearest'});}}>
                {item.state==='ready'?<img src={keyFor(item)} alt="" loading="lazy"/>:<span className="stills-thumb-status"><Icon name="image" size={18}/>{item.state==='queued'?'En attente':'Échec'}</span>}
                <span title={item.prompt}>{item.prompt}</span>
              </button></li>)}</ul>}
            {jobs.length>0&&showMore&&<button className="quiet" type="button" onClick={()=>void load(jobs.length)}>Plus d’images</button>}
          </div>
        </section>
      </div>
    </div>
  </main>;
}
