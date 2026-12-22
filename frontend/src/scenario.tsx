import type {SeriesScenarioTransfer} from './series-model';
import {useEffect,useRef,useState} from 'react';
import {Icon} from './icons';
import {makeFilm,makeShot,uid,withSettings} from './director/project';
import type {Film,Shot} from './director/project';
import './scenario.css';

const modes={synopsis:'Synopsis',bible:'Bible narrative',scenario:'Scénario',dialogues:'Dialogues',casting:'Casting',prompts:'Prompts image / vidéo',decoupage:'Découpage technique'} as const;
type Mode=keyof typeof modes;
type DraftShot={title:string;action:string;framing:Shot['framing'];move:Shot['move'];seconds:2|3|5};
type Outline={scenes:{title:string;intent:string;shots:DraftShot[]}[]};
type Project={id:string;title:string;genre:string;duration:string;concept:string;texts:Partial<Record<Mode,string>>;outline?:Outline;sourceEpisodeId?:string;seriesContext?:string;};
type Proposal={text:string;outline?:Outline};
const key='v-studio:scenario:1';
const initial=():Project=>({id:uid(),title:'Nouveau film',genre:'Science-fiction / thriller',duration:'Court métrage',concept:'',texts:{}});
function load():{projects:Project[];selected:string;locked:boolean}{
  try{const raw=localStorage.getItem(key);if(!raw){const p=initial();return {projects:[p],selected:p.id,locked:false};}
    const data=JSON.parse(raw);
    if(!Array.isArray(data.projects)||!data.projects.length||!data.projects.every((p:Project)=>typeof p.id==='string'&&typeof p.title==='string'&&typeof p.concept==='string'&&p.texts&&typeof p.texts==='object'))throw Error();
    return {projects:data.projects,selected:data.projects.find((p:Project)=>p.id===data.selected)?.id??data.projects[0].id,locked:false};
  }catch{const p=initial();return {projects:[p],selected:p.id,locked:true};}
}
const limit=(s:string,n:number)=>s.slice(0,n);
const detail=(v:unknown)=>typeof v==='string'?v:'La requête n’a pas abouti.';
async function api<T>(url:string,opts?:RequestInit):Promise<T>{const r=await fetch(url,opts);const data=await r.json();if(!r.ok)throw Error(detail(data.detail));return data;}

