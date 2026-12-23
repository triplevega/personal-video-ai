import { useEffect, useRef, useState } from 'react';
import { makeSerrure, serrureTemplate } from './serrure';
import { makeEpisode, episodeTemplate } from './episode';
import { EpisodePanel } from './episode-panel';
import { Storyboard } from './storyboard';
import { TakeReview } from "./take-review";
import { Continuity } from "./continuity";
import type { MontageDelivery } from "../montage-model";
import { Icon } from '../icons';
import { AtelierLibrary, fetchStill } from './atelier-library';
import { uuidPattern } from '../creation-bridge';
import type { Creation } from '../creation-bridge';
import { Choices, Direction, Keyframe, Picture, RenderSettings, World } from './panels';
import { approvedMontageClip, archiveUrl, compilePrompt, example, makeFilm, makeShot, moveShot, readWorkspace, saveWorkspace, uid, withSettings } from './project';
import type { Asset, Film, Scene, Shot, Take, Workspace } from './project';
import { json, renderShot } from './engine';
import { makeQuote, modelLabel, renderRunway, RunwayConfirm, RunwaySettings, runwayLabels, runwayResolution } from './runway-cloud';
import type { Credentials, Quote } from './runway-cloud';
import type { TrainedKandinsky } from '../kandinsky-training';
import { WanRapidControls } from './wan-rapid';
import { KandinskyLoRA } from './kandinsky-lora';
import './style.css';

const phaseNames:Record<Take['phase'],string>={queued:'En attente',running:'Calcul en cours',stopping:'Arrêt demandé',completed:'Prise disponible',failed:'Échec du rendu',cancelled:'Prise arrêtée'};
const pending=(take:Take)=>['queued','running','stopping'].includes(take.phase);
const indexLabel=(index:number)=>String(index+1).padStart(2,'0');
const selectedTake=(shot:Shot)=>shot.takes.find(t=>t.id===shot.selectedTake && t.phase==='completed') || shot.takes.find(t=>t.phase==='completed');
const findImage=(film:Film,id?:string)=>film.assets.find(a=>a.id===id)?.image;

