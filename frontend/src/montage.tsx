import { useEffect, useMemo, useRef, useState } from 'react';
import { readWorkspace } from './director/project';
import { serrureTemplate } from './director/serrure';
import { Icon } from './icons';
import { MontagePro } from './montage-pro';
import { assertOkay } from './bridge-common';
import { MontageBridges } from './workshop-bridges';
import { clipUrl, clock, locate, maxPieces, mediaDuration, minSpan, readSequence, slicesFor, storeSequence, validClip } from './montage-model';
import type { Clip, MontageDelivery, Piece, Slice } from './montage-model';
import './montage.css';

function TrimInput({ label, value, max, apply }: { label: string; value: number; max: number; apply: (next: number) => void }) {
  const format = (number: number) => String(Math.round(number * 100) / 100);
  const [field,setField] = useState(format(value));
  useEffect(() => { setField(format(value)); }, [value]);
  return <label className="trim-input">{label}<span><input type="number" step=".01" min="0" max={max} value={field}
    onChange={event=>setField(event.target.value)} onBlur={() => {
      if (field.trim() && Number.isFinite(Number(field)) && Number(field) !== Number(format(value))) apply(Number(field));
      setField(format(value));
    }} onKeyDown={event=>{ if(event.key==='Enter') event.currentTarget.blur(); }}/><small>s</small></span></label>;
}

