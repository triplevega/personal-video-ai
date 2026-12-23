import {useEffect,useRef,useState} from 'react';
import {assertOkay} from './bridge-common';
import {Groovebox} from './groovebox';
import {SoundFxRack} from './sound-fx-rack';
import {fxActive} from './sound-fx-model';
import {clamp,mixPayload,makeProject,makeTrack,choir,naturalDuration,trackEnd,soundKey,type SoundProject,type SoundTrack,type AudioAsset,type Room} from './sound-model';
import {clock} from './montage-model';
import './sound-studio.css';

const audioApi='/api/montage-pro/audio';
const handoffKey='v-studio:sound-mix:1';
const rooms:Record<Room,string>={none:'Aucune',studio:'Studio court',room:'Pièce',plate:'Plaque métallique',hall:'Grande salle',tunnel:'Tunnel',warehouse:'Entrepôt',darkhall:'Salle sombre',cathedral:'Cathédrale',cavern:'Caverne'};
function readProjects():{projects:SoundProject[];selected:string}{
 try{const x=JSON.parse(localStorage.getItem(soundKey)??'{}');if(Array.isArray(x.projects)&&x.projects.length&&x.projects.length<=20&&x.projects.every((p:SoundProject)=>typeof p.id==='string'&&typeof p.name==='string'&&Number.isFinite(p.duration)&&p.duration>0&&p.duration<=300&&Array.isArray(p.tracks)&&p.tracks.length<=16))return {projects:x.projects,selected:x.projects.some((p:SoundProject)=>p.id===x.selected)?x.selected:x.projects[0].id};}catch{}
 const p=makeProject();return {projects:[p],selected:p.id};
}
function Field({label,value,min=0,max=300,step=.05,change}:{label:string;value:number;min?:number;max?:number;step?:number;change:(n:number)=>void}){
 return <label className="sound-field">{label}<input type="number" value={Number(value.toFixed(3))} min={min} max={max} step={step} onChange={e=>{if(e.target.value!=='')change(clamp(+e.target.value,min,max))}}/></label>
}
export function SoundStudio(){
 const [initial]=useState(readProjects),[projects,setProjects]=useState(initial.projects),[selected,setSelected]=useState(initial.selected);
 const p=projects.find(x=>x.id===selected)??projects[0];
 const [fxTab,setFxTab]=useState<'space'|'fx'>('space');
 const [trackId,setTrackId]=useState(''),[zoom,setZoom]=useState(30),[cursor,setCursor]=useState(0),[busy,setBusy]=useState(''),[error,setError]=useState(''),[ready,setReady]=useState<boolean|null>(null),[saved,setSaved]=useState(true),[handoff,setHandoff]=useState(false);
 const fileInput=useRef<HTMLInputElement>(null),listen=useRef<HTMLAudioElement>(null),lock=useRef(false);
 const t=p.tracks.find(x=>x.id===trackId);
 const fingerprint=JSON.stringify(mixPayload(p)),fresh=p.last?.fingerprint===fingerprint;
 function patch(fields:Partial<SoundProject>){setProjects(ps=>ps.map(x=>x.id===p.id?{...x,...fields}:x));setHandoff(false)}
 useEffect(()=>{try{localStorage.setItem(soundKey,JSON.stringify({projects,selected}));setSaved(true)}catch{setSaved(false)}},[projects,selected]);
 useEffect(()=>{void check()},[]);
 async function check(){try{const r=await fetch('/api/preview-export/check');setReady((await r.json()).available===true)}catch{setReady(false)}}
 function edit(id:string,fields:Partial<SoundTrack>){setProjects(ps=>ps.map(x=>x.id===p.id?{...x,tracks:x.tracks.map(y=>y.id===id?{...y,...fields}:y)}:x));setHandoff(false)}
 function selectProject(id:string){listen.current?.pause();setSelected(id);setTrackId('');setCursor(0);setHandoff(false)}
 function newProject(){if(projects.length>=20)return;const x=makeProject('Bande-son '+(projects.length+1));setProjects(a=>[...a,x]);selectProject(x.id)}
 async function add(files:File[]){
  if(lock.current||ready!==true)return;
  lock.current=true;setBusy('Import des sons…');setError('');
  try{
   for(const f of files.slice(0,16-p.tracks.length)){
    const r=await fetch(audioApi+'?name='+encodeURIComponent(f.name),{method:'POST',body:f});await assertOkay(r,'Import impossible.');
    const a=await r.json() as AudioAsset;
    if(typeof a.id!=='string'||!Number.isFinite(a.duration)||a.duration<=0)throw Error('Son non confirmé.');
    const x=makeTrack(a,Math.min(cursor,299));setProjects(ps=>ps.map(y=>y.id===p.id?{...y,tracks:[...y.tracks,x],duration:Math.min(300,Math.max(y.duration,x.start+x.out_point))}:y));setTrackId(x.id);
   }
  }catch(e){setError(e instanceof Error?e.message:'Import impossible.')}
  finally{lock.current=false;setBusy('');if(fileInput.current)fileInput.current.value='';setHandoff(false)}
 }
 async function calculate(){
  if(lock.current||!p.tracks.length)return;
  listen.current?.pause();lock.current=true;setBusy('Mixage WAV…');setError('');
  try{const r=await fetch('/api/sound-studio/render',{method:'POST',headers:{'Content-Type':'application/json'},body:fingerprint});await assertOkay(r,'Mixage impossible.');const a=await r.json() as AudioAsset;if(typeof a.id!=='string'||!Number.isFinite(a.duration))throw Error('Mix non confirmé.');patch({last:{...a,fingerprint}});}
  catch(e){setError(e instanceof Error?e.message:'Mixage impossible.')}finally{lock.current=false;setBusy('')}
 }
 function duplicate(){if(!t||p.tracks.length>=16)return;const x={...t,id:crypto.randomUUID(),title:t.title+' · copie'};patch({tracks:[...p.tracks,x]});setTrackId(x.id)}
 function createChoir(){if(!t||p.tracks.length>14)return;const xs=choir(t);patch({tracks:p.tracks.flatMap(x=>x.id===t.id?xs:[x])})}
 function drag(e:React.PointerEvent<HTMLButtonElement>,tr:SoundTrack){
  if(e.button!==0||busy)return;e.preventDefault();setTrackId(tr.id);const el=e.currentTarget,x=e.clientX,start=tr.start;el.setPointerCapture(e.pointerId);
  const move=(ev:PointerEvent)=>edit(tr.id,{start:clamp(Math.round((start+(ev.clientX-x)/zoom)*1000)/1000,0,Math.max(0,300-(tr.out_point-tr.in_point)))});
  const end=()=>{el.removeEventListener('pointermove',move);el.removeEventListener('pointerup',end);el.removeEventListener('pointercancel',end)};
  el.addEventListener('pointermove',move);el.addEventListener('pointerup',end);el.addEventListener('pointercancel',end);
 }
 function transfer(){if(!p.last||!fresh)return;try{localStorage.setItem(handoffKey,JSON.stringify({id:p.last.id,title:p.last.title,duration:p.last.duration}));setHandoff(true)}catch{setError('Le transfert local a échoué. Télécharge le WAV.');}}
 const width=Math.ceil(Math.max(p.duration,10,...p.tracks.map(x=>trackEnd(x,p.duration)))*zoom);
 const tick=zoom<20?5:zoom<40?2:1;
 return <main className="studio sound-studio" id="sound-studio" tabIndex={-1}>
  <header className="sound-head"><p className="sound-kicker">POSTPRODUCTION · AUDIO LOCAL</p><h1>Atelier Son</h1><p>Compose, superpose et façonne les sons de ton film. Aucun cloud, aucun abonnement.</p></header>
  <section className="panel sound-project"><div className="sound-actions"><label>Projet <select value={p.id} disabled={!!busy} onChange={e=>selectProject(e.target.value)}>{projects.map(x=><option value={x.id} key={x.id}>{x.name}</option>)}</select></label><button className="quiet" disabled={!!busy||projects.length>=20} onClick={newProject}>+ Nouveau projet</button><label>Nom <input value={p.name} maxLength={100} disabled={!!busy} onChange={e=>patch({name:e.target.value})}/></label><button className="quiet" disabled={!!busy||projects.length<2} onClick={()=>{if(confirm('Retirer ce projet audio ? Les sons importés restent sur le disque.')){const rest=projects.filter(x=>x.id!==p.id);setProjects(rest);selectProject(rest[0].id)}}}>Retirer le projet</button><small>{saved?'Projet sauvegardé':'Sauvegarde locale indisponible'}</small></div></section>
  <Groovebox busy={!!busy||ready!==true||p.tracks.length>=16} add={add}/>
  <section className="panel sound-timeline"><div className="panel-head"><div><h2>Studio de mixage</h2><p>{clock(p.duration)} · {p.tracks.length}/16 pistes · Position du curseur : {cursor.toFixed(3)} s</p></div><div className="sound-actions"><button className="quiet" disabled={!!busy||ready!==true||p.tracks.length>=16} onClick={()=>fileInput.current?.click()}>+ Importer du son</button><input ref={fileInput} hidden type="file" multiple accept=".wav,.mp3,.ogg,.m4a" onChange={e=>void add(Array.from(e.target.files??[]))}/><label>Zoom <input type="range" min={10} max={100} value={zoom} onChange={e=>setZoom(+e.target.value)}/></label></div></div>
  <div className="sound-scroll"><div className="sound-grid" style={{minWidth:width+175}}>
   <div className="sound-label">TEMPS</div><div className="sound-time" style={{width}} onClick={e=>setCursor(clamp((e.clientX-e.currentTarget.getBoundingClientRect().left)/zoom,0,300))}>{Array.from({length:Math.floor(width/zoom/tick)+1},(_,i)=><span key={i} style={{left:i*tick*zoom}}>{clock(i*tick)}</span>)}<i style={{left:cursor*zoom}}/></div>
   {p.tracks.map((tr,i)=><div className="sound-row" key={tr.id}><div className="sound-label"><button className="quiet track-label" title={tr.title} onClick={()=>setTrackId(tr.id)}>{i+1}. {tr.title}</button><button className={'quiet '+(tr.mute?'mute-on':'')} disabled={!!busy} onClick={()=>edit(tr.id,{mute:!tr.mute})}>{tr.mute?'Muet':'M'}</button></div><div className="sound-lane" style={{width,backgroundSize:(zoom*tick)+'px 100%'}}><button className={'sound-block '+(tr.id===trackId?'selected ':'')+(tr.mute?'muted ':'')+(tr.loop===true?'looped':'')} style={{left:tr.start*zoom,width:Math.max(12,(trackEnd(tr,p.duration)-tr.start)*zoom),backgroundSize:tr.loop===true?Math.max(2,(tr.out_point-tr.in_point)*zoom)+'px 100%':undefined}} title={tr.loop===true?tr.title+' · répété jusqu’à la fin du projet':tr.title} onPointerDown={e=>drag(e,tr)} onClick={()=>setTrackId(tr.id)}><b>{tr.title}</b><small>{tr.loop===true?'↻ '+clock(Math.max(0,trackEnd(tr,p.duration)-tr.start)):clock(tr.out_point-tr.in_point)} · {Math.round(tr.level*100)}% · {tr.room!=='none'?rooms[tr.room]:'sec'}{fxActive(tr.fx)?' · FX':''}</small></button><i style={{left:cursor*zoom}}/></div></div>)}
  </div></div>
  {t&&<div className="sound-inspector"><div className="sound-actions"><h3>Piste sélectionnée</h3><input aria-label="Nom de piste" value={t.title} maxLength={160} disabled={!!busy} onChange={e=>edit(t.id,{title:e.target.value})}/><button className="quiet" disabled={!!busy||p.tracks.length>=16} onClick={duplicate}>Dupliquer</button><button className="quiet" disabled={!!busy||p.tracks.length>14} onClick={createChoir}>Chœur cathédrale (3 voix)</button><button className="quiet" disabled={!!busy} onClick={()=>{patch({tracks:p.tracks.filter(x=>x.id!==t.id)});setTrackId('')}}>Retirer</button></div>
   <fieldset disabled={!!busy}><legend>Montage et mixage</legend><div className="sound-actions">
   <Field label="Position (s)" value={t.start} max={Math.max(0,300-(t.out_point-t.in_point))} step={.005} change={start=>edit(t.id,{start})}/>
   <Field label="Début source (s)" value={t.in_point} max={Math.max(0,t.out_point-.02)} change={in_point=>edit(t.id,{in_point})}/>
   <Field label="Fin source (s)" value={t.out_point} min={t.in_point+.02} max={Math.min(t.duration,300+t.in_point-t.start)} change={out_point=>edit(t.id,{out_point})}/>
   <Field label="Volume (%)" value={t.level*100} max={100} step={1} change={level=>edit(t.id,{level:level/100})}/>
   <Field label="Pan (-100 G / +100 D)" value={t.pan*100} min={-100} max={100} step={5} change={pan=>edit(t.id,{pan:pan/100})}/>
   <Field label="Hauteur (demi-tons)" value={t.pitch} min={-12} max={12} step={.1} change={pitch=>edit(t.id,{pitch})}/>
   <Field label="Fondu entrée (s)" value={t.fade_in} max={10} change={fade_in=>edit(t.id,{fade_in})}/>
   <Field label="Fondu sortie (s)" value={t.fade_out} max={10} change={fade_out=>edit(t.id,{fade_out})}/>
   <label className="sound-loop-choice"><input type="checkbox" checked={t.loop===true} onChange={e=>edit(t.id,{loop:e.target.checked})}/> Boucler jusqu’à la fin du projet</label>
   {t.loop===true&&<small>↻ Extrait de {(t.out_point-t.in_point).toFixed(3)} s répété pendant {Math.max(0,p.duration-t.start).toFixed(3)} s, sans copie. Fondus appliqués au début et à la fin de la piste.</small>}
   </div></fieldset>
   <div className="sound-fx-tabs"><button type="button" className={'quiet '+(fxTab==='space'?'active':'')} aria-pressed={fxTab==='space'} onClick={()=>setFxTab('space')}>Acoustique et réverbération</button><button type="button" className={'quiet '+(fxTab==='fx'?'active':'')} aria-pressed={fxTab==='fx'} onClick={()=>setFxTab('fx')}>Effets {fxActive(t.fx)?'●':''}</button></div>
   {fxTab==='space'?<fieldset disabled={!!busy}><legend>Acoustique et timbre</legend><div className="sound-actions"><button type="button" className="quiet" onClick={()=>edit(t.id,{pitch:-3,lowcut:120,highcut:2900,room:'room',wet:.2})}>Voix radio sombre</button><button type="button" className="quiet" onClick={()=>edit(t.id,{pitch:0,lowcut:20,highcut:20000,room:'none',wet:.25})}>Timbre neutre</button><label>Réverbération <select aria-label="Réverbération" value={t.room} onChange={e=>edit(t.id,{room:e.target.value as Room})}>{Object.entries(rooms).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></label><Field label="Réverbération (%)" value={t.wet*100} max={100} step={5} change={wet=>edit(t.id,{wet:wet/100})}/><Field label="Coupe bas (Hz)" value={t.lowcut} min={20} max={1000} step={20} change={lowcut=>edit(t.id,{lowcut})}/><Field label="Coupe haut (Hz)" value={t.highcut} min={500} max={20000} step={100} change={highcut=>edit(t.id,{highcut})}/><label><input type="checkbox" checked={t.mute} onChange={e=>edit(t.id,{mute:e.target.checked})}/> Muet</label><label>Source originale <audio controls preload="none" src={audioApi+'/'+t.audio_id}/></label></div></fieldset>:<SoundFxRack value={t.fx} busy={!!busy} onChange={fx=>edit(t.id,{fx})}/>}
  </div>}
  <div className="sound-export"><h3>Écoute fidèle et export de la bande-son</h3><div className="sound-actions"><Field label="Durée du mix (s)" value={p.duration} min={1} max={300} step={.01} change={duration=>patch({duration})}/><button className="quiet" disabled={!!busy} onClick={()=>patch({duration:naturalDuration(p)})}>Ajuster à la fin des sons</button><Field label="Master (%)" value={p.master*100} max={100} step={1} change={master=>patch({master:master/100})}/><button className="primary" disabled={!!busy||ready!==true||!p.tracks.some(x=>!x.mute&&x.level>0&&x.start<p.duration)||!p.name.trim()} onClick={()=>void calculate()}>{busy||'Calculer le mix WAV'}</button></div>
  {ready===false&&<p className="montage-error">FFmpeg et FFprobe sont nécessaires. <button className="quiet" onClick={()=>void check()}>Vérifier à nouveau</button></p>}
  {error&&<p role="alert" className="montage-error">{error}</p>}
  {p.last&&<div className="sound-actions"><small>{fresh?'Mix actuel':'Mix précédent · recalculer après modification'}</small><audio ref={listen} controls preload="metadata" src={audioApi+'/'+p.last.id}/><a className="quiet" href={audioApi+'/'+p.last.id} download={p.last.title}>Télécharger WAV</a><button className="quiet" disabled={!fresh||!!busy} onClick={transfer}>Rendre disponible dans Montage</button>{handoff&&<span>Prêt à importer dans <a href="#montage">Montage</a>.</span>}</div>}
  <p className="sound-hint">WAV 48 kHz stéréo, local. Le bouton de calcul applique les effets et le limiteur. Les fichiers sources restent intacts. 5 minutes et 16 pistes par projet.</p></div>
  </section>
 </main>
}
