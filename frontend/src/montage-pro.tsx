import {useEffect,useRef,useState} from 'react';
import {assertOkay} from './bridge-common';
import {clock, frameTimeline, type Piece, type Transition} from './montage-model';
import './montage-pro.css';

type Lane='Voix'|'Musique'|'Ambiance';
type Sound={id:string; audio_id:string; title:string; duration:number; lane:Lane; start:number; in_point:number; out_point:number; level:number; fade_in:number; fade_out:number};
type Export={id:string; fingerprint:string; duration:number; resolution:string};
const lanes:Lane[]=['Voix','Musique','Ambiance'];
const options:Record<Transition,string>={cut:'Coupe franche',dissolve:'Fondu enchaîné',black:'Fondu au noir',white:'Fondu au blanc',wipe:'Volet horizontal'};
const base='pva-montage-pro-v1';
const key=(scope?:string)=>scope?base+':'+scope:base;
const api='/api/montage-pro';
function load(scope?:string):{audio:Sound[];last?:Export;resolution:string} {
  try {
    const d=JSON.parse(localStorage.getItem(key(scope))??'{}');
    return {audio:Array.isArray(d.audio)?d.audio.filter((s:Sound)=>s&&typeof s.id==='string'&&typeof s.audio_id==='string'&&lanes.includes(s.lane)&&[s.start,s.in_point,s.out_point,s.duration,s.level,s.fade_in,s.fade_out].every(Number.isFinite)).slice(0,24):[],last:d.last,resolution:['480','720','1080'].includes(d.resolution)?d.resolution:'720'};
  }catch{return {audio:[],resolution:'720'}}
}
function Field({label,value,min=0,max=300,step=.05,onChange}:{label:string;value:number;min?:number;max?:number;step?:number;onChange:(n:number)=>void}){
  return <label className="pro-field">{label}<input type="number" step={step} min={min} max={max} value={Number(value.toFixed(3))} onChange={e=>{if(e.target.value!==''){const n=Number(e.target.value);if(Number.isFinite(n))onChange(Math.max(min,Math.min(max,n)))}}}/></label>
}
export function MontagePro({pieces,scope,active,selected,select,edit,reorder,importVideo,playing,stopRough}:{pieces:Piece[];scope?:string;active:boolean;selected:string;select:(id:string)=>void;edit:(id:string,fields:Partial<Piece>)=>void;reorder:(a:string,b:string)=>void;importVideo:()=>void;playing:boolean;stopRough:()=>void}){
  const [initial]=useState(()=>load(scope));
  const [audio,setAudio]=useState<Sound[]>(initial.audio),[last,setLast]=useState<Export|undefined>(initial.last),[resolution,setResolution]=useState(initial.resolution);
  const [lane,setLane]=useState<Lane>('Voix'),[selectedSound,setSelectedSound]=useState('');
  const [zoom,setZoom]=useState(40),[busy,setBusy]=useState(''),[error,setError]=useState(''),[ready,setReady]=useState<boolean|null>(null),[saved,setSaved]=useState(true);
  const [playhead,setPlayhead]=useState(0);
  const [mixSon,setMixSon]=useState<{id:string;title:string;duration:number}|null>(null);
  useEffect(()=>{if(!active)return;try{const a=JSON.parse(localStorage.getItem('v-studio:sound-mix:1')??'null');setMixSon(a&&typeof a.id==='string'&&typeof a.title==='string'&&Number.isFinite(a.duration)&&a.duration>0?a:null)}catch{setMixSon(null)}},[active]);
  function insertMix(){if(!mixSon||audio.length>=24)return;const a:Sound={id:crypto.randomUUID(),audio_id:mixSon.id,title:mixSon.title,duration:mixSon.duration,lane,start:Math.min(playhead,300),in_point:0,out_point:mixSon.duration,level:1,fade_in:0,fade_out:0};setAudio(x=>[...x,a]);setSelectedSound(a.id);}
  const exact=useRef<HTMLVideoElement>(null), soundInput=useRef<HTMLInputElement>(null);
  const lock=useRef(false);
  const parts=frameTimeline(pieces);
  const total=parts.at(-1)?.end??0;
  const span=Math.max(10,total,...audio.map(a=>a.start+a.out_point-a.in_point));
  const pixels=Math.ceil(span*zoom);
  const current=parts.find(p=>p.piece.id===selected);
  const sound=audio.find(s=>s.id===selectedSound);
  const payload={pieces:pieces.map(p=>({clip_id:p.clip.id,in_point:p.inPoint,out_point:p.outPoint,transition:p.transition??'cut',overlap:p.overlap??.5,level:p.level??1})),audio:audio.map(s=>({audio_id:s.audio_id,start:s.start,in_point:s.in_point,out_point:s.out_point,level:s.level,fade_in:s.fade_in,fade_out:s.fade_out})),resolution};
  const fingerprint=JSON.stringify(payload);
  const fresh=last?.fingerprint===fingerprint;
  useEffect(()=>{try{localStorage.setItem(key(scope),JSON.stringify({audio,last,resolution}));setSaved(true)}catch{setSaved(false)}},[audio,last,resolution,scope]);
  useEffect(()=>{if(!active||playing)exact.current?.pause();if(!active)return;void check()},[active,playing]);
  async function check(){try{const r=await fetch('/api/preview-export/check');setReady((await r.json()).available===true)}catch{setReady(false)}}
  function updateSound(id:string,fields:Partial<Sound>){setAudio(a=>a.map(s=>s.id===id?{...s,...fields}:s))}
  async function uploadSound(files:FileList|null){
    if(!files||lock.current)return;
    const list=Array.from(files).slice(0,24-audio.length);lock.current=true;setBusy('Import audio…');setError('');
    try{
      for(const file of list){
        const r=await fetch(api+'/audio?name='+encodeURIComponent(file.name),{method:'POST',body:file});
        await assertOkay(r,'Import audio impossible.');
        const item=await r.json();
        if(typeof item.id!=='string'||!Number.isFinite(item.duration))throw Error('Audio non confirmé.');
        const s:Sound={id:crypto.randomUUID(),audio_id:item.id,title:item.title,duration:item.duration,lane,start:Math.min(playhead,300),in_point:0,out_point:item.duration,level:lane==='Voix'?1:.35,fade_in:0,fade_out:0};
        setAudio(a=>[...a,s]);setSelectedSound(s.id);
      }
    }catch(e){setError(e instanceof Error?e.message:'Import impossible.')}
    finally{lock.current=false;setBusy('');if(soundInput.current)soundInput.current.value=''}
  }
  async function render(){
    if(lock.current||!pieces.length)return;
    stopRough();exact.current?.pause();lock.current=true;setBusy('Calcul du montage…');setError('');
    try{
      const response=await fetch(api+'/render',{method:'POST',headers:{'Content-Type':'application/json'},body:fingerprint});
      await assertOkay(response,'Calcul du montage impossible.');
      const r=await response.json();
      if(typeof r.id!=='string')throw Error('Export non confirmé.');
      setLast({id:r.id,duration:r.duration,fingerprint,resolution});setPlayhead(0);
    }catch(e){setError(e instanceof Error?e.message:'Calcul impossible.')}
    finally{lock.current=false;setBusy('')}
  }
  function pointerMove(e:React.PointerEvent<HTMLButtonElement>,s:Sound){
    if(busy||e.button!==0)return;
    e.preventDefault();e.stopPropagation();setSelectedSound(s.id);
    const target=e.currentTarget, origin=e.clientX, start=s.start;
    target.setPointerCapture(e.pointerId);
    const move=(event:PointerEvent)=>updateSound(s.id,{start:Math.max(0,Math.min(300,Math.round((start+(event.clientX-origin)/zoom)*24)/24))});
    const end=()=>{target.removeEventListener('pointermove',move);target.removeEventListener('pointerup',end);target.removeEventListener('pointercancel',end)};
    target.addEventListener('pointermove',move);target.addEventListener('pointerup',end);target.addEventListener('pointercancel',end);
  }
  const tooLong=pieces.length>40||pieces.reduce((n,p)=>n+p.outPoint-p.inPoint,0)>300;
  return <section className="panel montage-pro" id="montage-multipiste">
    <div className="panel-head"><div><h2>Montage multipiste</h2><p>{clock(total)} · 24 i/s · {saved?'Projet sauvegardé':'Sauvegarde locale indisponible'}</p></div><div className="pro-controls"><button className="quiet" onClick={importVideo}>+ Importer des MP4</button><label>Zoom <input type="range" min="12" max="120" value={zoom} onChange={e=>setZoom(+e.target.value)}/></label></div></div>
    <div className="pro-toolbar"><label>Piste <select value={lane} onChange={e=>setLane(e.target.value as Lane)}>{lanes.map(l=><option key={l}>{l}</option>)}</select></label><button className="quiet" disabled={!!busy||audio.length>=24||ready!==true} onClick={()=>soundInput.current?.click()}>+ Importer du son</button><input hidden ref={soundInput} type="file" multiple accept=".wav,.mp3,.ogg,.m4a" onChange={e=>void uploadSound(e.target.files)}/>{mixSon&&<button className="quiet" disabled={!!busy||audio.length>=24||ready!==true} onClick={insertMix}>Importer le mix Son</button>}<small>Glisse les sons pour les placer. Glisse un plan sur un autre pour les réordonner.</small></div>
    <div className="pro-scroll">
      <div className="pro-grid" style={{minWidth:pixels+88}}>
        <div className="pro-label">TEMPS</div><div className="pro-ruler" style={{width:pixels}} onClick={e=>{const box=e.currentTarget.getBoundingClientRect();const n=Math.max(0,Math.min(total,(e.clientX-box.left)/zoom));setPlayhead(n);if(exact.current&&fresh)exact.current.currentTime=n}}>
          {Array.from({length:Math.ceil(span/(zoom<30?5:zoom<60?2:1))+1},(_,i)=>i*(zoom<30?5:zoom<60?2:1)).map(t=><span key={t} style={{left:t*zoom}}>{clock(t).split(',')[0]}</span>)}
          <i className="pro-cursor" style={{left:playhead*zoom}}/>
        </div>
        <div className="pro-label">V1 · Plans</div><div className="pro-track pro-video-track" style={{width:pixels}}>
          {parts.map(({piece,start,end,overlap},i)=><button type="button" className={'pro-segment '+(selected===piece.id?'selected':'')} key={piece.id} title={piece.clip.title+' · '+options[piece.transition??'cut']} draggable={!busy} onDragStart={e=>{e.dataTransfer.setData('text/plain',piece.id);e.dataTransfer.effectAllowed='move'}} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const a=e.dataTransfer.getData('text/plain');if(pieces.some(p=>p.id===a))reorder(a,piece.id)}} onClick={()=>{select(piece.id);setSelectedSound('');setPlayhead(start)}} style={{left:start*zoom,width:Math.max(8,(end-start)*zoom),zIndex:i+1}}>{overlap>0&&<b className="pro-cross" style={{width:overlap*zoom}}>◇</b>}<span>{String(i+1).padStart(2,'0')} · {piece.clip.title}</span><small>{clock(end-start)}</small></button>)}
        </div>
        {lanes.map((l,i)=><div className="pro-row" key={l}><div className="pro-label">A{i+1} · {l}</div><div className={'pro-track pro-sound-track lane'+i} style={{width:pixels}}>{audio.filter(s=>s.lane===l).map(s=><button type="button" key={s.id} className={'pro-segment sound '+(s.id===selectedSound?'selected':'')} onPointerDown={e=>pointerMove(e,s)} onClick={()=>setSelectedSound(s.id)} title={s.title} style={{left:s.start*zoom,width:Math.max(8,(s.out_point-s.in_point)*zoom)}}><span>{s.title}</span><small>{Math.round(s.level*100)} % · {clock(s.out_point-s.in_point)}</small></button>)}</div></div>)}
      </div>
    </div>
    <div className="pro-inspectors">
      {current&&<div className="pro-inspector"><h3>Plan · {current.piece.clip.title.slice(0,48)}</h3><label>Transition à l'entrée <select disabled={current===parts[0]||!!busy} value={current.piece.transition??'cut'} onChange={e=>edit(current.piece.id,{transition:e.target.value as Transition})}>{Object.entries(options).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></label><Field label="Durée transition (s)" value={current.piece.overlap??.5} max={3} onChange={overlap=>edit(current.piece.id,{overlap})}/><Field label="Son du plan (%)" min={0} max={100} step={5} value={(current.piece.level??1)*100} onChange={level=>edit(current.piece.id,{level:level/100})}/><small>Chevauchement réel : {current.overlap.toFixed(2)} s. Limité automatiquement à la moitié des plans adjacents.</small></div>}
      {sound&&<div className="pro-inspector"><h3>Audio · {sound.title}</h3><label>Piste <select value={sound.lane} onChange={e=>updateSound(sound.id,{lane:e.target.value as Lane})}>{lanes.map(l=><option key={l}>{l}</option>)}</select></label><Field label="Position (s)" value={sound.start} onChange={start=>updateSound(sound.id,{start})}/><Field label="Début source (s)" value={sound.in_point} max={Math.max(0,sound.out_point-.05)} onChange={in_point=>updateSound(sound.id,{in_point})}/><Field label="Fin source (s)" value={sound.out_point} min={Math.min(sound.duration,sound.in_point+.05)} max={sound.duration} onChange={out_point=>updateSound(sound.id,{out_point})}/><Field label="Volume (%)" value={sound.level*100} max={100} step={5} onChange={v=>updateSound(sound.id,{level:v/100})}/><Field label="Fondu entrée (s)" value={sound.fade_in} max={10} onChange={fade_in=>updateSound(sound.id,{fade_in})}/><Field label="Fondu sortie (s)" value={sound.fade_out} max={10} onChange={fade_out=>updateSound(sound.id,{fade_out})}/><audio controls preload="none" src={api+'/audio/'+sound.audio_id}/><button className="quiet montage-remove" onClick={()=>{setAudio(a=>a.filter(s=>s.id!==sound.id));setSelectedSound('')}}>Retirer de la piste</button></div>}
    </div>
    <div className="pro-export"><h3>Lecture fidèle et export final</h3><p>Le lecteur du haut joue les coupes seules. Calcule ici le montage pour entendre les pistes et voir les transitions exactes. Tout reste sur le PC.</p><div className="pro-controls"><label>Qualité <select value={resolution} onChange={e=>setResolution(e.target.value)}><option value="480">480p · essai</option><option value="720">720p</option><option value="1080">1080p</option></select></label><button className="primary" disabled={!pieces.length||!!busy||ready!==true||tooLong} onClick={()=>void render()}>{busy||'Calculer le montage MP4'}</button>{last&&<a className="quiet" href={api+'/exports/'+last.id+'?download=true'} download="v-studio-montage.mp4">Télécharger le {fresh?'montage':'calcul précédent'}</a>}</div>{tooLong&&<p>Limite : 40 plans, 5 minutes avant transitions.</p>}
    {ready===false&&<p className="montage-error">FFmpeg et FFprobe sont nécessaires. <a href="https://ffmpeg.org/download.html#build-windows" target="_blank" rel="noreferrer">Installation Windows</a> · <button className="quiet" onClick={()=>void check()}>Vérifier à nouveau</button></p>}
    {error&&<p role="alert" className="montage-error">{error}</p>}
    {last&&<div><p>{fresh?'Montage calculé':'Montage précédent : recalcule après tes modifications'} · {clock(last.duration)} · {last.resolution}p</p><video ref={exact} key={last.id} controls preload="metadata" src={api+'/exports/'+last.id} onPlay={stopRough} onTimeUpdate={e=>{if(fresh)setPlayhead(e.currentTarget.currentTime)}} className="pro-final-video"/></div>}
    </div>
  </section>
}