export function Montage({active,scope,delivery,clearDelivery}:{active:boolean;scope?:string;delivery:MontageDelivery|null;clearDelivery:()=>void}) {
  const [pieces,setPieces] = useState(()=>readSequence(scope));
  const [films,setFilms]=useState<{id:string;title:string;template?:string}[]>([]);
  const film=films.find(f=>f.id===scope);
  const [library,setLibrary] = useState<Clip[]>([]);
  const [libraryError,setLibraryError] = useState('');
  const [query,setQuery] = useState('');
  const [adding,setAdding] = useState('');
  const addLock=useRef(false);
  const inputVideo=useRef<HTMLInputElement>(null);
  const [importNotice,setImportNotice]=useState('');
  const [error,setError] = useState('');
  const [saved,setSaved] = useState(true);
  const [silent,setSilent] = useState(false);
  const [elapsed,setElapsed] = useState(0);
  const [playing,setPlaying] = useState(false);
  const [cursor,setCursor] = useState({ id:pieces[0]?.id ?? '', source:pieces[0]?.inPoint ?? 0 });
  const video = useRef<HTMLVideoElement>(null);
  const wanted = useRef(cursor.id);
  const playIntent = useRef(false);
  const cursorSource = useRef(cursor.source);
  const slices = useMemo(() => slicesFor(pieces),[pieces]);
  const current = slices.find(piece=>piece.id===cursor.id);
  const total = slices.at(-1)?.end ?? 0;
  const upcoming = current ? slices[slices.indexOf(current)+1] : undefined;

  async function loadLibrary() {
    setLibraryError('');
    try {
      const result = await fetch('/api/montage/clips');
      if(!result.ok) throw new Error();
      const data: unknown = await result.json();
      if(!Array.isArray(data)) throw new Error();
      setLibrary(data.filter(validClip));
    } catch { setLibraryError('La bibliothèque locale ne répond pas. Réessaie après avoir démarré le studio.'); }
  }

  function playState(yes: boolean) {
    playIntent.current = yes;
    setPlaying(yes);
    if (!yes) video.current?.pause();
  }

  useEffect(() => {
    if (active) {
      void loadLibrary();
      void readWorkspace().then(x=>setFilms(x?.films.map(({id,title,template})=>({id,title,template}))??[])).catch(()=>{});
    }
    else {
      playIntent.current = false;
      setPlaying(false);
      video.current?.pause();
    }
  },[active]);

  useEffect(() => {
    try { storeSequence(pieces,scope); setSaved(true); }
    catch { setSaved(false); }
  },[pieces]);

  function resume(element: HTMLVideoElement, id: string) {
    if (!playIntent.current || wanted.current!==id || video.current!==element || element.seeking) return;
    void element.play().catch(() => {
      if (wanted.current===id && video.current===element && !element.seeking && playIntent.current) {
        playState(false); setError('La lecture a été interrompue. Clique sur Lecture pour reprendre.');
      }
    });
  }

  function prime(element: HTMLVideoElement, id: string) {
    if(wanted.current!==id || !element.readyState) return;
    const target = Math.min(cursorSource.current, element.duration);
    if (Math.abs(element.currentTime-target)>.009) element.currentTime = target;
    else resume(element,id);
  }

  useEffect(() => {
    if (cursor.id && video.current) prime(video.current,cursor.id);
  },[cursor]);

  function point(part: Slice | undefined, offset=0) {
    const id = part?.id ?? '';
    if (wanted.current !== id) video.current?.pause();
    wanted.current=id;
    cursorSource.current=part ? part.inPoint+offset : 0;
    setElapsed(part ? part.start+offset : 0);
    setCursor({ id, source:cursorSource.current });
  }

  function next(part: Slice) {
    if (!playIntent.current || wanted.current!==part.id) return;
    const following=slices[slices.findIndex(piece=>piece.id===part.id)+1];
    if(following) { point(following); return; }
    playState(false);
    setElapsed(total);
  }

  useEffect(() => {
    if(!playing || !current) return;
    let tick=0;
    function frame() {
      const element=video.current;
      if(element && current && wanted.current===current.id && !element.seeking && !element.paused) {
        if(element.currentTime >= current.outPoint-.015) { next(current); return; }
        setElapsed(current.start + Math.max(0,element.currentTime-current.inPoint));
      }
      tick=requestAnimationFrame(frame);
    }
    tick=requestAnimationFrame(frame);
    return () => cancelAnimationFrame(tick);
  },[playing,current,slices,total]);

  async function add(clip: Clip, origin?:string, animaticSlot?:number) {
    if(addLock.current) return;
    setError('');setImportNotice('');
    const existing=origin?slices.find(part=>part.origin===origin):undefined;
    if(existing){select(existing);setImportNotice('Cette prise est déjà dans la séquence. Ses coupes sont conservées.');return;}
    const replace=animaticSlot?slices.find(part=>part.placeholder===animaticSlot):undefined;
    if(!replace&&pieces.length>=maxPieces){setError('La séquence est pleine. Retire un plan avant d’en ajouter un autre.');return;}
    addLock.current=true;setAdding(clip.id);
    try {
      const duration=await mediaDuration(clip);
      const entry:Piece={id:crypto.randomUUID(),clip,duration,inPoint:0,outPoint:duration,origin};
      if(replace){
        const inPoint=replace.inPoint<=duration-minSpan?replace.inPoint:0;
        const outPoint=replace.outPoint>=inPoint+minSpan?Math.min(duration,replace.outPoint):duration;
        const replacement={...entry,id:replace.id,placeholder:replace.placeholder,inPoint,outPoint,transition:replace.transition,overlap:replace.overlap,level:replace.level};
        setPieces(before=>before.map(part=>part.id===replace.id?replacement:part));
        playState(false);point({...replacement,start:replace.start,end:replace.start+outPoint-inPoint});
        setImportNotice('Prise placée à la place du plan provisoire. Les autres coupes restent intactes.');
      }else{
        setPieces(before=>[...before,entry]);
        if(origin||!wanted.current) {playState(false);point({...entry,start:total,end:total+duration});}
        if(origin)setImportNotice('Prise ajoutée à la fin de la séquence.');
      }
    } catch(failure) {
      setError(failure instanceof Error ? failure.message : 'Ce plan n’a pas pu être ajouté.');
    } finally { addLock.current=false;setAdding(''); }
  }

  useEffect(()=>{
    if(!active||!delivery||delivery.filmId!==scope||addLock.current)return;
    const {origin,id,title,animaticSlot}=delivery;
    clearDelivery();
    void add({id,title},origin,animaticSlot);
  },[active,delivery,adding]);

  async function loadAnimatic(){
    if(addLock.current||pieces.length||film?.template!==serrureTemplate)return;
    addLock.current=true;setAdding('animatique');setError('');setImportNotice('');
    try {
      const result=await fetch('/api/montage/la-serrure',{method:'POST'});
      if(!result.ok)throw Error('Impossible de charger l’animatique privée de ce kit.');
      const clips: unknown=await result.json();
      if(!Array.isArray(clips)||clips.length!==5||!clips.every(c=>validClip(c)&&'duration' in c&&typeof c.duration==='number'&&Number.isFinite(c.duration)&&c.duration>0))throw Error('Le prémontage est incomplet.');
      const entries:Piece[]=clips.map(({id,title,duration},i)=>({placeholder:i+1,id:crypto.randomUUID(),clip:{id,title},duration,inPoint:0,outPoint:duration}));
      setPieces(before=>before.length?before:entries);
      playState(false);point(slicesFor(entries)[0]);setImportNotice('Animatique chargée : cinq plans, 22 s, sans génération IA.');
      void loadLibrary();
    }catch(issue){setError(issue instanceof Error?issue.message:'Impossible de charger l’animatique.');}
    finally{addLock.current=false;setAdding('');}
  }

  async function importVideos(files:FileList|null){
    if(!files||addLock.current)return;
    addLock.current=true;setAdding('import');setError('');
    try{
      const entries:Piece[]=[];
      for(const f of Array.from(files).slice(0,maxPieces-pieces.length)){
        const response=await fetch('/api/montage-pro/video?name='+encodeURIComponent(f.name),{method:'POST',body:f});
        await assertOkay(response,'Impossible d’importer le MP4.');
        const clip:Clip=await response.json();
        const duration=await mediaDuration(clip);
        const entry={id:crypto.randomUUID(),clip,duration,inPoint:0,outPoint:duration};
        entries.push(entry);setPieces(before=>[...before,entry]);
      }
      setImportNotice('MP4 copiés dans les archives locales et ajoutés à la séquence.');
      if(!wanted.current&&entries.length)point({...entries[0],start:total,end:total+entries[0].duration});
    }catch(e){setError(e instanceof Error?e.message:'Import impossible.')}
    finally{addLock.current=false;setAdding('');if(inputVideo.current)inputVideo.current.value='';void loadLibrary();}
  }
  function editPiece(id:string,fields:Partial<Piece>){playState(false);setPieces(before=>before.map(p=>p.id===id?{...p,...fields}:p))}
  function reorderPiece(a:string,b:string){
    if(a===b)return;
    const next=[...pieces],index=next.findIndex(p=>p.id===a),target=next.findIndex(p=>p.id===b);
    if(index<0||target<0)return;
    const [entry]=next.splice(index,1);next.splice(target,0,entry);playState(false);setPieces(next);point(slicesFor(next)[target]);
  }
  function split(){
    if(!current||pieces.length>=maxPieces)return;
    const at=current.inPoint+elapsed-current.start;
    if(at<current.inPoint+minSpan||at>current.outPoint-minSpan){setError('Place le curseur à l’intérieur du plan, loin des extrémités.');return;}
    const second:Piece={...current,id:crypto.randomUUID(),inPoint:at,origin:undefined,placeholder:undefined,transition:'cut'};
    const next=pieces.flatMap(p=>p.id===current.id?[{...p,outPoint:at},second]:[p]);playState(false);setPieces(next);point(slicesFor(next).find(p=>p.id===second.id));
  }
  function select(part: Slice) { setError(''); playState(false); point(part); }
  function toggle() {
    if(playing) { playState(false); return; }
    if(!current) return;
    setError('');
    playState(true);
    if(elapsed >= total-.015) point(slices[0]);
    else if (video.current) resume(video.current,current.id);
  }

  function scrub(time: number) {
    const found=locate(time,slices);
    if(!found) return;
    setError('');
    if(time>=total-.01) playState(false);
    point(found.part,found.offset);
  }

  function changeOrder(distance: number) {
    if(!current) return;
    const index=pieces.findIndex(piece=>piece.id===current.id);
    const target=index+distance;
    if(target<0 || target>=pieces.length) return;
    const reordered=[...pieces];
    [reordered[index],reordered[target]]=[reordered[target],reordered[index]];
    playState(false); setPieces(reordered);
    point(slicesFor(reordered)[target]);
  }

  function trim(side: 'inPoint'|'outPoint', value: number) {
    if(!current) return;
    const clean=Math.max(0,Math.min(current.duration,value));
    const updated={...current,[side]:clean};
    if(updated.outPoint-updated.inPoint<minSpan-1e-6) {
      setError('Laisse au moins 0,08 seconde entre le début et la fin.'); return;
    }
    setError('');
    const adjusted=pieces.map(piece=>piece.id===current.id ? {...piece,[side]:clean}:piece);
    playState(false); setPieces(adjusted);
    point(slicesFor(adjusted).find(piece=>piece.id===current.id));
  }

  function remove() {
    if(!current) return;
    const index=pieces.findIndex(piece=>piece.id===current.id);
    const updated=pieces.filter(piece=>piece.id!==current.id);
    playState(false); setError(''); setPieces(updated);
    point(slicesFor(updated)[Math.min(index,updated.length-1)]);
  }

  const search=query.trim().toLocaleLowerCase('fr-FR');
  const results=library.filter(clip=>clip.title.toLocaleLowerCase('fr-FR').includes(search));
  return <main className="studio montage" hidden={!active} id="montage-studio" tabIndex={-1}>
    <div className="workspace-title">
      <div><p className="eyebrow"><span/> SALLE DE MONTAGE</p><h1>Montage</h1><p className="subtitle">{scope?(film?.title||'Séquence de ce film'):'Montage historique · ton ancienne séquence reste ici.'}</p></div>
      <button className="quiet" type="button" onClick={()=>document.getElementById('montage-multipiste')?.scrollIntoView({behavior:'smooth'})}>Montage multipiste ↓</button><span className="montage-save" role="status"><Icon name={saved?'drive':'warning'} size={15}/>{saved?'Séquence enregistrée dans ce navigateur':'Sauvegarde locale indisponible'}</span>
    </div>
    <div className="panel montage-project-switch">
      <label>Séquence <select aria-label="Séquence de montage" value={scope??''} onChange={event=>{location.hash=event.target.value?'#montage?film='+encodeURIComponent(event.target.value):'#montage';}}>
        <option value="">Montage historique</option>
        {!!scope&&!film&&<option value={scope}>Film courant</option>}
        {films.map(f=><option key={f.id} value={f.id}>{f.title||'Sans titre'}</option>)}
      </select></label>
      {film?.template===serrureTemplate&&!pieces.length&&<button type="button" className="primary" disabled={!!adding} onClick={()=>void loadAnimatic()}>Charger l’animatique de 22 s</button>}
    </div>
    <div className="montage-workspace">
      <aside className="panel montage-library" aria-labelledby="montage-library-title">
        <div className="panel-head"><div className="section-icon"><Icon name="video" size={18}/></div><div><h2 id="montage-library-title">Plans disponibles</h2><p>MP4 déjà sauvegardés · import direct</p></div><button className="icon-btn montage-refresh" aria-label="Actualiser les plans" type="button" onClick={()=>void loadLibrary()}><Icon name="refresh" size={15}/></button></div>
        <div className="montage-library-body"><button type="button" className="quiet" disabled={!!adding} onClick={()=>inputVideo.current?.click()}>+ Importer MP4 depuis WanGP</button><input hidden ref={inputVideo} type="file" accept=".mp4,video/mp4" multiple onChange={e=>void importVideos(e.target.files)}/>
          <label className="search"><Icon name="search" size={15}/><span className="visually-hidden">Rechercher un plan archivé</span><input type="search" value={query} onChange={event=>setQuery(event.target.value)} placeholder="Rechercher un plan"/></label>
          {libraryError && <p className="montage-error" role="alert">{libraryError}</p>}
          {results.length ? <ul className="montage-clips">{results.map(clip=><li key={clip.id}><span title={clip.title}>{clip.title}</span><button type="button" className="quiet" disabled={Boolean(adding) || pieces.length>=maxPieces} aria-label={`Ajouter : ${clip.title}`} onClick={()=>void add(clip)}>{adding===clip.id?'Lecture…':'+ Ajouter'}</button></li>)}</ul>
            : <p className="montage-help">{search?'Aucun plan ne correspond.':'Ouvre un rendu terminé dans Vidéo et attends « MP4 sauvegardé ». Il apparaîtra dans cette liste.'}</p>}
        </div>
      </aside>

      <section className="panel montage-player" aria-labelledby="sequence-preview">
        <div className="panel-head"><div className="section-icon"><Icon name="play" size={18}/></div><div><h2 id="sequence-preview">Aperçu des coupes</h2><p>{current ? current.clip.title : 'Les plans se liront dans l’ordre de la piste.'}</p></div></div>
        <div className="stage montage-stage">
          {current ? <video key={current.id} ref={video} className="montage-video" src={clipUrl(current.clip.id)} preload="auto" playsInline muted={silent} aria-label={`Aperçu : ${current.clip.title}`}
            onLoadedMetadata={event=>prime(event.currentTarget,current.id)} onSeeked={event=>resume(event.currentTarget,current.id)}
            onEnded={()=>next(current)} onError={event=>{if(wanted.current===current.id && video.current===event.currentTarget) {playState(false);setError('Ce plan n’est plus lisible. Vérifie le MP4 dans les archives.');}}}/>
          : <div className="viewfinder"><div className="view-message"><div className="view-icon"><Icon name="video" size={25}/></div><h3>Ta séquence est vide</h3><p>Ajoute un plan pour commencer à monter.</p></div></div>}
          {playing && upcoming && upcoming.clip.id!==current?.clip.id && <video hidden aria-hidden="true" muted preload="auto" src={clipUrl(upcoming.clip.id)}/>}
        </div>
        <div className="montage-transport">
          <button type="button" className="primary" onClick={toggle} disabled={!current}><Icon name={playing?'pause':'play'} size={17}/>{playing?'Pause':'Lecture'}</button>
          <button type="button" className="quiet" disabled={!current} onClick={()=>{playState(false);point(slices[0]);}}>Au début</button>
          <label className="montage-mute"><input type="checkbox" checked={silent} onChange={event=>setSilent(event.target.checked)}/> Couper le son</label>
          <output>{clock(elapsed)} / {clock(total)}</output>
        </div>
        <label className="montage-seek"><span className="visually-hidden">Position dans la séquence</span><input aria-valuetext={clock(elapsed)} disabled={!total} type="range" min="0" max={Math.max(total,.01)} step=".01" value={Math.min(elapsed,total)} onChange={event=>scrub(Number(event.target.value))}/></label>
        {importNotice && <p className="montage-help" role="status">{importNotice}</p>}
        {error && <p className="montage-error montage-player-error" role="alert">{error}</p>}
      </section>

      <section className="panel montage-timeline" aria-labelledby="timeline-title">
        <div className="panel-head"><div className="section-icon"><Icon name="tune" size={18}/></div><div><h2 id="timeline-title">Piste vidéo</h2><p>{pieces.length} plan(s) · {clock(total)}</p></div></div>
        {pieces.length ? <>
          <ol className="montage-track">{slices.map((part,index)=><li key={part.id} style={{flexGrow:Math.max(.4,part.end-part.start)}}>
            <button type="button" className="montage-piece" aria-pressed={current?.id===part.id} onClick={()=>select(part)} title={part.clip.title}>
              <span>{String(index+1).padStart(2,'0')}</span><strong>{part.clip.title}</strong><small>{clock(part.end-part.start)}</small>
            </button>
          </li>)}</ol>
          {current && <div className="montage-inspector">
            <div className="montage-selected"><strong title={current.clip.title}>{current.clip.title}</strong><small>Les coupes ne modifient pas le MP4 d’origine.</small></div>
            <div className="montage-trims">
              <TrimInput key={current.id+'start'} label="Début" value={current.inPoint} max={current.duration} apply={value=>trim('inPoint',value)}/>
              <TrimInput key={current.id+'end'} label="Fin" value={current.outPoint} max={current.duration} apply={value=>trim('outPoint',value)}/>
            </div>
            <div className="montage-order">
              <button type="button" className="quiet" disabled={current===slices[0]} onClick={()=>changeOrder(-1)}>← Avancer</button>
              <button type="button" className="quiet" disabled={current===slices.at(-1)} onClick={()=>changeOrder(1)}>Reculer →</button>
              <button type="button" className="quiet" onClick={split}>Scinder au curseur</button><button type="button" className="quiet montage-remove" onClick={remove}>Retirer</button>
            </div>
          </div>}
        </> : <p className="montage-help montage-empty">Clique sur Ajouter dans les plans disponibles. Tu peux ensuite changer leur ordre et régler le début et la fin de chaque plan.</p>}
      </section>
    </div>
    <MontagePro pieces={pieces} scope={scope} active={active} selected={cursor.id} select={id=>{const part=slices.find(p=>p.id===id);if(part)select(part)}} edit={editPiece} reorder={reorderPiece} importVideo={()=>inputVideo.current?.click()} playing={playing} stopRough={()=>playState(false)}/>
    <details><summary>Exports historiques et relais Kdenlive (coupes simples)</summary><MontageBridges pieces={pieces} active={active}/></details>
    <footer className="studio-footer"><span><Icon name="drive" size={15}/> L’aperçu et les exports restent sur cet ordinateur.</span><span>Les MP4 d’origine ne sont pas modifiés.</span></footer>
  </main>;
}
