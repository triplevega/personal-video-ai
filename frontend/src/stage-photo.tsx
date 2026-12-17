import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons';
import { exampleShot, formats, newObject } from './stage-model';
import type { Shot } from './stage-model';
import { blankPhoto, edgeKinds, maxEdges, projectPin, solvePhoto } from './stage-photo-model';
import type { EdgeKind, Line, PhotoDraft, Pin } from './stage-photo-model';
import { cropPhoto, deletePhoto, readPhoto, writePhoto } from './stage-photo-store';
import { renderCamera } from './stage-renderer';

type Tool = 'depth'|'width'|'measure'|'edges';
export type PhotoOverlay={source:string;opacity:number;format:PhotoDraft['format']};
const tools:Record<Tool,{label:string;hint:string;ink:string}>={
  depth:{label:'Profondeur',hint:'Marque les extrémités de deux arêtes parallèles qui s’éloignent, par exemple le bas des deux murs d’un couloir.',ink:'#94ffdb'},
  width:{label:'Largeur (facultatif)',hint:'Marque deux arêtes de largeur perpendiculaires à la profondeur : par exemple des joints transversaux au sol ou les bords haut et bas d’un mur de fond.',ink:'#8fccff'},
  measure:{label:'Mesure au sol',hint:'Marque les deux extrémités d’une longueur connue au sol, comme le seuil d’une porte. Entre sa longueur en mètres.',ink:'#ffd68d'},
  edges:{label:'Volumes au sol',hint:'Marque le pied gauche puis le pied droit de la face avant de chaque volume. Pour une porte ou une fenêtre, trace la largeur du pan de mur qui l’entoure.',ink:'#f3b4ff'},
};

function demoPhoto():PhotoDraft {
  const shot=exampleShot('Démo · Couloir');
  shot.format='landscape'; shot.camera={position:{x:-.7,y:1.55,z:5.7},target:{x:1.1,y:1.28,z:-2.2},fov:48,roll:-3};
  shot.lighting={...shot.lighting,color:'#cde9ff',fillColor:'#96b7e5',strength:1.3,fill:.75,fog:.10};
  const calc=(x:number,y:number,z:number)=>projectPin({x,y,z},shot.camera,shot.format);
  const a=-1.42,b=1.42,front=1.85,back=-4.15,h=2.6;
  const empty=blankPhoto('',shot.format);
  const d:PhotoDraft={...empty,depth:[[calc(a,0,front),calc(a,0,back)],[calc(b,0,front),calc(b,0,back)]],
    width:[[calc(a,0,back),calc(b,0,back)],[calc(a,h,back),calc(b,h,back)]],
    measure:[calc(a,0,0),calc(b,0,0)],metres:b-a,edges:[
      {line:[calc(a,0,front),calc(a,0,back)],kind:'wall',height:h},
      {line:[calc(b,0,front),calc(b,0,back)],kind:'wall',height:h},
      {line:[calc(a,0,back),calc(b,0,back)],kind:'door',height:h},
    ]};
  const result=solvePhoto(d);shot.objects=result.objects;
  // The chosen scale is already centred at world zero in this demo.
  for(const [x,z,height] of [[-.94,-2.55,.76],[.91,-3.18,1.10]]){
    const block={...newObject('box',0),x,z,height,width:.50,depth:.48,material:'steel' as const};
    shot.objects.push(block);
    d.edges.push({line:[calc(x-.25,0,z+.24),calc(x+.25,0,z+.24)],kind:'box',height});
  }
  const canvas=document.createElement('canvas');
  if(!renderCamera(canvas,shot,true))throw Error('Impossible de préparer la démo dans ce navigateur.');
  return {...d,source:canvas.toDataURL('image/jpeg',.88)};
}