export function Scenario({active,onFilm,transfer,clearTransfer}:{active:boolean;onFilm:(film:Film)=>void;transfer?:SeriesScenarioTransfer|null;clearTransfer?:()=>void}) {
  const [start]=useState(load);
  const [projects,setProjects]=useState(start.projects);
  const [selected,setSelected]=useState(start.selected);
  const [mode,setMode]=useState<Mode>('synopsis');
  const [model,setModel]=useState('');
  const [models,setModels]=useState<{name:string;size:number}[]>([]);
  const [connection,setConnection]=useState('Ollama non vérifié');
  const [confirmLocal,setConfirmLocal]=useState(false);
  const [instruction,setInstruction]=useState('');
  const [proposal,setProposal]=useState<Proposal|null>(null);
  const [busy,setBusy]=useState(false);
  const [busyModel,setBusyModel]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [saveError,setSaveError]=useState(start.locked);
  const processing=useRef(false);
  const project=projects.find(p=>p.id===selected)??projects[0];
  const savedText=project.texts[mode]??'';
  useEffect(()=>{
    if(start.locked)return;
    try{localStorage.setItem(key,JSON.stringify({projects,selected}));setSaveError(false);}
    catch{setSaveError(true);}
  },[projects,selected,start.locked]);

  async function check(){
    setBusyModel(true);setError('');
    try{
      const data=await api<{models:{name:string;size:number}[]}>('/api/scenario/models');
      setModels(data.models);setModel(v=>data.models.some(m=>m.name===v)?v:(data.models.find(m=>m.name==='qwen3:8b')??data.models[0])?.name??'');
      setConnection(data.models.length?'Ollama connecté · modèles locaux détectés':'Ollama connecté · aucun modèle local détecté');
    }catch(e){setModels([]);setModel('');setConnection('Ollama indisponible');setError(e instanceof Error?e.message:'Connexion impossible.');}
    finally{setBusyModel(false);}
  }
  useEffect(()=>{if(active&&connection==='Ollama non vérifié')void check();},[active]);
  useEffect(()=>{
    if(!active||!transfer||busy||processing.current)return;
    if(start.locked){setError('Le stockage Scénario est illisible. Le dossier Série reste en sécurité.');clearTransfer?.();return;}
    if(proposal&&!window.confirm('Écarter la proposition non validée avant d’ouvrir cet épisode ?')){clearTransfer?.();return;}
    const currentProject=projects.find(p=>p.sourceEpisodeId===transfer.sourceId);
    if(currentProject){
      setProjects(ps=>ps.map(p=>p.id===currentProject.id?{...p,seriesContext:transfer.context}:p));setSelected(currentProject.id);
      setNotice('Épisode ouvert. Contexte Série actualisé ; tes brouillons ne sont pas remplacés.');
    }else{
      if(projects.length>=60){setError('60 projets Scénario maximum. Le dossier Série reste accessible.');clearTransfer?.();return;}
      const p:Project={id:uid(),title:transfer.title,genre:transfer.genre,duration:'Épisode · à définir',concept:transfer.concept,texts:{synopsis:transfer.synopsis,scenario:transfer.scenes,dialogues:transfer.dialogues},sourceEpisodeId:transfer.sourceId,seriesContext:transfer.context};
      setProjects(ps=>[...ps,p]);setSelected(p.id);setNotice('Épisode importé dans un nouveau projet d’écriture. Les autres projets sont conservés.');
    }
    setMode('scenario');setProposal(null);setError('');setInstruction('');clearTransfer?.();
  },[active,transfer,busy]);
  function patch(data:Partial<Project>){setProjects(pp=>pp.map(p=>p.id===project.id?{...p,...data}:p));}
  function select(id:string){if(proposal&&!window.confirm('Écarter la proposition non validée ?'))return;setSelected(id);setProposal(null);setNotice('');setError('');setInstruction('');}
  function choose(m:Mode){if(proposal&&!window.confirm('Écarter la proposition non validée ?'))return;setMode(m);setProposal(null);setNotice('');setError('');}
  async function generate(){
    if(processing.current||!model||!confirmLocal||!project.concept.trim())return;
    if(proposal&&!window.confirm('Remplacer la proposition non validée ?'))return;
    processing.current=true;setBusy(true);setError('');setNotice('');
    const context=[project.seriesContext?'Contexte de la série (notes, pistes et contraintes) :\n'+project.seriesContext:'',Object.entries(project.texts).filter(([k,v])=>k!==mode&&v)
      .map(([k,v])=>modes[k as Mode]+':\n'+limit(v!,4200)).join('\n\n')].filter(Boolean).join('\n\n');
    const current=savedText?'\n\nVersion actuelle à respecter ou retravailler :\n'+limit(savedText,4200):'';
    try{const data=await api<Proposal>('/api/scenario/write',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
      model,mode,title:project.title,genre:project.genre,duration:project.duration,concept:project.concept,
      context:limit(context,11700)+current,instruction,local_confirmed:confirmLocal,
    })});setProposal(data);setNotice('Proposition reçue. Relis-la et valide seulement ce que tu veux garder.');}
    catch(e){setError(e instanceof Error?e.message:'La génération a échoué.');}
    finally{processing.current=false;setBusy(false);}
  }
  function accept(){
    if(!proposal)return;
    if(mode==='decoupage'&&proposal.outline){patch({outline:proposal.outline});}
    else if(mode!=='decoupage'){patch({texts:{...project.texts,[mode]:proposal.text}});}
    setProposal(null);setNotice('Proposition intégrée à ton brouillon.');
  }
  function editOutline(si:number,pi:number,data:Partial<DraftShot>){
    if(!project.outline)return;
    patch({outline:{scenes:project.outline.scenes.map((s,i)=>i===si?{...s,shots:s.shots.map((p,j)=>j===pi?{...p,...data}:p)}:s)}});
  }
  function createFilm(){
    const outline=project.outline;if(!outline?.scenes.length)return;
    if(!window.confirm('Créer un nouveau film dans Réalisation à partir de ce découpage ? Les films existants ne changeront pas.'))return;
    const film=makeFilm(project.title.trim()||'Nouveau film');
    film.style=project.genre+' · '+limit(project.texts.bible||project.concept,450);
    film.scenes=outline.scenes.map(s=>({id:uid(),title:s.title,intent:s.intent,shots:s.shots.map(p=>withSettings(makeShot(p.title),{
      action:p.action,framing:p.framing,move:p.move,seconds:p.seconds,engine:'kandinsky',quality:'fast'
    }))}));
    onFilm(film);
  }
  function download(){
    const text=['# '+project.title,'Genre : '+project.genre,'Durée : '+project.duration,'## Concept\n'+project.concept,...Object.entries(project.texts).map(([m,v])=>'## '+modes[m as Mode]+'\n'+v),
      ...(project.outline?['## Découpage',...project.outline.scenes.flatMap(s=>['### '+s.title,s.intent,...s.shots.map(p=>'- '+p.title+' ('+p.seconds+' s) : '+p.action+' · '+p.framing+' · '+p.move)])]:[])].join('\n\n');
    const url=URL.createObjectURL(new Blob([text],{type:'text/markdown;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='scenario-'+project.title.replace(/[^\p{L}\p{N}-]+/gu,'-')+'.md';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  }

  return <main className="studio writer" id="scenario-studio" hidden={!active} tabIndex={-1}>
    <div className="workspace-title"><div><p className="eyebrow"><span/> ÉCRITURE · HORS LIGNE</p><h1>Scénario</h1><p className="subtitle">Ton univers, tes choix. Ollama propose; tu écris et valides.</p></div><span className="writer-status"><Icon name="drive" size={16}/> {connection}</span></div>
    {saveError&&<p role="alert" className="writer-alert">Sauvegarde du navigateur indisponible. Exporte ton texte avant de fermer.</p>}
    <div className="writer-layout">
      <aside className="panel writer-side"><h2>Films</h2><button className="quiet" disabled={busy||projects.length>=60} onClick={()=>{if(proposal&&!window.confirm('Écarter la proposition non validée ?'))return;const p=initial();setProjects(x=>[...x,p]);setSelected(p.id);setProposal(null);setNotice('');}}>+ Nouveau projet</button>
        {projects.map(p=><button type="button" className="quiet" key={p.id} aria-pressed={p.id===selected} disabled={busy} onClick={()=>select(p.id)}>{p.title||'Sans titre'}</button>)}
        <h2>Écriture</h2>{Object.keys(modes).map(k=><button key={k} className="quiet" aria-pressed={mode===k} disabled={busy} onClick={()=>choose(k as Mode)}>{modes[k as Mode]}</button>)}
      </aside>
      <section className="panel writer-work">
        <div className="writer-head"><h2>{project.title||'Nouveau film'}</h2><button className="quiet" onClick={download}><Icon name="download" size={15}/> Exporter le scénario</button></div>
        <div className="writer-columns">
          <label>Titre<input maxLength={100} value={project.title} disabled={busy} onChange={e=>patch({title:e.target.value})}/></label>
          <label>Genre<input maxLength={100} value={project.genre} disabled={busy} onChange={e=>patch({genre:e.target.value})}/></label>
          <label>Durée visée<input maxLength={100} value={project.duration} disabled={busy} onChange={e=>patch({duration:e.target.value})}/></label>
        </div>
        <label>Concept du film · ce que tu veux raconter<textarea rows={5} maxLength={6000} disabled={busy} value={project.concept} onChange={e=>patch({concept:e.target.value})} placeholder="Décris ton univers, ton personnage et ce que le public doit ressentir."/></label>
        <div className="writer-engine">
          <div className="writer-head"><strong>Ollama · uniquement en local</strong><button className="quiet" disabled={busy||busyModel} onClick={()=>void check()}>Actualiser les modèles</button></div>
          <label>Modèle installé<select value={model} disabled={busy||busyModel} onChange={e=>setModel(e.target.value)}><option value="">Choisir un modèle local</option>{models.map(m=><option key={m.name} value={m.name}>{m.name} · {(m.size/1e9).toFixed(1)} Go</option>)}</select></label>
          <p>Pour le ROG : commence avec un modèle local léger. Ne lance pas un rendu ComfyUI pendant l’écriture. v studio demande à Ollama de décharger le modèle à la fin.</p>
          <details><summary>Activer le mode hors connexion (une fois)</summary><p>Dans PowerShell : <code style={{whiteSpace:'nowrap'}}>setx OLLAMA_NO_CLOUD 1</code>. Quitte complètement Ollama (près de l’horloge) et relance-le. Vérifie que le modèle est déjà téléchargé, par exemple <code>ollama pull qwen3:8b</code> si nécessaire.</p></details>
          <label className="writer-check"><input type="checkbox" checked={confirmLocal} disabled={busy} onChange={e=>setConfirmLocal(e.target.checked)}/> J’ai activé le mode local sans cloud dans Ollama.</label>
        </div>
        <h2>{modes[mode]}</h2>{project.sourceEpisodeId&&<details className="writer-engine"><summary>Contexte lié à la Série (lecture seule)</summary><p>Ouvrir depuis Série actualise ce contexte sans remplacer tes textes d’écriture.</p><textarea aria-label="Contexte Série" rows={8} readOnly value={project.seriesContext??''}/><a href="#series">Retour à la Série</a></details>}
        <label>Direction supplémentaire<textarea rows={2} maxLength={1500} value={instruction} disabled={busy} onChange={e=>setInstruction(e.target.value)} placeholder="Ex. Moins de dialogues, conserver la révélation pour la fin."/></label>
        <div className="stage-actions"><button className="primary" disabled={busy||!model||!confirmLocal||!project.concept.trim()} onClick={()=>void generate()}>{busy?'Ollama écrit…':'Générer une proposition'}</button>
          {busy&&<span role="status">Le calcul peut durer plusieurs minutes.</span>}{!busy&&(!model||!confirmLocal||!project.concept.trim())&&<small>{!model?'Sélectionne un modèle local.':!project.concept.trim()?'Renseigne le concept du film.':'Coche la confirmation du mode local après l’avoir activé.'}</small>}
        </div>
        {error&&<p role="alert" className="writer-alert">{error}</p>}{notice&&<p role="status" className="writer-notice">{notice}</p>}
        {proposal&&<section className="writer-proposal"><h3>Proposition à relire</h3>
          {proposal.outline?<ol>{proposal.outline.scenes.map((s,i)=><li key={i}><strong>{s.title}</strong><p>{s.intent}</p><ul>{s.shots.map((p,j)=><li key={j}>{p.title} · {p.seconds} s : {p.action}</li>)}</ul></li>)}</ol>:
          <textarea aria-label="Proposition de texte" rows={10} value={proposal.text} onChange={e=>setProposal({text:e.target.value})}/>}
          <div className="stage-actions"><button className="quiet" disabled={busy} onClick={accept}>Valider dans le projet</button><button className="quiet" disabled={busy} onClick={()=>setProposal(null)}>Écarter la proposition</button></div>
        </section>}
        {mode==='decoupage'?<section><h3>Découpage validé</h3>
          {project.outline?<>
            {project.outline.scenes.map((s,i)=><section className="writer-scene" key={i}><h3>{s.title}</h3><p>{s.intent}</p>
              {s.shots.map((p,j)=><div className="writer-plan" key={j}><label>Titre du plan<input value={p.title} maxLength={100} disabled={busy} onChange={e=>editOutline(i,j,{title:e.target.value})}/></label><label>Action et intention visuelle<textarea rows={3} value={p.action} maxLength={1200} disabled={busy} onChange={e=>editOutline(i,j,{action:e.target.value})}/></label><label>Durée<select value={p.seconds} onChange={e=>editOutline(i,j,{seconds:Number(e.target.value) as 2|3|5})}>{[2,3,5].map(x=><option key={x}>{x}</option>)}</select></label><small>{p.framing} · {p.move}</small></div>)}</section>)}
            <button type="button" className="primary" disabled={busy} onClick={createFilm}>Créer ce film dans Réalisation</button><p>Ajoute un nouveau film et ses plans, sans lancer de rendu.</p>
          </>:<p>Valide une proposition de découpage pour créer tes plans.</p>}
        </section>:<label>Brouillon validé · tu peux écrire et modifier manuellement<textarea rows={12} maxLength={24000} disabled={busy} value={savedText} onChange={e=>patch({texts:{...project.texts,[mode]:e.target.value}})}/></label>}
      </section>
    </div>
  </main>;
}
