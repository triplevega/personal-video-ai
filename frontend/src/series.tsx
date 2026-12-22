import {useEffect,useRef,useState} from 'react';
import {Icon} from './icons';
import {loadReferenceBoards,saveReferenceBoard} from './reference-library';
import type {ReferenceBoard} from './reference-library';
import {applyWatch,bibleCategories,buildTransfer,cardStatuses,continuityChecks,emptyBible,emptyThread,emptyWatch,episodeCode,episodeStatuses,evidenceTypes,MAX_CARDS,MAX_EPISODES,MAX_VERSIONS,mergeWatch,newEpisode,newSeries,parseSeries,readScenarioRevision,readWatchBulletin,restoreSnapshot,safeUrl,seriesKey,snapshot,sortedEpisodes,threadStates,watchTemplate} from './series-model';
import type {BibleEntry,Episode,SeriesData,SeriesScenarioTransfer,Thread,WatchCard} from './series-model';
import type {ChatTransfer} from './chat-model';
import './series.css';

type Tab='episodes'|'watch'|'bible'|'art'|'continuity';
const tabs:Record<Tab,string>={episodes:'Épisodes',watch:'Veille scientifique',bible:'Bible narrative',art:'Direction artistique',continuity:'Continuité'};
const selectionKey='v-studio:series:selected';
function download(name:string,data:unknown){const u=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
function initial(){try{const raw=localStorage.getItem(seriesKey);return {data:raw?parseSeries(JSON.parse(raw)):null,locked:false,raw};}catch{return {data:null,locked:true,raw:null};}}
function initialSelection(){try{return sessionStorage.getItem(selectionKey)??'';}catch{return '';}}
const formatDate=(s:string)=>{try{return new Date(s).toLocaleString('fr-FR',{dateStyle:'short',timeStyle:'short'});}catch{return s;}};
function Text({label,value,onChange,rows=3,max=24000}:{label:string;value:string;onChange:(s:string)=>void;rows?:number;max?:number}){return <label>{label}<textarea rows={rows} maxLength={max} value={value} onChange={e=>onChange(e.target.value)}/></label>;}
function Line({label,value,onChange,max=200,placeholder=''}:{label:string;value:string;onChange:(s:string)=>void;max?:number;placeholder?:string}){return <label>{label}<input maxLength={max} value={value} placeholder={placeholder} onChange={e=>onChange(e.target.value)}/></label>;}
function Select<T extends string>({label,value,choices,onChange}:{label:string;value:T;choices:readonly T[];onChange:(x:T)=>void}){return <label>{label}<select value={value} onChange={e=>onChange(e.target.value as T)}>{choices.map(x=><option key={x}>{x}</option>)}</select></label>;}
function EpisodeSelect({label,value,onChange,episodes,empty='À définir'}:{label:string;value:string;onChange:(x:string)=>void;episodes:Episode[];empty?:string}){return <label>{label}<select value={value} onChange={e=>onChange(e.target.value)}><option value="">{empty}</option>{episodes.map(e=><option value={e.id} key={e.id}>{episodeCode(e)} · {e.title}</option>)}</select></label>;}

export function Series({onScenario,onDiscussion}:{onScenario:(transfer:SeriesScenarioTransfer)=>void;onDiscussion:(transfer:ChatTransfer)=>void}){
 const [start]=useState(initial);
 const [data,setData]=useState<SeriesData|null>(start.data);
 const [loading,setLoading]=useState(!start.data&&!start.locked);
 const [locked,setLocked]=useState(start.locked);
 const [selection,setSelection]=useState(initialSelection);
 const [tab,setTab]=useState<Tab>('episodes');
 const [notice,setNotice]=useState('');
 const [error,setError]=useState('');
 const [saveError,setSaveError]=useState(false);
 const [watchDraft,setWatchDraft]=useState<WatchCard|null>(null);
 const [watchFilter,setWatchFilter]=useState('all');
 const [bulletin,setBulletin]=useState('');
 const [bibleDraft,setBibleDraft]=useState<BibleEntry|null>(null);
 const [threadDraft,setThreadDraft]=useState<Thread|null>(null);
 const [versionName,setVersionName]=useState('');
 const [boards,setBoards]=useState<ReferenceBoard[]>([]);
 const [boardError,setBoardError]=useState('');
 const [creatingBoard,setCreatingBoard]=useState(false);
 const input=useRef<HTMLInputElement>(null), watchInput=useRef<HTMLInputElement>(null);
 const episodes=data?sortedEpisodes(data):[];
 const episode=episodes.find(e=>e.id===selection)??episodes[0];
 const activeId=episode?.id??'';
 useEffect(()=>{
  if(start.data||start.locked)return;
  let live=true;
  // The privately distributed offline kit may include a local seed. Never upload it.
  fetch('/projets/serie/series.json',{cache:'no-store',credentials:'same-origin'}).then(async r=>{
   if(!r.ok||!r.headers.get('content-type')?.includes('json'))throw Error();
   const raw=await r.text();if(raw.length>4_000_000)throw Error();
   return parseSeries(JSON.parse(raw));
  }).then(s=>{if(live){setData(s);setNotice('Dossier local chargé. Les textes sont des brouillons de développement.');}}).catch(()=>{if(live)setData(newSeries());}).finally(()=>{if(live)setLoading(false);});
  return()=>{live=false;};
 },[]);
 useEffect(()=>{
  if(!data||locked||loading)return;
  try{localStorage.setItem(seriesKey,JSON.stringify(data));setSaveError(false);}
  catch{setSaveError(true);}
 },[data,locked,loading]);
 useEffect(()=>{if(activeId)try{sessionStorage.setItem(selectionKey,activeId);}catch{/* Browser navigation stays usable. */}},[activeId]);
 useEffect(()=>{
  if(tab!=='art')return;
  let live=true;setBoardError('');
  loadReferenceBoards().then(b=>{if(live)setBoards(b.sort((a,b)=>a.title.localeCompare(b.title,'fr')));}).catch(()=>{if(live)setBoardError('Collections locales inaccessibles. Les notes de direction artistique restent utilisables.');});
  return()=>{live=false;};
 },[tab]);
 function mutate(fn:(s:SeriesData)=>SeriesData){setData(s=>s?fn(s):s);}
 function changeEpisode(patch:Partial<Episode>){if(!episode)return;mutate(s=>({...s,episodes:s.episodes.map(e=>e.id===activeId?{...e,...patch}:e)}));}
 function inform(message:string){setNotice(message);setError('');}
 function guard(run:()=>void){try{run();}catch(e){setError(e instanceof Error?e.message:'Action impossible.');setNotice('');}}
 function downloadSeries(){if(data)download('v-studio-serie-'+data.title.replace(/[^\p{L}\p{N}-]+/gu,'-')+'.json',data);}
 async function importProject(file:File|undefined){
  if(!file)return;try{
   if(file.size>4_000_000)throw Error('Dossier trop volumineux (4 Mo maximum).');
   const incoming=parseSeries(JSON.parse(await file.text()));
   if(data&&!window.confirm('Remplacer uniquement le dossier Série actuellement ouvert ? Exporte-le avant si nécessaire. Les collections, films et LoRA restent inchangés.'))return;
   setWatchDraft(null);setBibleDraft(null);setThreadDraft(null);setData(incoming);setSelection(sortedEpisodes(incoming)[0].id);setLocked(false);setLoading(false);inform('Dossier Série importé.');
  }catch(e){setError(e instanceof Error?e.message:'Import impossible.');}
 }
 function addEpisode(season:number){
  if(!data||data.episodes.length>=MAX_EPISODES)return;
  const n=Math.max(0,...data.episodes.filter(e=>e.season===season).map(e=>e.number))+1;if(n>99)return;
  const e=newEpisode(season,n);mutate(s=>({...s,episodes:[...s.episodes,e]}));setSelection(e.id);setTab('episodes');inform('Nouvel épisode ajouté.');
 }
 function addSeason(){if(!data||data.seasons.length>=12||data.episodes.length>=MAX_EPISODES)return;const n=Math.max(...data.seasons.map(s=>s.number))+1;if(n>12)return;const ep=newEpisode(n,1);mutate(s=>({...s,seasons:[...s.seasons,{number:n,title:'Saison '+n}],episodes:[...s.episodes,ep]}));setSelection(ep.id);setTab('episodes');}
 function storeVersion(){
  if(!episode)return;changeEpisode(snapshot(episode,versionName.trim()||'Version '+formatDate(new Date().toISOString())));setVersionName('');inform('Version archivée (8 versions récentes par épisode).');
 }
 function receiveScenario(){
  if(!data||!episode)return;guard(()=>{
   const raw=localStorage.getItem('v-studio:scenario:1');
   const revision=raw?readScenarioRevision(JSON.parse(raw),buildTransfer(data,episode).sourceId):null;
   if(!revision){setError('Aucun texte lié trouvé. Développe cet épisode dans Scénario puis reviens ici.');return;}
   if(Object.entries(revision).every(([k,v])=>episode[k as 'synopsis'|'scenes'|'dialogues']===v)){inform('Les textes sont déjà identiques.');return;}
   if(!window.confirm('Reprendre les textes non vides du projet Scénario lié (synopsis, scènes, dialogues) ? Le brouillon actuel sera archivé avant remplacement.'))return;
   changeEpisode({...snapshot(episode,'Avant reprise de Scénario'),...revision});inform('Textes de Scénario repris. La version précédente est archivée.');
  });
 }
 function saveWatch(){
  if(!data||!watchDraft)return;const w=watchDraft;const url=safeUrl(w.url);
  if(!w.title.trim()||!w.result.trim()){setError('Renseigne le titre et le résultat.');return;}
  if(w.url.trim()&&!url){setError('Le lien doit commencer par http:// ou https://, sans identifiants.');return;}
  if(w.status==='Retenue'&&(!w.episodeId||!w.source.trim()||!url||!w.limit.trim())){setError('Pour retenir une fiche : épisode, source, lien et limites sont nécessaires.');return;}
  const existing=data.watch.some(x=>x.id===w.id);
  if(!existing&&data.watch.length>=MAX_CARDS){setError('Carnet plein.');return;}
  mutate(s=>({...s,watch:existing?s.watch.map(c=>c.id===w.id?{...w,url}:c):[...s.watch,{...w,url}]}));setWatchDraft(null);inform('Fiche enregistrée. Rien n’a été ajouté au scénario automatiquement.');
 }
 function importBulletin(raw:string){
  if(!data)return;guard(()=>{
   if(raw.length>600_000)throw Error('Bulletin trop long.');
   const incoming=readWatchBulletin(JSON.parse(raw),data);
   const merged=mergeWatch(data.watch,incoming);
   mutate(s=>({...s,watch:merged.cards}));setBulletin('');setWatchFilter('all');inform(merged.added+' fiche(s) importée(s), '+merged.duplicates+' doublon(s). Les fiches restent à étudier.');
  });
 }
 function addToEpisode(w:WatchCard){
  if(!data)return;const e=data.episodes.find(e=>e.id===w.episodeId);
  if(!e)return;guard(()=>{
   const updated=applyWatch(e,w);
   if(updated===e){setError('Retenir la fiche, compléter sa source et ses limites, puis renseigner une piste non déjà intégrée.');return;}
   mutate(s=>({...s,episodes:s.episodes.map(x=>x.id===e.id?updated:x)}));
   setSelection(e.id);setTab('episodes');inform('Piste ajoutée au brouillon des scènes. Une version précédente a été gardée.');
  });
 }
 function saveBible(){
  if(!data||!bibleDraft)return;if(!bibleDraft.title.trim()||!bibleDraft.detail.trim()){setError('Renseigne le titre et le contenu.');return;}
  const b=bibleDraft;if(!data.bible.some(x=>x.id===b.id)&&data.bible.length>=100){setError('Bible pleine.');return;}
  mutate(s=>({...s,bible:s.bible.some(x=>x.id===b.id)?s.bible.map(x=>x.id===b.id?b:x):[...s.bible,b]}));setBibleDraft(null);inform('Entrée de bible enregistrée.');
 }
 function saveThread(){
  if(!data||!threadDraft)return;if(!threadDraft.title.trim()||!threadDraft.opened){setError('Renseigne le fil et son épisode d’ouverture.');return;}
  const t=threadDraft;if(!data.threads.some(x=>x.id===t.id)&&data.threads.length>=100){setError('Carnet de continuité plein.');return;}
  mutate(s=>({...s,threads:s.threads.some(x=>x.id===t.id)?s.threads.map(x=>x.id===t.id?t:x):[...s.threads,t]}));setThreadDraft(null);inform('Fil de continuité enregistré.');
 }
 async function createBoard(){
  if(!data||!episode||creatingBoard)return;setCreatingBoard(true);
  try{
   const b:ReferenceBoard={id:crypto.randomUUID(),title:(data.title+' · '+episodeCode(episode)+' · '+episode.title).slice(0,100),brief:episode.art.slice(0,1200),entries:[]};
   await saveReferenceBoard(b);
   setBoards(bs=>[...bs,b]);changeEpisode({boardId:b.id});inform('Collection créée et reliée à ton épisode.');
  }catch{setBoardError('Impossible de créer une collection locale.');}finally{setCreatingBoard(false);}
 }
 const refFile=<input type="file" accept=".json,application/json" hidden ref={input} onChange={e=>{const f=e.currentTarget.files?.[0];e.currentTarget.value='';void importProject(f);}}/>;
 if(loading||!data||!episode)return <main className="studio series" id="series-studio" tabIndex={-1}><div className="workspace-title"><div><p className="eyebrow">DÉVELOPPEMENT · SÉRIE</p><h1>Série</h1></div></div>{refFile}{loading?<p role="status">Ouverture du dossier local…</p>:<div className="panel series-work"><p role="alert">Dossier Série illisible. Il n’a pas été écrasé.</p><button className="quiet" onClick={()=>input.current?.click()}>Importer une sauvegarde JSON</button><button className="quiet" onClick={()=>{if(window.confirm('Créer un nouveau dossier Série vide à la place du dossier illisible ?')){setData(newSeries());setLocked(false);}}}>Créer un dossier vide</button></div>}{error&&<p role="alert">{error}</p>}</main>;
 const episodeName=(id:string)=>{const e=data.episodes.find(x=>x.id===id);return e?episodeCode(e)+' · '+e.title:'À définir';};
 const visibleWatch=data.watch.filter(w=>watchFilter==='all'||(watchFilter==='episode'?w.episodeId===episode.id:w.status===watchFilter));
 const checks=continuityChecks(data);
 return <main className="studio series" id="series-studio" tabIndex={-1}>
  {refFile}
  <div className="workspace-title"><div><p className="eyebrow"><span/> DÉVELOPPEMENT · SÉRIE</p><h1>{data.title}</h1><p className="subtitle">Du fait scientifique au scénario, puis à la réalisation. Rien ne part en ligne.</p></div><div className="series-actions"><button className="quiet" onClick={downloadSeries}><Icon name="download" size={16}/> Sauvegarder le dossier JSON</button><button className="quiet" onClick={()=>input.current?.click()}>Importer un dossier</button></div></div>
  <div className="series-overview"><div><span>SAISONS</span><strong>{data.seasons.length}</strong></div><div><span>ÉPISODES</span><strong>{data.episodes.length}</strong></div><div><span>FICHES DE VEILLE</span><strong>{data.watch.length}</strong></div><div><span>VALIDÉS</span><strong>{data.episodes.filter(e=>e.status==='Validé').length}</strong></div><span className="series-local"><Icon name="drive" size={16}/> {saveError?'Sauvegarde locale impossible':'Brouillon local · moteur non requis'}</span></div>
  {saveError&&<p className="series-error" role="alert">Le navigateur n’a pas pu enregistrer les dernières modifications. Sauvegarde le dossier JSON avant de quitter.</p>}
  {error&&<p className="series-error" role="alert">{error}</p>}{notice&&<p className="series-notice" role="status">{notice}</p>}
  <div className="series-layout">
   <aside className="panel series-side"><p className="eyebrow">01 / SAISONS</p><h2>Développement</h2>
    <div className="series-season-list">{[...data.seasons].sort((a,b)=>a.number-b.number).map(season=><section key={season.number}><h3>S{String(season.number).padStart(2,'0')} · {season.title}</h3>{episodes.filter(e=>e.season===season.number).map(e=><button type="button" className="quiet series-ep" key={e.id} aria-pressed={e.id===activeId} onClick={()=>{setSelection(e.id);setNotice('');}}><span>{episodeCode(e)}</span><strong>{e.title}</strong><small>{e.status==='Validé'?'✓':e.status==='Écriture'?'◐':'○'}</small></button>)}<button className="quiet series-add" disabled={data.episodes.length>=MAX_EPISODES} onClick={()=>addEpisode(season.number)}>+ Épisode</button></section>)}</div>
    <button className="quiet" disabled={data.seasons.length>=12||data.episodes.length>=MAX_EPISODES} onClick={addSeason}>+ Saison</button>
   </aside>
   <div className="series-main">
    <div className="series-tabs" role="group" aria-label="Rubriques">{Object.entries(tabs).map(([v,title])=><button type="button" className="quiet" key={v} aria-pressed={tab===v} onClick={()=>{setTab(v as Tab);setNotice('');setError('');}}>{title}</button>)}</div>
    <section className="panel series-work">
     <header className="series-head"><div><p className="eyebrow">02 / {episodeCode(episode)}</p><h2>{episode.title}</h2><p>{episode.question}</p></div><span className="series-chip">{episode.status}</span></header>
     {tab==='episodes'&&<>
      <div className="series-grid"><Line label="Titre de l’épisode" value={episode.title} onChange={title=>changeEpisode({title})} max={140}/><Select label="Statut du développement" value={episode.status} choices={episodeStatuses} onChange={status=>changeEpisode({status})}/></div>
      <Line label="Question centrale" value={episode.question} onChange={question=>changeEpisode({question})} max={1000}/>
      <Text label="Synopsis de travail" value={episode.synopsis} onChange={synopsis=>changeEpisode({synopsis})} rows={10}/>
      <Text label="Science réelle et extrapolation" value={episode.science} onChange={science=>changeEpisode({science})} rows={4}/>
      <Text label="Scènes et pistes à développer" value={episode.scenes} onChange={scenes=>changeEpisode({scenes})} rows={5}/>
      <Text label="Dialogues" value={episode.dialogues} onChange={dialogues=>changeEpisode({dialogues})} rows={4}/>
      <Text label="Dernière image / relance" value={episode.ending} onChange={ending=>changeEpisode({ending})} rows={3}/>
      <div className="series-box"><h3>Écrire et réaliser</h3><p>Ouvre un projet d’écriture lié à cet épisode ; les brouillons déjà écrits dans Scénario ne seront pas remplacés. Aucune génération ni rendu ne démarre.</p><button className="primary" onClick={()=>onScenario(buildTransfer(data,episode))}><Icon name="notebook" size={16}/> Développer dans Scénario</button><button className="quiet" onClick={()=>{const s=buildTransfer(data,episode);onDiscussion({title:s.title,context:s.context.slice(0,6000)});}}>Discuter de cet épisode avec Ollama</button><button className="quiet" onClick={receiveScenario}>Reprendre les textes depuis Scénario</button><p className="series-muted">Dans Scénario, tu peux ensuite préparer le découpage et créer un film dans Réalisation.</p></div>
      <div className="series-box"><h3>Historique · {episode.versions.length}/{MAX_VERSIONS}</h3><div className="series-grid"><Line label="Nom de la version" value={versionName} onChange={setVersionName} max={150}/><button className="quiet series-end" onClick={storeVersion}>Archiver cette version</button></div>
       {episode.versions.map(v=><div className="series-row" key={v.id}><div><strong>{v.label}</strong><small>{formatDate(v.date)} · {v.title}</small></div><button className="quiet" onClick={()=>{if(window.confirm('Restaurer cette version ? Le brouillon actuel sera archivé avant restauration.')){changeEpisode(restoreSnapshot(episode,v));inform('Version restaurée.');}}}>Restaurer</button></div>)}
      </div>
     </>}
     {tab==='watch'&&<>
      <div className="series-box"><h3>Du bulletin à l’épisode</h3><p>La veille réalisée par ton partenaire reste dans le chat. Importe un bulletin JSON ou crée une fiche à partir d’un article. Les liens ne sont ouverts que si tu cliques dessus.</p>
       <div className="series-actions"><button className="primary" disabled={data.watch.length>=MAX_CARDS} onClick={()=>setWatchDraft(emptyWatch(episode.id))}>+ Nouvelle fiche</button><button className="quiet" onClick={()=>download('modele-bulletin-veille.json',watchTemplate)}>Télécharger le modèle JSON</button><button className="quiet" onClick={()=>watchInput.current?.click()}>Importer un bulletin JSON</button></div>
       <input type="file" accept=".json,application/json" hidden ref={watchInput} onChange={async e=>{const f=e.currentTarget.files?.[0];e.currentTarget.value='';if(!f)return;if(f.size>600_000){setError('Bulletin trop volumineux.');return;}try{importBulletin(await f.text());}catch{setError('Lecture impossible.');}}}/>
       <details><summary>Coller un bulletin JSON</summary><Text label="JSON du bulletin" value={bulletin} onChange={setBulletin} rows={6} max={600000}/><button className="quiet" disabled={!bulletin.trim()} onClick={()=>importBulletin(bulletin)}>Importer les fiches</button></details>
      </div>
      {watchDraft&&<div className="series-box series-editor"><h3>Fiche de veille · édition</h3><Line label="Titre de la découverte" value={watchDraft.title} onChange={title=>setWatchDraft({...watchDraft,title})}/><div className="series-grid"><Line label="Date de publication" value={watchDraft.date} onChange={date=>setWatchDraft({...watchDraft,date})} max={50}/><Select label="Statut scientifique" value={watchDraft.evidence} choices={evidenceTypes} onChange={evidence=>setWatchDraft({...watchDraft,evidence})}/></div>
       <Line label="Source originale" value={watchDraft.source} onChange={source=>setWatchDraft({...watchDraft,source})} max={400}/><Line label="Lien https:// ou http://" value={watchDraft.url} onChange={url=>setWatchDraft({...watchDraft,url})} max={2048}/>
       <Text label="Résultat observé ou proposé" value={watchDraft.result} onChange={result=>setWatchDraft({...watchDraft,result})} max={12000}/><Text label="Limites : ce qui n’est pas démontré" value={watchDraft.limit} onChange={limit=>setWatchDraft({...watchDraft,limit})} max={12000}/><Text label="Proposition de scène ou dialogue" value={watchDraft.proposal} onChange={proposal=>setWatchDraft({...watchDraft,proposal})} max={12000}/>
       <div className="series-grid"><EpisodeSelect label="Épisode concerné" value={watchDraft.episodeId} onChange={episodeId=>setWatchDraft({...watchDraft,episodeId})} episodes={episodes}/><Select label="Décision artistique" value={watchDraft.status} choices={cardStatuses} onChange={status=>setWatchDraft({...watchDraft,status})}/></div><div className="series-actions"><button className="primary" onClick={saveWatch}>Enregistrer la fiche</button><button className="quiet" onClick={()=>setWatchDraft(null)}>Annuler</button></div>
      </div>}
      <label>Afficher les fiches<select value={watchFilter} onChange={e=>setWatchFilter(e.target.value)}><option value="all">Toutes</option><option value="episode">Épisode sélectionné</option>{cardStatuses.map(s=><option key={s}>{s}</option>)}</select></label>
      {visibleWatch.length===0&&<p className="series-muted">Aucune fiche pour ce filtre.</p>}
      {visibleWatch.map(w=><article className="series-box" key={w.id}><div className="series-head"><div><h3>{w.title}</h3><p>{w.date} · {w.evidence} · {episodeName(w.episodeId)}</p></div><span className="series-chip">{w.status}</span></div>
       {w.source&&<p>{safeUrl(w.url)?<a href={safeUrl(w.url)} target="_blank" rel="noopener noreferrer">{w.source} ↗</a>:w.source}</p>}
       <strong>Résultat</strong><p className="series-pre">{w.result}</p><strong>Limites</strong><p className="series-pre">{w.limit||'À compléter'}</p><strong>Piste de scène</strong><p className="series-pre">{w.proposal||'À proposer'}</p><div className="series-actions"><button className="quiet" onClick={()=>setWatchDraft({...w})}>Modifier</button><button className="quiet" disabled={w.status!=='Retenue'||!w.episodeId||!w.proposal.trim()||Boolean(data.episodes.find(e=>e.id===w.episodeId)?.integrated.includes(w.id))} onClick={()=>addToEpisode(w)}>{data.episodes.find(e=>e.id===w.episodeId)?.integrated.includes(w.id)?'Piste intégrée':'Ajouter au brouillon des scènes'}</button></div></article>)}
     </>}
     {tab==='bible'&&<>
      <div className="series-box"><h3>Identité du projet</h3><Line label="Nom de la série" value={data.title} onChange={title=>mutate(s=>({...s,title}))} max={140}/><Line label="Genre" value={data.genre} onChange={genre=>mutate(s=>({...s,genre}))} max={100}/><Text label="Concept global" value={data.concept} onChange={concept=>mutate(s=>({...s,concept}))} rows={5}/>
       {data.seasons.map(season=><Line key={season.number} label={'Thème de la saison '+season.number} value={season.title} onChange={title=>mutate(s=>({...s,seasons:s.seasons.map(x=>x.number===season.number?{...x,title}:x)}))} max={140}/>)}
      </div>
      <div className="series-head"><h3>Éléments d’univers, personnages et révélations</h3><button className="quiet" disabled={data.bible.length>=100} onClick={()=>setBibleDraft(emptyBible())}>+ Entrée</button></div>
      {bibleDraft&&<div className="series-box series-editor"><Line label="Nom / règle" value={bibleDraft.title} onChange={title=>setBibleDraft({...bibleDraft,title})}/><div className="series-grid"><Select label="Catégorie" value={bibleDraft.category} choices={bibleCategories} onChange={category=>setBibleDraft({...bibleDraft,category})}/><Select label="État" value={bibleDraft.state} choices={['Piste','Canon']} onChange={state=>setBibleDraft({...bibleDraft,state})}/></div><Text label="Description et contraintes" value={bibleDraft.detail} onChange={detail=>setBibleDraft({...bibleDraft,detail})} rows={5} max={12000}/><EpisodeSelect label="Révélation prévue (facultative)" value={bibleDraft.reveal} onChange={reveal=>setBibleDraft({...bibleDraft,reveal})} episodes={episodes}/><div className="series-actions"><button className="primary" onClick={saveBible}>Enregistrer l’entrée</button><button className="quiet" onClick={()=>setBibleDraft(null)}>Annuler</button></div></div>}
      {data.bible.map(b=><article className="series-box" key={b.id}><div className="series-head"><div><p className="eyebrow">{b.category}</p><h3>{b.title}</h3></div><span className="series-chip">{b.state}</span></div><p className="series-pre">{b.detail}</p>{b.reveal&&<small>Révélation : {episodeName(b.reveal)}</small>}<button className="quiet" onClick={()=>setBibleDraft({...b})}>Modifier</button></article>)}
      <p className="series-muted">Les fiches en piste restent des propositions. Seules tes décisions deviennent canon.</p>
     </>}
     {tab==='art'&&<>
      <Text label="Cadrage artistique, casting, décors, lumière et matières" value={episode.art} onChange={art=>changeEpisode({art})} rows={10}/>
      <div className="series-box"><h3>Planche de références liée à l’épisode</h3>{boardError&&<p role="alert">{boardError}</p>}
       <label>Collection<select value={episode.boardId} onChange={e=>changeEpisode({boardId:e.target.value})}><option value="">Aucune collection liée</option>{boards.map(b=><option key={b.id} value={b.id}>{b.title} · {b.entries.length} images</option>)}{episode.boardId&&!boards.some(b=>b.id===episode.boardId)&&<option value={episode.boardId}>Collection liée introuvable</option>}</select></label>
       <div className="series-actions"><button className="quiet" disabled={creatingBoard} onClick={()=>void createBoard()}>{creatingBoard?'Création…':'Créer une collection pour cet épisode'}</button><a className="quiet" href={episode.boardId?'#references?collection='+encodeURIComponent(episode.boardId):'#references'}>Ouvrir les Références</a><a className="quiet" href="#images">Atelier images</a><a className="quiet" href="#plateau">Plateau 3D</a><a className="quiet" href="#lora">Casting / LoRA</a></div>
       <p>Les images restent dans Références. Le dossier Série contient le lien local vers la planche, pas les images ; exporte la planche séparément.</p>
      </div>
     </>}
     {tab==='continuity'&&<>
      <div className="series-box"><h3>Vérifications de structure</h3><p>Contrôles mécaniques, pas une analyse automatique du sens des dialogues : révélation après introduction, fils résolus, sources des fiches retenues.</p>{checks.length?<ul className="series-checks">{checks.map((m,i)=><li key={i}>{m}</li>)}</ul>:<p className="series-notice">Aucune incohérence structurelle détectée. Relis toujours les raccords narratifs et les contradictions de fond.</p>}</div>
      <div className="series-head"><h3>Fils narratifs et questions ouvertes</h3><button className="quiet" disabled={data.threads.length>=100} onClick={()=>setThreadDraft(emptyThread(episode.id))}>+ Fil narratif</button></div>
      {threadDraft&&<div className="series-box series-editor"><Line label="Fil / événement" value={threadDraft.title} onChange={title=>setThreadDraft({...threadDraft,title})}/><div className="series-grid"><EpisodeSelect label="Introduction" value={threadDraft.opened} episodes={episodes} onChange={opened=>setThreadDraft({...threadDraft,opened})}/><EpisodeSelect label="Révélation (facultative)" value={threadDraft.reveal} episodes={episodes} onChange={reveal=>setThreadDraft({...threadDraft,reveal})}/></div><Select label="État" value={threadDraft.state} choices={threadStates} onChange={state=>setThreadDraft({...threadDraft,state})}/><Text label="Indices, conséquences et points à vérifier" value={threadDraft.notes} onChange={notes=>setThreadDraft({...threadDraft,notes})} rows={5} max={12000}/><div className="series-actions"><button className="primary" onClick={saveThread}>Enregistrer le fil</button><button className="quiet" onClick={()=>setThreadDraft(null)}>Annuler</button></div></div>}
      {data.threads.map(t=><article className="series-box" key={t.id}><div className="series-head"><h3>{t.title}</h3><span className="series-chip">{t.state}</span></div><p>Introduit : {episodeName(t.opened)} · Révélation : {episodeName(t.reveal)}</p><p className="series-pre">{t.notes}</p><button className="quiet" onClick={()=>setThreadDraft({...t})}>Modifier</button></article>)}
     </>}
    </section>
   </div>
  </div>
 </main>;
}