export function PhotoWorkshop({shot,canCreate,onCreate,onOverlay}:{
  shot:Shot; canCreate:boolean;
  onCreate:(shot:Shot,photoSaved:boolean)=>void; onOverlay:(overlay:PhotoOverlay|null)=>void;
}) {
  const [open,setOpen]=useState(false);
  const [draft,setDraft]=useState<PhotoDraft|null>(null);
  const [tool,setTool]=useState<Tool>('depth');
  const [first,setFirst]=useState<Pin|null>(null);
  const [cursor,setCursor]=useState<Pin>({x:.5,y:.5});
  const [show,setShow]=useState(false);
  const [opacity,setOpacity]=useState(.4);
  const [busy,setBusy]=useState(false);
  const [loaded,setLoaded]=useState(false);
  const [note,setNote]=useState('');
  const [storageOK,setStorageOK]=useState(true);
  const [remove,setRemove]=useState(false);
  const active=useRef(true);
  const file=useRef<HTMLInputElement>(null);

  useEffect(()=>{
    active.current=true;
    readPhoto(shot.id).then(value=>{if(active.current&&value){
      setDraft(value);setOpen(true);setShow(true);
    }}).catch(()=>{if(active.current)setStorageOK(false);}).finally(()=>{if(active.current)setLoaded(true);});
    return ()=>{active.current=false;};
  },[shot.id]);
  useEffect(()=>{
    if(loaded&&draft)void writePhoto(shot.id,draft).catch(()=>{if(active.current)setStorageOK(false);});
  },[shot.id,draft,loaded]);
  useEffect(()=>{
    onOverlay(show&&draft&&draft.format===shot.format?{source:draft.source,opacity,format:draft.format}:null);
    return ()=>onOverlay(null);
  },[show,opacity,draft?.source,draft?.format,shot.format,onOverlay]);

  function reset(value:PhotoDraft){
    setDraft(value);setTool(value.depth.length?'edges':'depth');setFirst(null);setShow(true);setRemove(false);
  }
  async function loadPhoto(f?:File){
    if(!f||busy)return;
    const currentFormat=shot.format;
    setBusy(true);setNote('');
    try {
      const source=await cropPhoto(f,currentFormat);
      if(active.current){reset(blankPhoto(source,currentFormat));setNote('Photo importée et recadrée au centre dans le format du plan.');}
    } catch(e){if(active.current)setNote(e instanceof Error?e.message:'Import impossible.');}
    finally{if(active.current)setBusy(false);}
  }
  function changeTool(t:Tool){setTool(t);setFirst(null);setNote('');}
  function addPin(pin:Pin){
    if(!draft||busy)return;
    const limit=tool==='edges'?maxEdges:2;
    if(tool!=='measure'&&draft[tool].length>=limit){setNote('Repères complets pour cet outil. Tu peux annuler le dernier ou changer d’outil.');return;}
    if(!first){setFirst(pin);setNote('Place maintenant l’autre extrémité.');return;}
    if(Math.hypot(pin.x-first.x,pin.y-first.y)<.012){setNote('Les deux points sont trop rapprochés.');return;}
    if(tool==='edges'&&(draft.height<.3||draft.height>5)){setNote('Indique une hauteur de 0,30 m à 5 m pour ce volume.');return;}
    const line:Line=[first,pin];
    const next=tool==='measure'?{...draft,measure:line}:tool==='edges'?{...draft,edges:[...draft.edges,{line,kind:draft.kind,height:draft.height}]}:{...draft,[tool]:[...draft[tool],line]};
    setDraft(next);setFirst(null);
    if(tool==='depth'&&next.depth.length===2&&!next.measure){setTool('measure');setNote('Profondeur prête. Place maintenant une mesure au sol.');}
    else if(tool==='measure'&&next.depth.length===2){setTool('edges');setNote('Mesure prête. Trace le pied du premier volume.');}
    else setNote('Tracé ajouté.');
  }
  function undo(){
    if(!draft)return;
    if(first){setFirst(null);setNote('Premier point retiré.');return;}
    setDraft(tool==='measure'?{...draft,measure:null}:{...draft,[tool]:draft[tool].slice(0,-1)});
    setNote('Dernier repère de cet outil retiré.');
  }
  async function create(){
    if(!draft||busy||!canCreate)return;
    setNote('');
    if(!draft.edges.length){setNote('Trace au moins un volume au sol avant de créer la maquette.');return;}
    let next:Shot;
    try{
      const reconstruction=solvePhoto(draft);
      next={...exampleShot(((shot.name.trim()||'Plan').replace(/ · Photo$/,'').slice(0,62))+' · Photo'),
        format:draft.format, floor:shot.floor, lighting:shot.lighting, ...reconstruction};
    } catch(e){setNote(e instanceof Error?e.message:'Impossible de caler la caméra.');return;}
    setBusy(true);
    let photoSaved=true;
    try {
      await writePhoto(next.id,draft);
    } catch{photoSaved=false;}
    if(active.current)onCreate(next,photoSaved);
    if(active.current)setBusy(false);
  }
  async function clear(){
    setBusy(true);setNote('');
    try{await deletePhoto(shot.id);if(active.current){setDraft(null);setFirst(null);setRemove(false);setShow(false);}}
    catch{if(active.current)setNote('Le navigateur n’a pas pu retirer cette référence.');}
    finally{if(active.current)setBusy(false);}
  }

  return <section className="panel stage-photo" id="stage-photo-workshop" aria-labelledby="stage-photo-title">
    <div className="panel-head"><div className="section-icon"><Icon name="image"/></div><div>
      <h2 id="stage-photo-title">Décor depuis une photo</h2>
      <p>Reconstruis les gros volumes et retrouve le cadrage. La photo ne quitte pas ton navigateur.</p>
    </div><button className="quiet" type="button" aria-expanded={open} aria-controls="stage-photo-body" onClick={()=>setOpen(!open)}>{open?'Replier':'Ouvrir l’atelier'}</button></div>
    {open&&<div id="stage-photo-body" className="stage-photo-body">
      <div className="stage-actions">
        <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" hidden aria-label="Fichier de référence du plateau"
          onChange={e=>{const f=e.target.files?.[0];e.target.value='';void loadPhoto(f);}}/>
        <button className="quiet" type="button" disabled={busy||!loaded||(!!draft&&!remove)} onClick={()=>file.current?.click()}>{draft?'Remplacer la photo':'Importer une photo'}</button>
        <button className="quiet" type="button" disabled={busy||!loaded||(!!draft&&!remove)} onClick={()=>{try{reset(demoPhoto());setNote('Démo : image de synthèse avec repères déjà posés. Tu peux créer la maquette.');}catch(e){setNote(e instanceof Error?e.message:'Démo indisponible.');}}}>Essayer le couloir démo</button>
        {draft&&<button className="quiet" type="button" disabled={busy} onClick={()=>setRemove(!remove)}>{remove?'Annuler':'Changer ou retirer la référence'}</button>}
        {draft&&remove&&<button className="quiet" type="button" disabled={busy} onClick={()=>void clear()}>Retirer la photo et ses tracés</button>}
      </div>
      {draft&&remove&&<p className="stage-warn">Importer une nouvelle photo ou retirer celle-ci efface les repères de ce plan, mais pas ses objets 3D.</p>}
      {!draft&&<p>Choisis d’abord le format du plan. La photo sera recadrée au centre. Pour commencer, prends un couloir ou une pièce aux murs droits, sans objectif ultra-grand-angle.</p>}
      {draft&&<>
        <div className="stage-photo-tools" aria-label="Tracés sur la photo">
          {(['depth','width','measure','edges'] as Tool[]).map((t,i)=><button key={t} className="quiet" type="button" disabled={busy} aria-pressed={t===tool} onClick={()=>changeTool(t)}>
            <span style={{color:tools[t].ink}}>{i+1}</span> {tools[t].label} <small>{t==='measure'?(draft.measure?'1/1':'0/1'):t==='edges'?draft.edges.length:draft[t].length+'/2'}</small>
          </button>)}
        </div>
        <p id="stage-photo-help">{tools[tool].hint} Deux clics ou deux pressions. Au clavier : flèches puis Entrée.</p>
        <div className="stage-photo-frame" style={{width:draft.format==='portrait'?'min(100%, 340px)':draft.format==='square'?'min(100%, 500px)':'min(100%, 820px)'}}>
          <img alt="Référence du décor recadrée" draggable={false} src={draft.source}/>
          <svg role="group" tabIndex={0} aria-label="Zone de tracé de la photo" aria-describedby="stage-photo-help" viewBox="0 0 1000 1000" preserveAspectRatio="none"
            onPointerUp={e=>{if(e.button!==0)return;const b=e.currentTarget.getBoundingClientRect();
              const p={x:Math.min(1,Math.max(0,(e.clientX-b.left)/b.width)),y:Math.min(1,Math.max(0,(e.clientY-b.top)/b.height))};setCursor(p);addPin(p);}}
            onKeyDown={e=>{const dx=({ArrowLeft:-1,ArrowRight:1} as Record<string,number>)[e.key]??0,dy=({ArrowUp:-1,ArrowDown:1} as Record<string,number>)[e.key]??0;
              if(e.key==='Enter'||e.key===' '){e.preventDefault();addPin(cursor);}
              else if(dx||dy){e.preventDefault();const step=e.shiftKey?.05:.01;setCursor({x:Math.min(1,Math.max(0,cursor.x+dx*step)),y:Math.min(1,Math.max(0,cursor.y+dy*step))});}}}>
            {([['depth',draft.depth],['width',draft.width],['measure',draft.measure?[draft.measure]:[]],['edges',draft.edges.map(item=>item.line)]] as Array<[Tool,Line[]]>).flatMap(([t,lines])=>
              lines.map(([a,b],i)=><line key={t+i} x1={a.x*1000} y1={a.y*1000} x2={b.x*1000} y2={b.y*1000} stroke={tools[t].ink} strokeWidth={t===tool?3:2} opacity={t===tool?1:.74} vectorEffect="non-scaling-stroke"/>))}
            {first&&<circle cx={first.x*1000} cy={first.y*1000} r="9" fill={tools[tool].ink}/>}
            <path className="stage-photo-cursor" d={`M${cursor.x*1000-13} ${cursor.y*1000}h26 m-13 -13v26`} stroke="#fff" vectorEffect="non-scaling-stroke" strokeWidth="2"/>
          </svg>
        </div>
        {draft.format!==shot.format&&<p className="stage-warn">La référence garde son format {formats[draft.format].label}. La nouvelle maquette reprendra ce format.</p>}
        <div className="stage-actions stage-photo-fields">
          <label>Distance au sol (m)<input type="number" min=".2" max="12" step=".01" value={draft.metres||''} onChange={e=>setDraft({...draft,metres:Number(e.target.value)})}/></label>
          {draft.width.length!==2&&<label>Angle vertical estimé (°)<input type="number" min="18" max="85" step="1" value={draft.fov||''} onChange={e=>setDraft({...draft,fov:Number(e.target.value)})}/></label>}
          <label>Prochain volume<select value={draft.kind} onChange={e=>{setDraft({...draft,kind:e.target.value as EdgeKind});changeTool('edges');}}>
            {Object.entries(edgeKinds).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></label>
          <label>Hauteur du prochain volume (m)<input type="number" min=".3" max="5" step=".05" value={draft.height||''} onChange={e=>setDraft({...draft,height:Number(e.target.value)})}/></label>
        </div>
        {(draft.width.length!==2)&&<p>Sans les deux lignes de largeur, le studio suppose un horizon droit et utilise l’angle estimé. Commence à 46° et ajuste si besoin.</p>}
        <div className="stage-actions">
          <button type="button" className="quiet" disabled={busy} onClick={undo}>Annuler le dernier point ou tracé</button>
          <button type="button" className="primary" disabled={busy||!canCreate} onClick={()=>void create()}>Créer un nouveau plan 3D</button>
        </div>
        {!canCreate&&<p className="stage-warn">La limite de plans est atteinte ou la sauvegarde du plateau est verrouillée.</p>}
        <div className="stage-actions stage-photo-overlay">
          <label><input type="checkbox" checked={show} onChange={e=>setShow(e.target.checked)}/> Superposer dans la vue caméra</label>
          <label>Opacité <input type="range" min="0" max="100" value={opacity*100} onChange={e=>setOpacity(Number(e.target.value)/100)}/><output>{Math.round(opacity*100)} %</output></label>
          <button type="button" className="quiet" onClick={()=>{const monitor=document.getElementById("camera-view-title");monitor?.focus({preventScroll:true});monitor?.scrollIntoView({block:"start"});}}>Aller à la vue caméra</button>
        </div>
        <p>La photo ne sera ni dans le PNG, ni envoyée aux autres rubriques, ni incluse dans le fichier Blender. Duplique la maquette pour préparer un contrechamp sans reprendre les tracés.</p>
      </>}
      {note&&<p className="stage-feedback" role="status">{note}</p>}
      {!storageOK&&<p className="stage-warn" role="status">Le navigateur n’a pas pu sauvegarder la référence. Vérifie sa mémoire locale avant de quitter.</p>}
    </div>}
  </section>;
}
