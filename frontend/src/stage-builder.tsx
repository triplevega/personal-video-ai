import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { Icon } from './icons';
import type { Shot } from './stage-model';
import { mapSize, renderMap, unprojectMap } from './stage-renderer';
import { blockKey, blockLimit, blockStyles, editVoxels, maxCell, maxLayer, minCell, pathCells, rectangleCells, validCell } from './stage-voxels';
import type { BlockKind, BuildTool, Cell, VoxelMap } from './stage-voxels';
import './stage-builder.css';

const tools:Record<BuildTool,{label:string;hint:string}>={
  put:{label:'Poser',hint:'Clique ou glisse pour poser les blocs sur le niveau sélectionné.'},
  erase:{label:'Effacer',hint:'Clique ou glisse pour effacer uniquement les blocs du niveau sélectionné.'},
  rectangle:{label:'Rectangle',hint:'Choisis deux coins pour remplir une surface au niveau sélectionné.'},
  wall:{label:'Mur vertical',hint:'Choisis les deux extrémités du mur. Il monte à partir du niveau sélectionné.'},
  pick:{label:'Pipette',hint:'Clique sur un bloc du niveau sélectionné pour reprendre sa matière.'},
};
const brushLimit=24;
const coords=Array.from({length:maxCell-minCell+1},(_,i)=>minCell+i);
const none:string='';
export function StageBuilder({active,shot,onChange}:{active:boolean;shot:Shot;onChange:(map:VoxelMap)=>void}) {
  const [tool,setTool]=useState<BuildTool>('put');
  const [kind,setKind]=useState<BlockKind>('stone');
  const [layer,setLayer]=useState(0);
  const [height,setHeight]=useState(3);
  const [cursor,setCursor]=useState<Cell>({x:0,z:0});
  const [anchor,setAnchor]=useState<Cell|null>(null);
  const [note,setNote]=useState(none);
  const [,bump]=useState(0);
  const canvas=useRef<HTMLCanvasElement>(null);
  const latest=useRef(shot.voxels);
  const undo=useRef<VoxelMap[]>([]);
  const redo=useRef<VoxelMap[]>([]);
  const stroke=useRef<{pointer:number;before:VoxelMap;last:Cell}|null>(null);
  const chosen=shot.voxels[blockKey(cursor.x,layer,cursor.z)];
  const count=Object.keys(shot.voxels).length;
  useEffect(()=>{latest.current=shot.voxels;},[shot.voxels]);
  useEffect(()=>{
    if(!active)return;
    const frame=requestAnimationFrame(()=>{
      if(!canvas.current)return;
      const preview=anchor?(tool==='wall'?pathCells(anchor,cursor):rectangleCells(anchor,cursor)):[cursor];
      renderMap(canvas.current,shot,'',{layer,cursor,preview,eraser:tool==='erase'});
    });
    return ()=>cancelAnimationFrame(frame);
  },[active,shot,tool,layer,cursor,anchor]);
  useEffect(()=>{
    if(!active){setAnchor(null);setNote(none);}
  },[active]);

  function diff(cells:Cell[],material:BlockKind|null,levels=1){
    const from=latest.current;
    const {value,limited}=editVoxels(from,cells,layer,material,levels);
    if(limited)setNote(`Limite de ${blockLimit} blocs atteinte. Efface des cases pour continuer.`);
    if(value!==from){latest.current=value;onChange(value);}
    return value!==from;
  }
  function remember(before:VoxelMap) {
    undo.current=[...undo.current.slice(1-brushLimit),before];redo.current=[];
    bump(n=>n+1);
  }
  function one(cells:Cell[],material:BlockKind|null,levels=1) {
    const before=latest.current;setNote(none);
    if(diff(cells,material,levels))remember(before);
  }
  function changeTool(next:BuildTool) {setTool(next);setAnchor(null);setNote(none);}
  function changeLevel(next:number) {setLayer(next);setAnchor(null);setNote(none);}
  function stepHistory(direction:'undo'|'redo') {
    const a=direction==='undo'?undo:redo,b=direction==='undo'?redo:undo;
    const value=a.current.pop();
    if(!value)return;
    b.current.push(latest.current);
    latest.current=value;
    onChange(value);setAnchor(null);setNote(none);bump(n=>n+1);
  }
  function activate(at:Cell) {
    if(tool==='pick'){
      const chosen=latest.current[blockKey(at.x,layer,at.z)];
      if(chosen){setKind(chosen);changeTool('put');setNote('Matière reprise : '+blockStyles[chosen].label+'.');}
      else setNote('Cette case ne contient rien à ce niveau.');
      return;
    }
    if(tool==='rectangle'||tool==='wall'){
      if(!anchor){setAnchor(at);setNote('Premier point posé. Choisis le second, ou annule la sélection.');return;}
      one(tool==='wall'?pathCells(anchor,at):rectangleCells(anchor,at),kind,tool==='wall'?height:1);
      setAnchor(null);
      return;
    }
    one([at],tool==='erase'?null:kind);
  }
  function cellOf(event:PointerEvent<HTMLCanvasElement>):Cell|null {
    const rect=event.currentTarget.getBoundingClientRect();
    const raw=unprojectMap((event.clientX-rect.left)*mapSize/rect.width,(event.clientY-rect.top)*mapSize/rect.height);
    const cell={x:Math.round(raw.x),z:Math.round(raw.z)};
    return validCell(cell)?cell:null;
  }
  function down(event:PointerEvent<HTMLCanvasElement>) {
    if(event.button!==0||stroke.current)return;
    const at=cellOf(event);if(!at)return;
    event.preventDefault();event.currentTarget.focus({preventScroll:true});setCursor(at);
    if(tool!=='put'&&tool!=='erase'){activate(at);return;}
    setNote(none);
    stroke.current={pointer:event.pointerId,before:latest.current,last:at};
    event.currentTarget.setPointerCapture(event.pointerId);
    diff([at],tool==='erase'?null:kind);
  }
  function move(event:PointerEvent<HTMLCanvasElement>) {
    const at=cellOf(event);if(!at)return;
    if(at.x!==cursor.x||at.z!==cursor.z)setCursor(at);
    const current=stroke.current;
    if(current?.pointer!==event.pointerId||current.last.x===at.x&&current.last.z===at.z)return;
    const cells=pathCells(current.last,at);
    current.last=at;diff(cells,tool==='erase'?null:kind);
  }
  function up(event:PointerEvent<HTMLCanvasElement>) {
    const current=stroke.current;
    if(current?.pointer!==event.pointerId)return;
    stroke.current=null;
    if(current.before!==latest.current)remember(current.before);
  }
  function keyboard(event:KeyboardEvent<HTMLCanvasElement>) {
    if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='z'){
      event.preventDefault();stepHistory(event.shiftKey?'redo':'undo');return;
    }
    const directions:Record<string,[number,number]>={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
    if(directions[event.key]){
      event.preventDefault();const [x,z]=directions[event.key];
      const next={x:cursor.x+x,z:cursor.z+z};if(validCell(next))setCursor(next);
    }else if(event.key==='Enter'||event.key===' '){event.preventDefault();activate(cursor);}
    else if(event.key==='Escape'){event.preventDefault();setAnchor(null);setNote(none);}
  }

  return <section className="stage-build" hidden={!active} aria-label="Construction par blocs">
    <div className="stage-builder-head">
      <label>Niveau de construction<select value={layer} onChange={event=>changeLevel(Number(event.target.value))}>
        {Array.from({length:maxLayer+1},(_,i)=><option key={i} value={i}>{i===0?'1 · Sol':`${i+1} · ${i} m au-dessus du sol`}</option>)}
      </select></label>
      <span className="stage-block-count">{count} / {blockLimit} blocs</span>
    </div>
    <div className="stage-build-quick">
      <div className="stage-actions" role="group" aria-label="Outils de construction">
        {(Object.keys(tools) as BuildTool[]).map(id=><button type="button" className="quiet" key={id}
          aria-pressed={tool===id} onClick={()=>changeTool(id)}>{tools[id].label}</button>)}
      </div>
      <p className="stage-feedback"><strong>{tools[tool].label}.</strong> {tools[tool].hint}</p>
    </div>
    <div className="stage-map-screen stage-build-map"><canvas ref={canvas} width={mapSize} height={mapSize} tabIndex={active?0:-1}
      aria-label="Grille de construction" aria-describedby="stage-build-keys"
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up} onKeyDown={keyboard}/></div>
    <div className="stage-build-tools">
      {tool==='wall'&&<label>Hauteur du mur<select value={height} onChange={event=>setHeight(Number(event.target.value))}>
        {[1,2,3,4,5,6].map(n=><option key={n} value={n}>{n} bloc{n===1?'':'s'}</option>)}
      </select></label>}
      <div className="stage-materials" role="group" aria-label="Palette de blocs">
        {(Object.keys(blockStyles) as BlockKind[]).map(id=><button type="button" key={id} className="quiet"
          aria-pressed={kind===id} onClick={()=>{setKind(id);if(tool==='erase'||tool==='pick')changeTool('put');}}>
          <i style={{background:blockStyles[id].top}}/>{blockStyles[id].label}</button>)}
      </div>
      <div className="stage-actions">
        <button type="button" className="quiet" disabled={!undo.current.length} onClick={()=>stepHistory('undo')}>Annuler le geste</button>
        <button type="button" className="quiet" disabled={!redo.current.length} onClick={()=>stepHistory('redo')}>Rétablir</button>
        {anchor&&<button type="button" className="quiet" onClick={()=>{setAnchor(null);setNote(none);}}>Annuler la sélection</button>}
      </div>
      <details className="concept-prompts">
        <summary>Clavier et placement précis</summary>
        <p id="stage-build-keys">Sur la grille : flèches pour viser une case, Entrée ou Espace pour appliquer l’outil, Échap pour annuler une sélection. Tu peux aussi choisir la case ici.</p>
        <div className="stage-builder-coords">
          <label>Case gauche / droite<select value={cursor.x} onChange={event=>setCursor(c=>({...c,x:Number(event.target.value)}))}>
            {coords.map(n=><option key={n} value={n}>{n}</option>)}</select></label>
          <label>Case profondeur<select value={cursor.z} onChange={event=>setCursor(c=>({...c,z:Number(event.target.value)}))}>
            {coords.map(n=><option key={n} value={n}>{n}</option>)}</select></label>
          <button type="button" className="quiet" onClick={()=>activate(cursor)}>Appliquer à la case</button>
        </div>
        <p>Case ({cursor.x}, {cursor.z}), niveau {layer+1} : {chosen?blockStyles[chosen].label:'vide'}.</p>
      </details>
      {note&&<p role="status" className="stage-build-note">{note}</p>}
      <p className="stage-feedback"><Icon name="drive" size={14}/> Le décor par blocs se sauvegarde avec le plan. Les niveaux inférieurs sont estompés sur la grille.</p>
    </div>
  </section>;
}