export function Realisation({active,transfer,trained,clearTrained,toMontage,onEpisodeStill,scenarioFilm,clearScenarioFilm}:{active:boolean;transfer:string;trained:TrainedKandinsky|null;clearTrained:()=>void;toMontage:(clip:MontageDelivery)=>void;onEpisodeStill:(prompt:string)=>void;scenarioFilm:Film|null;clearScenarioFilm:()=>void}){
  const [ws,setWs]=useState<Workspace|null>(null);
  const [saveError,setSaveError]=useState(false);
  const [tab,setTab]=useState<'direction'|'images'|'rendu'|'film'|'elements'|'ateliers'|'review'|'storyboard'|'episode'|'continuity'>(transfer?'ateliers':'direction');
  useEffect(()=>{
    if(active&&transfer){setTab('ateliers');setQuote(null);}
  },[active,transfer]);
  const [loadingTemplate,setLoadingTemplate]=useState(false);
  const [notice,setNotice]=useState('');
  const [sending,setSending]=useState(false);
  const [preview,setPreview]=useState<'story'|'take'>('story');
  const [guides,setGuides]=useState(true);
  const [playing,setPlaying]=useState(false);
  const [quote,setQuote]=useState<Quote|null>(null);
  const [credentials,setCredentials]=useState<Credentials>({configured:false,memory_only:false});
  const serialSave=useRef(Promise.resolve());
  const requestLock=useRef(false);
  const busyPolling=useRef(false);
  const [pollIssue,setPollIssue]=useState('');
  const videoRef=useRef<HTMLVideoElement>(null);

  useEffect(()=>{
    let active=true;
    void readWorkspace().then(x=>{if(active)setWs(x||example());}).catch(()=>{if(active){setWs(example());setSaveError(true);}});
    void json<Credentials>('/api/runway/session').then(data=>{if(active)setCredentials(data);}).catch(()=>{});
    return ()=>{active=false;};
  },[]);
  useEffect(()=>{
    if(!ws)return;
    const snapshot=ws;
    serialSave.current=serialSave.current.then(()=>saveWorkspace(snapshot)).then(()=>setSaveError(false),()=>setSaveError(true));
  },[ws]);

  useEffect(()=>{
    if(!active||!ws||!scenarioFilm||saveError)return;
    const draft=scenarioFilm;
    const first=draft.scenes[0];
    if(!first?.shots.length)return;
    setWs(current=>current?{films:current.films.some(f=>f.id===draft.id)?current.films:[...current.films,draft],filmId:draft.id,sceneId:first.id,shotId:first.shots[0].id}:current);
    setPlaying(false);setQuote(null);setPreview('story');setNotice('Film ajouté depuis Scénario. Aucun rendu lancé.');
    clearScenarioFilm();
  },[active,ws,scenarioFilm,saveError]);

  const film=ws?.films.find(f=>f.id===ws.filmId);
  const scene=film?.scenes.find(s=>s.id===ws?.sceneId);
  const shot=scene?.shots.find(s=>s.id===ws?.shotId);
  const take=shot?selectedTake(shot):undefined;
  const shotIndex=scene?.shots.findIndex(s=>s.id===shot?.id)??0;
  const jobs=ws?.films.flatMap(f=>f.scenes.flatMap(s=>s.shots.flatMap(p=>p.takes.filter(pending).map(t=>t.id)))).join('|')||'';

  const cloudPending=ws?.films.some(f=>f.scenes.some(s=>s.shots.some(p=>p.takes.some(t=>t.engine==='runway' && pending(t)))))??false;
  useEffect(()=>{
    if(!jobs)return;
    let active=true;
    let timer:ReturnType<typeof setTimeout>;
    let misses=0;
    const controller=new AbortController();
    const delay=()=>cloudPending?Math.min(30_000,6100*2**Math.min(misses,2))+Math.random()*550:2250;
    async function poll(){
      if(busyPolling.current){if(active)timer=setTimeout(()=>void poll(),delay());return;}
      busyPolling.current=true;
      try{
        const results=await Promise.all(jobs.split('|').map(async id=>{
          try{const r=await json<{status:string;reason?:string;note?:string}>('/api/jobs/'+encodeURIComponent(id),{signal:controller.signal});
            const status=r.status==='no_video'?'failed':r.status;
            if(!(status in phaseNames))return null;
            return {id,phase:status as Take['phase'],note:r.reason==='out_of_memory'?'Mémoire GPU insuffisante. Essaie Rapide.':r.status==='no_video'?'ComfyUI n’a produit aucun MP4.':r.note};
          }catch{return null;}
        }));
        if(!active)return;
        misses=results.some(v=>!v)?misses+1:0;
        setPollIssue(misses?(cloudPending?'Suivi indisponible. Vérifie la clé et la connexion ; la prise peut continuer dans Runway.':'Suivi temporairement indisponible. Le rendu peut continuer dans son moteur local.'):'');
        const changes=results.filter(v=>v!==null);
        if(changes.length)setWs(prev=>{
          if(!prev)return prev;
          let changed=false;
          const films=prev.films.map(f=>({...f,scenes:f.scenes.map(s=>({...s,shots:s.shots.map(p=>({...p,takes:p.takes.map(t=>{
            const next=changes.find(v=>v.id===t.id);
            if(!next||!pending(t)||(next.phase===t.phase&&next.note===t.note)||(t.phase==='stopping' && ['running','queued'].includes(next.phase)))return t;
            changed=true;return {...t,...next};
          })}))}))}));
          return changed?{...prev,films}:prev;
        });
      }finally{busyPolling.current=false;if(active)timer=setTimeout(()=>void poll(),delay());}
    }
    void poll();
    return ()=>{active=false;controller.abort();clearTimeout(timer);};
  },[jobs,cloudPending]);

  function select(f:Film,s:Scene,p:Shot,stop=true){
    if(stop)setPlaying(false);
    setQuote(null);
    setWs(current=>current?{...current,filmId:f.id,sceneId:s.id,shotId:p.id}:current);
    setNotice('');if(stop)setPreview('story');
  }
  function forward(){
    if(!film||!scene){setPlaying(false);return;}
    const next=scene.shots[shotIndex+1];
    if(!next){setPlaying(false);return;}
    select(film,scene,next,false);
  }
  useEffect(()=>{
    if(!playing||!shot)return;
    if(take){
      void videoRef.current?.play().catch(()=>{setPlaying(false);setNotice('La lecture du clip a été bloquée. Lance-le depuis le moniteur.');});
      return;
    }
    const timer=setTimeout(forward,shot.seconds*1000);
    return ()=>clearTimeout(timer);
  },[playing,shot?.id,take?.id]);

  useEffect(()=>{
    if(!active){
      videoRef.current?.pause();
      setPlaying(false);setQuote(null);
    }
  },[active]);
  useEffect(()=>{
    if(!active||!trained||!shot||!film||!scene)return;
    setQuote(null);setTab('rendu');setPlaying(false);
    setWs(old=>old?{...old,films:old.films.map(f=>f.id!==film.id?f:{...f,scenes:f.scenes.map(s=>s.id!==scene.id?s:{
      ...s,shots:s.shots.map(p=>p.id!==shot.id?p:withSettings(p,{engine:'kandinsky',kandinskyVariant:'base',kandinskyLora:trained.id,kandinskyLoraStrength:0.8,kandinskyLoraToken:trained.token}))
    })})}:old);
    setNotice('LoRA entraîné sélectionné. Vérifie ton plan avant de le lancer.');
    clearTrained();
  },[active,trained,shot?.id,film?.id,scene?.id]);
  if(!ws||!film||!scene||!shot)return <main id="realisation-studio" tabIndex={-1} className="studio" hidden={!active}><p role="status">Ouverture de Réalisation…</p></main>;
  const chosenFilm=film,chosenScene=scene,chosenShot=shot;
  const patchFilm=(patch:Partial<Film>)=>setWs(old=>old?{...old,films:old.films.map(f=>f.id===chosenFilm.id?{...f,...patch}:f)}:old);
  const patchScene=(patch:Partial<Scene>)=>setWs(old=>old?{...old,films:old.films.map(f=>f.id===chosenFilm.id?{...f,scenes:f.scenes.map(s=>s.id===chosenScene.id?{...s,...patch}:s)}:f)}:old);
  function mutateShot(apply:(s:Shot)=>Shot){
    return setWs(old=>old?{...old,films:old.films.map(f=>f.id===chosenFilm.id?{...f,scenes:f.scenes.map(s=>s.id===chosenScene.id?{...s,shots:s.shots.map(p=>p.id===chosenShot.id?apply(p):p)}:s)}:f)}:old);
  }
  function patchShot(patch:Partial<Shot>){setQuote(null);mutateShot(s=>withSettings(s,patch));}
  function newFilm(){
    if(ws!.films.length>=12){setNotice('Limite de 12 films dans cet atelier.');return;}
    const f=makeFilm('Nouveau film');
    setPlaying(false);setPreview('story');setNotice('');setQuote(null);
    setWs(old=>old?{films:[...old.films,f],filmId:f.id,sceneId:f.scenes[0].id,shotId:f.scenes[0].shots[0].id}:old);
    setTab('film');
  }
  async function openSerrure(){
    const existing=ws!.films.find(f=>f.template===serrureTemplate);
    if(existing){select(existing,existing.scenes[0],existing.scenes[0].shots[0]);setTab('storyboard');return;}
    if(loadingTemplate)return;
    if(ws!.films.length>=12){setNotice('Limite de 12 films dans cet atelier.');return;}
    setLoadingTemplate(true);
    try {
      const f=await makeSerrure();
      const scene=f.scenes[0];
      setWs(old=>old&&old.films.length<12&&!old.films.some(item=>item.template===serrureTemplate)
        ?{films:[...old.films,f],filmId:f.id,sceneId:scene.id,shotId:scene.shots[0].id}:old);
      setTab('storyboard');setPreview('story');setPlaying(false);setQuote(null);setNotice('');
    } catch (issue) {setNotice(issue instanceof Error?issue.message:'Impossible d’ouvrir La Serrure.');}
    finally {setLoadingTemplate(false);}
  }
  async function openEpisode(){
    const previous=ws!.films.find(f=>f.template===episodeTemplate);
    if(previous){
      if(film?.id!==previous.id)select(previous,previous.scenes[0],previous.scenes[0].shots[0]);
      setTab('episode');setPlaying(false);setQuote(null);return;
    }
    if(loadingTemplate)return;
    if(ws!.films.length>=12){setNotice('Limite de 12 films dans cet atelier.');return;}
    setLoadingTemplate(true);
    try {
      const f=await makeEpisode(), first=f.scenes[0];
      setWs(old=>old&&old.films.length<12&&!old.films.some(item=>item.template===episodeTemplate)
        ?{films:[...old.films,f],filmId:f.id,sceneId:first.id,shotId:first.shots[0].id}:old);
      setTab('episode');setPreview('story');setPlaying(false);setQuote(null);setNotice('');
    }catch{setNotice('Impossible d’ouvrir l’épisode.');}
    finally{setLoadingTemplate(false);}
  }
  function newScene(){
    if(chosenFilm.scenes.length>=40){setNotice('Limite de 40 scènes par film.');return;}
    const newScene:Scene={id:uid(),title:'Scène '+indexLabel(chosenFilm.scenes.length),intent:'',shots:[makeShot()]};
    patchFilm({scenes:[...chosenFilm.scenes,newScene]});select(chosenFilm,newScene,newScene.shots[0]);setTab('film');
  }
  function addShot(copy=false){
    if(chosenScene.shots.length>=40){setNotice('Limite de 40 plans par scène.');return;}
    const newShot=copy?{...chosenShot,id:uid(),title:chosenShot.title+' · copie',sample:undefined,takes:[],selectedTake:undefined,approvedTake:undefined,animaticSlot:undefined}:makeShot('Plan '+indexLabel(chosenScene.shots.length));
    patchScene({shots:[...chosenScene.shots,newShot]});select(chosenFilm,chosenScene,newShot);setTab('direction');
  }
  function removeShot(){
    if(chosenScene.shots.length<=1||chosenShot.takes.some(pending)||requestLock.current)return;
    if(!window.confirm('Retirer ce plan du découpage ? Ses MP4 archivés ne seront pas supprimés.'))return;
    const shots=chosenScene.shots.filter(p=>p.id!==chosenShot.id);
    patchScene({shots});select(chosenFilm,chosenScene,shots[Math.max(0,shotIndex-1)]);
  }
  function updateAsset(id:string,patch:Partial<Asset>){
    setWs(old=>old?{...old,films:old.films.map(f=>f.id===chosenFilm.id?{...f,assets:f.assets.map(a=>a.id===id?{...a,...patch}:a)}:f)}:old);
  }
  function addElement(){
    if(chosenFilm.assets.length>=80){setNotice('Limite de 80 éléments par film.');return;}
    patchFilm({assets:[...chosenFilm.assets,{id:uid(),kind:'Personnage',name:'Nouvel élément',notes:''}]});
  }
  async function importImage(file:File,tie?:'start'|'end',assetId?:string){
    if(chosenFilm.assets.length>=80&&!assetId){setNotice('Limite de 80 éléments par film.');return;}
    if(!['image/png','image/jpeg','image/webp'].includes(file.type)||!file.size||file.size>10_000_000){setNotice('Choisis un PNG, JPEG ou WebP de moins de 10 Mo.');return;}
    if(chosenFilm.assets.reduce((n,a)=>n+(a.id!==assetId?(a.image?.size||0):0),file.size)>80_000_000){setNotice('Limite de 80 Mo d’images par film.');return;}
    try{const bitmap=await createImageBitmap(file);bitmap.close();}
    catch{setNotice('Cette image est illisible.');return;}
    if(assetId){updateAsset(assetId,{image:file});setNotice('Image liée à l’élément.');return;}
    const asset:Asset={id:uid(),kind:'Image',name:file.name.replace(/\.[^.]+$/,'').slice(0,70),notes:'',image:file};
    setWs(old=>old?{...old,films:old.films.map(f=>{
      if(f.id!==chosenFilm.id || f.assets.length>=80 || f.assets.reduce((n,a)=>n+(a.image?.size||0),file.size)>80_000_000)return f;
      return {...f,assets:[...f.assets,asset],scenes:tie?f.scenes.map(s=>s.id===chosenScene.id?{...s,shots:s.shots.map(p=>p.id===chosenShot.id?{...p,[tie]:asset.id}:p)}:s):f.scenes};
    })}:old);
    setNotice('Image ajoutée au film.');
  }
  async function useCreationImage(creation:Creation,key:'start'|'end') {
    const sourceKey=creation.source+':'+creation.id;
    const oldAsset=chosenFilm.assets.find(a=>a.sourceKey===sourceKey);
    if(chosenShot[key] && chosenShot[key]!==oldAsset?.id && !window.confirm('Remplacer cette image clé dans le plan ? Le fichier original sera conservé.'))return;
    if(oldAsset?.image){patchShot({[key]:oldAsset.id});setPreview('story');setNotice('Image de l’atelier réutilisée dans ce plan.');return;}
    const file=await fetchStill(creation);
    if(chosenFilm.assets.length>=80 || chosenFilm.assets.reduce((n,a)=>n+(a.image?.size||0),file.size)>80_000_000)throw new Error('La bibliothèque de ce film est pleine.');
    const bitmap=await createImageBitmap(file);bitmap.close();
    const name=creation.title.trim().slice(0,70)||file.name;
    const asset:Asset={id:uid(),kind:'Image',name,notes:creation.caption?.slice(0,300)||'',image:file,sourceKey};
    setWs(old=>old?{...old,films:old.films.map(f=>{
      if(f.id!==chosenFilm.id)return f;
      const already=f.assets.find(a=>a.sourceKey===sourceKey);
      if(!already&&(f.assets.length>=80||f.assets.reduce((n,a)=>n+(a.image?.size||0),file.size)>80_000_000))return f;
      return {...f,assets:already?f.assets:[...f.assets,asset],scenes:f.scenes.map(s=>s.id===chosenScene.id?{...s,shots:s.shots.map(p=>p.id===chosenShot.id?{...p,[key]:already?.id||asset.id}:p)}:s)};
    })}:old);
    setQuote(null);setPreview('story');
    setNotice(key==='start'?'Image de l’atelier placée au départ du plan.':'Image de l’atelier placée en fin de plan.');
  }
  function useCreationClip(creation:Creation){
    if(creation.source!=='Vidéo'||!uuidPattern.test(creation.id))return;
    if(chosenShot.takes.length>=30&&!chosenShot.takes.some(t=>t.id===creation.id)){setNotice('Ce plan contient déjà 30 prises.');return;}
    const entry:Take={id:creation.id,phase:'completed',created:Date.now(),engine:'archive',modelLabel:'Atelier Vidéo',prompt:creation.title};
    mutateShot(p=>({...p,selectedTake:creation.id,takes:p.takes.some(t=>t.id===creation.id)?p.takes:[entry,...p.takes]}));
    setQuote(null);setPlaying(false);setPreview('take');setNotice('Clip lié comme prise. Le MP4 original reste dans la bibliothèque.');
  }
  async function launch(confirmed?:Quote){
    if(chosenShot.engine==='runway'&&!confirmed){
      setNotice('');setTab('rendu');
      if(!credentials.configured){setNotice('Ajoute une clé Runway Dev pour cette session.');return;}
      try{setQuote(makeQuote(chosenFilm,chosenScene,chosenShot));}
      catch(error){setNotice(error instanceof Error?error.message:'Impossible de préparer ce rendu Runway.');}
      return;
    }
    if(requestLock.current||jobs||chosenShot.takes.length>=30||chosenShot.blackFrame)return;
    requestLock.current=true;setNotice('');setSending(true);setPlaying(false);setQuote(null);
    try{
      const result=confirmed?await renderRunway(confirmed):await renderShot(chosenFilm,chosenScene,chosenShot);
      mutateShot(s=>({...s,takes:[result,...s.takes]}));
      setTab('rendu');
    }catch(error){setNotice(error instanceof Error?error.message:'Impossible de lancer le rendu.');}
    finally{requestLock.current=false;setSending(false);}
  }
  async function cancel(take:Take){
    try{
      const r=await json<{status:'cancelled'|'stopping'}>('/api/jobs/'+encodeURIComponent(take.id)+'/cancel',{
        method:'POST',headers:{'Content-Type':'application/json'},body:'{}',
      });
      mutateShot(s=>({...s,takes:s.takes.map(t=>t.id===take.id&&pending(t)?{...t,phase:r.status}:t)}));
    }catch(error){setNotice(error instanceof Error?error.message:'Impossible d’arrêter cette prise.');}
  }
  function exportPlans(){
    const lines=['# '+chosenFilm.title,'',chosenFilm.style,'Palette : '+chosenFilm.palette];
    chosenFilm.scenes.forEach((s,i)=>{
      lines.push('','## Scène '+indexLabel(i)+' · '+s.title);
      s.shots.forEach((p,j)=>{
        lines.push('','### '+indexLabel(j)+' · '+p.title,'',p.blackFrame?'Noir au montage.':compilePrompt(chosenFilm,s,p),
          (p.holdSeconds??p.seconds)+' s au montage'+(p.blackFrame?'':' · ≈ '+p.seconds+' s par essai IA'));
        if(p.soundCue)lines.push('Son : '+p.soundCue);
        if(p.keyCue)lines.push('Image clé : '+p.keyCue);
      });
    });
    const blob=new Blob([lines.join('\n')+'\n'],{type:'text/markdown;charset=utf-8'});
    const url=URL.createObjectURL(blob), a=document.createElement('a');
    a.href=url;a.download='v-studio-decoupage.md';a.click();setTimeout(()=>URL.revokeObjectURL(url),15_000);
    setNotice('Découpage téléchargé. Les MP4 restent dans la bibliothèque du studio.');
  }
  const mainImage=findImage(film,shot.start);
  const showVideo=!!take && (preview==='take'||playing);
  const mainButtons=[['storyboard','Storyboard'],['direction','Caméra'],['images','Images clés'],['rendu','Rendu'],['review','Prises'],['continuity','Continuité'],['film','Film'],['elements','Éléments'],['ateliers','Créations']] as const;
  const firstActive=shot.takes.find(pending);
  const showingEpisode=tab==='episode'&&film.template===episodeTemplate;
  return <main className="studio director" id="realisation-studio" aria-labelledby="realisation-title" tabIndex={-1} hidden={!active}>
    <div className="workspace-title">
      <div><p className="eyebrow"><span/> ESPACE DE TRAVAIL</p><h1 id="realisation-title">Réalisation</h1><p className="subtitle">Découpe ton film en scènes, cadre tes plans et réutilise les images et vidéos de tes ateliers.</p></div>
      <button type="button" className="quiet" onClick={exportPlans}><Icon name="download" size={16}/> Exporter le découpage</button>
    </div>
    <div className="d-toolbar">
      <div className="d-project"><label htmlFor="d-film">FILM</label><select id="d-film" value={film.id} onChange={event=>{
        const f=ws.films.find(x=>x.id===event.target.value)!;select(f,f.scenes[0],f.scenes[0].shots[0]);if(tab==='episode')setTab(f.template===episodeTemplate?'episode':'storyboard');
      }}>{ws.films.map(f=><option key={f.id} value={f.id}>{f.title||'Sans titre'}</option>)}</select><button title="Nouveau film" onClick={newFilm}>+</button></div>
      <button onClick={()=>void openSerrure()} disabled={loadingTemplate}>{loadingTemplate?'Ouverture…':'Ouvrir La Serrure'}</button>
      <button onClick={()=>void openEpisode()} disabled={loadingTemplate}>La première respiration</button>
      <a className="quiet" href={'#montage?film='+encodeURIComponent(film.id)}>Montage du film</a>
    </div>
    {saveError&&<p className="d-banner" role="alert">La sauvegarde locale est indisponible. Télécharge le découpage avant de fermer.</p>}
    <div className="d-work">
      <nav className="d-navigation" aria-label="Découpage des scènes">
        <div className="d-section-head"><div className="d-kicker">01 / DÉCOUPAGE</div><h2>Scènes</h2></div>
        {film.scenes.map((s,i)=><div className="d-scene" key={s.id}>
          <button className={s.id===scene.id?'current':''} onClick={()=>select(film,s,s.shots[0])}><span>{indexLabel(i)}</span><strong>{s.title||'Scène sans titre'}</strong></button>
          {s.id===scene.id&&<ol>{s.shots.map((p,j)=><li key={p.id}><button className={p.id===shot.id?'current':''} aria-current={p.id===shot.id?'true':undefined} onClick={()=>select(film,s,p)}><span>P{indexLabel(j)}</span>{p.title||'Plan sans titre'}{p.takes.some(t=>t.phase==='completed')&&<i title="Prise disponible"/>}</button></li>)}</ol>}
        </div>)}
        <button className="d-dashed" onClick={newScene}>+ Nouvelle scène</button>
        <div className="d-nav-note"><Icon name="notebook" size={15}/><span>Les films sont enregistrés dans ce navigateur.</span></div>
      </nav>
      <div className="d-center">
        <div className="d-center-head"><div><div className="d-kicker">SCÈNE {indexLabel(film.scenes.indexOf(scene))} <span> / </span> PLAN {indexLabel(shotIndex)}</div><h2>{shot.title||'Plan sans titre'}</h2></div><div className="d-monitor-controls"><button aria-pressed={guides} onClick={()=>setGuides(!guides)} title="Afficher ou masquer la grille">Grille</button><button aria-pressed={preview==='take'} disabled={!take||tab==='review'||tab==='continuity'||tab==='storyboard'||showingEpisode} onClick={()=>{setPlaying(false);setPreview(preview==='story'?'take':'story');}}>Prise</button></div></div>
        {showingEpisode?<EpisodePanel film={film} shot={shot} onPlan={(s,p)=>select(film,s,p)}
          onImage={()=>shot.keyCue?onEpisodeStill(shot.keyCue):setTab('images')}
          onRender={()=>setTab('rendu')} onTakes={()=>setTab('review')}/>:tab==='storyboard'?<Storyboard key={shot.id} film={film} shot={shot} onPlan={(s,p)=>select(film,s,p)} onEdit={patchShot}/>:tab==='continuity'?<Continuity key={film.id} film={film} currentId={shot.id}/>:tab==='review'?<TakeReview key={shot.id} shot={shot}
          onApprove={id=>patchShot({approvedTake:id,selectedTake:id})}
          onSend={()=>{const clip=approvedMontageClip(film,scene,shot);if(clip)toMontage(clip);}}/>:<section className="d-monitor" aria-label="Moniteur">
          <div className={'d-frame '+shot.format}>
            {showVideo?<video ref={videoRef} key={take!.id} src={archiveUrl(take!.id)} controls playsInline onEnded={()=>{if(playing)forward();}} onError={()=>{setPlaying(false);setNotice('Cette prise est introuvable dans les archives locales.');}}/>:(shot.blackFrame?<div className="is-black-frame" aria-label="Coupe au noir"/>:<Picture file={mainImage} sample={shot.sample}/>)}
            {guides&&!showVideo&&<div className="d-guides" aria-hidden="true"><div/><div/><div/><div/></div>}
            {!showVideo&&<div className="d-frame-badge">{mainImage?'IMAGE DE DÉPART':shot.sample?'ILLUSTRATION DE DÉMO':'MONITEUR'}</div>}
          </div>
          <div className="d-monitor-foot"><span><i/> {showVideo?'PRISE LOCALE':playing?'ANIMATIQUE':mainImage?'RÉFÉRENCE':'PRÉVISUALISATION'}</span><span>{shot.lens} MM <b>·</b> {shot.aperture} <b>·</b> ≈ {shot.seconds} S</span></div>
        </section>}
        <div className="d-action">
          <label className="d-field"><span>Action à l’écran</span><textarea rows={2} placeholder="Décris ce que fait le personnage et ce qui change dans le cadre…" maxLength={1700} value={shot.action} onChange={event=>patchShot({action:event.target.value})}/></label>
          <details className="d-prompt"><summary>Voir le prompt complet envoyé au moteur</summary><pre>{compilePrompt(film,scene,shot)}</pre></details>
        </div>
        <div className="d-strip-head"><div><span className="d-kicker">02 / PLANS</span><strong>Story-board</strong></div><button disabled={tab==='review'||tab==='continuity'||tab==='storyboard'||showingEpisode} onClick={()=>{if(playing){videoRef.current?.pause();setPlaying(false);return;}setPlaying(true);}}><Icon name={playing?'pause':'play'} size={15}/>{playing?'Arrêter':'Lire la scène'}</button></div>
        <div className="d-strip" aria-label="Plans de la scène">
          {scene.shots.map((p,j)=><button key={p.id} className={'d-card '+(p.id===shot.id?'active':'')} aria-pressed={p.id===shot.id} onClick={()=>select(film,scene,p)}><div className="d-card-art"><Picture file={findImage(film,p.start)} sample={p.sample}/><span>P{indexLabel(j)}</span></div><div className="d-card-meta"><strong>{p.title||'Sans titre'}</strong><small>{selectedTake(p)?'MP4':'≈ '+p.seconds+' s'}</small></div></button>)}
          <button className="d-addcard" onClick={()=>addShot()}>+<span>Ajouter un plan</span></button>
        </div>
      </div>
      <aside className="d-inspector" aria-label="Panneau de réalisation">
        <div className="d-section-head"><div className="d-kicker">03 / RÉALISATION</div><h2>Direction</h2></div>
        <div className="d-tabs" role="group" aria-label="Sections de réalisation">{(film.template===episodeTemplate?[['episode','Épisode'] as const,...mainButtons]:mainButtons).map(([id,label])=><button key={id} aria-pressed={tab===id} onClick={()=>{setTab(id);if(id==='review'||id==='continuity'||id==='storyboard'||id==='episode'){videoRef.current?.pause();setPlaying(false);setQuote(null);}}}>{label}</button>)}</div>
        <div className="d-inspector-body">
        {showingEpisode&&<p className="d-hint">Parcours les cinq scènes. Modifie le minutage ou les repères sonores dans Storyboard.</p>}
        {tab==='direction'&&<>
          <label className="d-field"><span>Nom du plan</span><input value={shot.title} maxLength={70} onChange={e=>patchShot({title:e.target.value})}/></label>
          <Direction shot={shot} change={patchShot}/>
          <div className="d-row"><button onClick={()=>patchScene({shots:moveShot(scene,shot.id,-1).shots})} disabled={shotIndex<=0} title="Déplacer avant">←</button><button onClick={()=>patchScene({shots:moveShot(scene,shot.id,1).shots})} disabled={shotIndex>=scene.shots.length-1} title="Déplacer après">→</button><button onClick={()=>addShot(true)}>Dupliquer</button><button onClick={removeShot} disabled={scene.shots.length<2||sending||!!firstActive}>Retirer</button></div>
        </>}
        {tab==='images'&&<>
          <Keyframe label="Image de départ" id={shot.start} assets={film.assets} onChange={id=>patchShot({start:id})} onImport={file=>void importImage(file,'start')}/>
          <Keyframe label="Image de fin" id={shot.end} assets={film.assets} onChange={id=>patchShot({end:id})} onImport={file=>void importImage(file,'end')}/>
          <p className="d-hint">Ces images viennent de ta bibliothèque locale. Les illustrations de démo ne sont jamais envoyées au moteur.</p>
          <a className="d-link" href="#images">Ouvrir l’atelier Images</a>
        </>}
        {tab==='rendu'&&<>
          <RenderSettings shot={shot} change={patchShot}/>
          {shot.engine==='kandinsky'&&<KandinskyLoRA key={shot.id+'-'+(shot.kandinskyVariant??'distill')} shot={shot} change={patchShot}/>}
          {shot.engine==='wan_rapid'&&<WanRapidControls key={shot.id} shot={shot} change={patchShot}/>}
          {shot.engine==='runway'&&<RunwaySettings shot={shot} change={patchShot} credentials={credentials} update={value=>{setQuote(null);setCredentials(value);}} onError={setNotice}/>}
          <div className="d-takes"><h3>Prises du plan</h3>
            {!shot.takes.length&&<p className="d-hint">Pas encore de prise. Lance un rendu quand ton plan est prêt.</p>}
            {shot.takes.map((t,i)=><div key={t.id} className="d-take"><div><strong>Prise {shot.takes.length-i}</strong><small>{phaseNames[t.phase]} · {t.modelLabel||(t.engine==='archive'?'Archive':runwayLabels[t.engine])}</small>{t.note&&<small>{t.note}</small>}</div>
              {t.phase==='completed'?<><button aria-pressed={t.id===take?.id} onClick={()=>{patchShot({selectedTake:t.id});setPlaying(false);setPreview('take');}}>Voir</button><a href={archiveUrl(t.id)} download={shot.title+'.mp4'} aria-label="Télécharger la prise"><Icon name="download" size={14}/></a></>:pending(t)&&t.engine!=='runway'&&t.phase!=='stopping'?<button onClick={()=>void cancel(t)}>Arrêter</button>:null}
            </div>)}
          </div>
        </>}
        {tab==='review'&&<p className="d-hint">Valide une prise dans le comparateur. « Ajouter au montage » remplace le plan provisoire s’il existe. Sinon, la prise est ajoutée à la fin de la séquence.</p>}
        {tab==='ateliers'&&<AtelierLibrary key={transfer} transfer={transfer} onImage={useCreationImage} onClip={useCreationClip}/>}
        {tab==='film'&&<World film={film} scene={scene} patchFilm={patchFilm} patchScene={patchScene}/>}
        {tab==='elements'&&<>
          <p className="d-hint">Coche les éléments à reprendre dans le prompt du plan. Une image ne devient référence visuelle que si tu l’affectes dans Images clés.</p>
          <button className="d-dashed" onClick={addElement}>+ Nouvel élément</button>
          {film.assets.map(a=><details className="d-element" key={a.id}><summary><span>{a.kind}</span><strong>{a.name||'Sans nom'}</strong></summary>
            {a.kind!=='Image'&&<><label className="d-check"><input type="checkbox" checked={shot.uses.includes(a.id)} onChange={e=>patchShot({uses:e.target.checked?[...shot.uses,a.id]:shot.uses.filter(id=>id!==a.id)})}/> Utiliser dans ce plan</label><Choices label="Type" value={a.kind} options={['Personnage','Décor','Accessoire']} onChange={v=>updateAsset(a.id,{kind:v as Asset['kind']})}/></>}
            <label className="d-field"><span>Nom</span><input value={a.name} maxLength={70} onChange={e=>updateAsset(a.id,{name:e.target.value})}/></label>
            <label className="d-field"><span>Repères de continuité</span><textarea rows={2} maxLength={350} value={a.notes} onChange={e=>updateAsset(a.id,{notes:e.target.value})}/></label>
            {a.image&&<Picture file={a.image}/>}
            <label className="d-upload">Associer une image<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void importImage(file,undefined,a.id);}}/></label>
          </details>)}
        </>}
        </div>
        <div className="d-submit">{notice&&<p role="status">{notice}</p>}{pollIssue&&jobs&&<p role="status">{pollIssue}</p>}
          {quote&&<RunwayConfirm quote={quote} onConfirm={()=>void launch(quote)} onCancel={()=>setQuote(null)}/>}
          {!quote&&<button className="primary d-primary" onClick={()=>void launch()} disabled={sending||!!jobs||!!shot.blackFrame||(shot.engine==='wan_rapid'&&(!shot.start||!!shot.end))||!shot.action.trim()||shot.takes.length>=30}><Icon name="spark" size={17}/>{shot.blackFrame?'Coupe au noir · pas de rendu':sending?'Envoi…':jobs?'Rendu en cours…':shot.engine==='runway'?'Préparer le rendu Runway':'Générer le plan'}</button>}
          <small>{shot.engine==='runway'?modelLabel(shot)+' · '+runwayResolution(shot)+' · en ligne':runwayLabels[shot.engine]+' · '+(shot.quality==='fast'?'Rapide':shot.quality==='detailed'?'Détaillée':'HD expérimental')} · ≈ {shot.seconds} s</small></div>
      </aside>
    </div>
    <footer className="studio-footer"><span><Icon name="drive" size={15}/> Découpage enregistré dans ce navigateur</span><span>{film.scenes.length} scène(s) · {film.scenes.reduce((n,s)=>n+s.shots.length,0)} plan(s)</span></footer>
  </main>;
}
