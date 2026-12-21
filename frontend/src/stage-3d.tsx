import { useEffect, useRef, useState } from 'react';
import { sendFrame } from './creation-bridge';
import type { PointerEvent } from 'react';
import { Icon } from './icons';
import { PhotoWorkshop } from './stage-photo';
import type { PhotoOverlay } from './stage-photo';
import build from '../studio-build.txt?raw';
import { laboratoryShots } from './stage-laboratory';
import { StageBuilder } from './stage-builder';
import { BlenderBridge } from './workshop-bridges';
import { clamp, coord, duplicateShot, exampleShot, formats, kinds, materials, maxObjects, maxShots, newObject, preset, readStage, stageKey } from './stage-model';
import type { Camera, Format, Kind, Lighting, Material, Point, Prop, Shot } from './stage-model';
import { architecture, buildSet, lightingPresets } from './stage-sets';
import type { Architecture } from './stage-sets';
import { mapSize, pickMap, renderCamera, renderMap, unprojectMap } from './stage-renderer';
import type { Handle } from './stage-renderer';
import './stage-3d.css';

function Slider({ label, value, min, max, step = .1, unit = ' m', change }: {
  label: string; value: number; min: number; max: number; step?: number; unit?: string; change: (value: number) => void;
}) {
  return <label className="stage-slider"><span>{label}</span><output>{Number(value.toFixed(2)).toLocaleString('fr-FR')}{unit}</output>
    <input type="range" min={min} max={max} step={step} value={value}
      aria-label={label} aria-valuetext={Number(value.toFixed(2)).toLocaleString('fr-FR')+unit} onChange={event=>change(Number(event.target.value))}/></label>;
}

export function Stage3D({ active, hasImage, hasStill, onUseImage, onUseStill }: {
  active:boolean;hasImage:boolean;hasStill:boolean;onUseImage:(file:File)=>Promise<void>;onUseStill:(file:File)=>void;
}) {
  const [initial] = useState(readStage);
  const [stage,setStage]=useState(initial.stage);
  const shot=stage.shots.find(item=>item.id===stage.active)!;
  const [selection,setSelection]=useState(initial.stage.shots.find(item=>item.id===initial.stage.active)?.objects[0]?.id??'');
  const obj=shot.objects.find(item=>item.id===selection);
  const [saveError,setSaveError]=useState(false);
  const [renderError,setRenderError]=useState(false);
  const [busy,setBusy]=useState(false);
  const [replace,setReplace]=useState<'video'|'images'|null>(null);
  const [notice,setNotice]=useState('');
  const [construction,setConstruction]=useState(false);
  const [overlay,setOverlay]=useState<PhotoOverlay|null>(null);
  const [setChoice,setSetChoice]=useState<Architecture|null>(null);
  const [setMessage,setSetMessage]=useState('');
  const drag=useRef<{handle:Handle;pointer:number;dx:number;dz:number}|null>(null);
  const cameraCanvas=useRef<HTMLCanvasElement>(null);
  const mapCanvas=useRef<HTMLCanvasElement>(null);
  const titleRef=useRef<HTMLInputElement>(null);

  useEffect(()=>{
    if(initial.locked || stage===initial.stage) return;
    try{localStorage.setItem(stageKey,JSON.stringify(stage));setSaveError(false);}
    catch{setSaveError(true);}
  },[stage,initial]);

  useEffect(()=>{
    if(!active)return;
    let alive=true;
    const frame=requestAnimationFrame(()=>{
      const camera=cameraCanvas.current;
      if(camera) {
        setRenderError(!renderCamera(camera,shot));
        if(overlay?.format===shot.format&&overlay.opacity>0){
          const image=new Image();
          image.onload=()=>{
            if(!alive)return;
            const ctx=camera.getContext('2d');
            if(!ctx)return;
            ctx.save();ctx.globalAlpha=overlay.opacity;
            ctx.drawImage(image,0,0,camera.width,camera.height);ctx.restore();
          };
          image.src=overlay.source;
        }
      }
      if(mapCanvas.current)renderMap(mapCanvas.current,shot,selection);
    });
    return ()=>{alive=false;cancelAnimationFrame(frame);};
  },[active,shot,selection,overlay]);

  function update(change:(shot:Shot)=>Shot) {
    setStage(prev=>({...prev,shots:prev.shots.map(item=>item.id===shot.id?change(item):item)}));
  }
  function selectShot(next:Shot) {
    drag.current=null;
    setSelection(next.objects[0]?.id??'');
    setNotice('');setReplace(null);setSetChoice(null);setSetMessage('');setOverlay(null);
    setStage(prev=>({...prev,active:next.id}));
  }
  function createPhotoShot(next:Shot,photoSaved:boolean) {
    selectShot(next);
    setStage(prev=>({shots:[...prev.shots,next],active:next.id}));
    setNotice('Maquette enregistrée dans un nouveau plan. '+(photoSaved?'Le plan de départ est intact.':'Le navigateur n’a pas pu garder la photo dans ce nouveau plan.'));
  }
  function addShot(copy:boolean) {
    if(stage.shots.length>=maxShots)return;
    const name=copy?(shot.name.trim().slice(0,63)||'Plan')+' (copie)':('Plan '+String(stage.shots.length+1).padStart(2,'0'));
    const added=copy?duplicateShot(shot,name):exampleShot(name);
    selectShot(added);
    setStage(prev=>({shots:[...prev.shots,added],active:added.id}));
    titleRef.current?.focus();
  }
  function addLaboratory() {
    if(initial.locked||stage.shots.length>maxShots-2)return;
    const [opening,ending]=laboratoryShots();
    selectShot(opening);
    setStage(prev=>prev.shots.length>maxShots-2?prev:{shots:[...prev.shots,opening,ending],active:opening.id});
    setNotice('Laboratoire ajouté : départ et arrivée. Retrouve les deux cadrages dans « Plan enregistré ». Les autres plans sont intacts.');
  }
  function editObject(id:string,patch:Partial<Pick<Prop,'name'|'x'|'z'|'angle'|'width'|'height'|'depth'|'material'|'elevation'>>) {
    update(s=>({...s,objects:s.objects.map(item=>item.id===id?{...item,...patch}:item)}));
  }
  function addObject(kind:Kind) {
    if(shot.objects.length>=maxObjects)return;
    const item=newObject(kind,shot.objects.length);
    update(s=>({...s,objects:[...s.objects,item]}));
    setSelection(item.id);
  }
  function editCamera(key:'position'|'target',patch:Partial<Camera['position']>) {
    update(s=>({...s,camera:{...s.camera,[key]:{...s.camera[key],...patch}}}));
  }

  function editLight(patch:Partial<Omit<Lighting,'key'>>) {
    update(s=>({...s,lighting:{...s.lighting,...patch}}));
  }
  function moveLight(patch:Partial<Point>) {
    update(s=>({...s,lighting:{...s.lighting,key:{...s.lighting.key,...patch}}}));
  }
  function applySet() {
    if(!setChoice)return;
    const plan=buildSet(setChoice);
    const furniture=architecture[setChoice];
    const actors=shot.objects.filter(o=>o.kind==='actor');
    if(actors.length+plan.objects.length>maxObjects){
      setSetMessage('Trop de personnages pour ce décor : retire quelques objets ou essaie sur un autre plan.');
      setSetChoice(null);
      return;
    }
    update(s=>({...s,floor:plan.floor,objects:[...actors,...plan.objects]}));
    setSelection(actors[0]?.id??plan.objects[0]?.id??'');
    setSetMessage(furniture.label+' : décor installé. Caméra, personnages, blocs et éclairage conservés.');
    setSetChoice(null);
  }

  function pointerAt(event:PointerEvent<HTMLCanvasElement>) {
    const rect=event.currentTarget.getBoundingClientRect();
    const x=(event.clientX-rect.left)*mapSize/rect.width,y=(event.clientY-rect.top)*mapSize/rect.height;
    return {x,y};
  }
  function beginDrag(event:PointerEvent<HTMLCanvasElement>) {
    if(event.button!==0||drag.current)return;
    const at=pointerAt(event);
    const handle=pickMap(shot,at.x,at.y);
    if(!handle)return;
    const world=unprojectMap(at.x,at.y);
    drag.current={handle,pointer:event.pointerId,dx:handle.x-world.x,dz:handle.z-world.z};
    event.currentTarget.setPointerCapture(event.pointerId);
    if(handle.kind==='object')setSelection(handle.id);
  }
  function moveDrag(event:PointerEvent<HTMLCanvasElement>) {
    const d=drag.current;
    if(!d||event.pointerId!==d.pointer)return;
    const at=pointerAt(event), world=unprojectMap(at.x,at.y);
    const patch={x:coord(world.x+d.dx),z:coord(world.z+d.dz)};
    if(d.handle.kind==='object')editObject(d.handle.id,patch);
    else if(d.handle.kind==='light')moveLight(patch);
    else editCamera(d.handle.kind,patch);
  }
  function stopDrag(event:PointerEvent<HTMLCanvasElement>) {
    if(drag.current?.pointer===event.pointerId)drag.current=null;
  }

  async function exportImage(target:'download'|'video'|'images'|'director',confirmed=false) {
    if(busy||renderError)return;
    if(!confirmed&&((target==='video'&&hasImage)||(target==='images'&&hasStill))){setNotice('');setReplace(target);return;}
    setReplace(null);setBusy(true);setNotice('');
    const filename=(shot.name.trim().normalize('NFD').replace(/\p{Diacritic}/gu,'').replace(/[^a-z\d]+/gi,'-').replace(/^-|-$/g,'').toLowerCase()||'plan')+'-plateau-3d.png';
    try {
      const canvas=document.createElement('canvas');
      if(!renderCamera(canvas,shot,true))throw Error('Canvas unavailable');
      const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(data=>data?resolve(data):reject(Error('PNG unavailable')),'image/png'));
      if(target!=='download') {
        const file=new File([blob],filename,{type:'image/png'});
        if(target==='video')await onUseImage(file);
        else if(target==='director'){await sendFrame(file,shot.name,'Plateau 3D');return;}
        else onUseStill(file);
        setNotice('Référence envoyée dans '+(target==='video'?'Vidéo.':'Images.'));
      } else {
        const url=URL.createObjectURL(blob);
        const link=document.createElement('a');link.href=url;link.download=filename;
        document.body.append(link);link.click();link.remove();
        window.setTimeout(()=>URL.revokeObjectURL(url),30_000);
        setNotice('Image du cadre téléchargée.');
      }
    } catch {setNotice('Impossible d’exporter le cadre. Réessaie dans un navigateur compatible Canvas.');}
    finally{setBusy(false);}
  }
  const position=shot.camera.position,target=shot.camera.target;

  return <main className="studio stage-3d" hidden={!active} id="plateau-studio" tabIndex={-1}>
    <div className="workspace-title"><div><p className="eyebrow"><span/> PRÉVISUALISATION · HORS LIGNE</p><h1>Plateau 3D</h1>
      <p className="subtitle">Construis le lieu, trouve ta lumière et teste ton cadrage avant la génération vidéo.</p></div><small className="stage-build">Kit {build.trim()}</small></div>

    <section className="panel stage-shotbar" aria-label="Plans 3D">
      <label>Plan enregistré<select value={shot.id} onChange={event=>{const next=stage.shots.find(s=>s.id===event.target.value);if(next)selectShot(next);}}>
        {stage.shots.map(s=><option key={s.id} value={s.id}>{s.name.trim()||'Plan sans titre'}</option>)}
      </select></label>
      <label>Titre du plan<input ref={titleRef} type="text" maxLength={72} value={shot.name} onChange={event=>{const name=event.target.value;update(s=>({...s,name}));}}/></label>
      <label>Format du cadre<select value={shot.format} onChange={event=>{const format=event.target.value as Format;update(s=>({...s,format}));}}>
        {(Object.keys(formats) as Format[]).map(id=><option key={id} value={id}>{formats[id].label}</option>)}
      </select></label>
      <div className="stage-actions">
        <button className="quiet" type="button" disabled={stage.shots.length>=maxShots} onClick={()=>addShot(false)}>+ Nouveau plan</button>
        <button className="quiet" type="button" disabled={stage.shots.length>=maxShots} onClick={()=>addShot(true)}>Dupliquer le plan</button>
        <button className="quiet" type="button" disabled={initial.locked||stage.shots.length>maxShots-2} onClick={addLaboratory}>+ Laboratoire · 2 cadrages</button>
      </div>
      {(saveError||initial.locked)&&<p className="stage-feedback stage-warn" role="status">{initial.locked?'Impossible de lire la sauvegarde. La copie existante ne sera pas remplacée.':'Impossible de sauvegarder les réglages dans ce navigateur.'}</p>}
      {stage.shots.length>=maxShots&&<p className="stage-feedback">Limite de {maxShots} plans atteinte.</p>}
    </section>

    <div className="stage-board">
      <section className="panel stage-view-panel" aria-labelledby="camera-view-title">
        <div className="panel-head"><div className="section-icon"><Icon name="video"/></div>
          <div><h2 id="camera-view-title" tabIndex={-1}>Vue caméra</h2><p>{overlay?.opacity?"Comparaison avec la photo · PNG exporté sans photo":"Le cadrage exact de ton PNG"}</p></div>
        </div>
        <div className="stage-camera-screen" data-format={shot.format}><canvas ref={cameraCanvas} role="img" aria-label="Cadrage 3D en perspective"/></div>
        <div className="stage-view-actions">
          <div className="stage-actions">
            <button type="button" className="quiet" disabled={busy||renderError} onClick={()=>void exportImage('download')}><Icon name="download" size={16}/> Télécharger le PNG</button>
            <button type="button" className="primary" disabled={busy||renderError} onClick={()=>void exportImage('video')}><Icon name="image" size={16}/> Utiliser dans Vidéo</button>
            <button type="button" className="quiet" disabled={busy||renderError} onClick={()=>void exportImage('images')}><Icon name="image" size={16}/> Utiliser dans Images</button>
            <button type="button" className="quiet" disabled={busy||renderError} onClick={()=>void exportImage('director')}>Utiliser dans Réalisation</button>
          </div>
          {replace && <div className="stage-confirm" role="group" aria-label="Remplacement de l’image"><p>{replace==='video'?'Vidéo contient déjà une image de départ.':'Images contient déjà une référence.'} La remplacer par ce cadre ?</p>
            <div className="stage-actions"><button type="button" className="quiet" onClick={()=>setReplace(null)}>Annuler</button>
              <button type="button" className="quiet" onClick={()=>void exportImage(replace,true)}>Remplacer l’image</button></div></div>}
          {(notice||renderError)&&<p className="stage-feedback" role="status">{renderError?'Le navigateur ne permet pas de dessiner le cadre 3D.':notice}</p>}
          <p>Le PNG sert de référence de composition. Il ne rend pas les personnages réalistes et ne lance aucun calcul vidéo.</p>
          <BlenderBridge shot={shot} active={active}/>
        </div>
      </section>

      <section className="panel stage-view-panel" aria-labelledby="map-view-title">
        <div className="panel-head"><div className="section-icon"><Icon name="cube"/></div>
          <div><h2 id="map-view-title">Vue du dessus</h2><p>Place le décor, la caméra et la source de lumière</p></div>
        </div>
        <div className="stage-map-toolbar"><div className="stage-actions" aria-label="Mode du plateau">
          <button type="button" className="quiet" aria-pressed={!construction} onClick={()=>setConstruction(false)}>Placement</button>
          <button type="button" className="quiet" aria-pressed={construction} onClick={()=>setConstruction(true)}>Construction</button>
        </div><p>{construction?'Édition par blocs de 1 m':'Objets, caméra et lumière'}</p></div>
        <div hidden={construction}>
        <div className="stage-map-screen"><canvas ref={mapCanvas} width={mapSize} height={mapSize} role="img" aria-label="Plan du plateau vu du dessus"
          onPointerDown={beginDrag} onPointerMove={moveDrag} onPointerUp={stopDrag} onPointerCancel={stopDrag} onLostPointerCapture={stopDrag}/></div>
        <p className="stage-map-key"><span><i/> Caméra</span><span><i/> Cible</span><span><i/> Lumière</span> Glisse les repères ou utilise les réglages ci-dessous.</p>
        </div>
        <StageBuilder key={shot.id} active={active&&construction} shot={shot} onChange={voxels=>update(s=>({...s,voxels}))}/>
      </section>
    </div>

    <PhotoWorkshop key={shot.id} shot={shot} canCreate={!initial.locked&&stage.shots.length<maxShots} onCreate={createPhotoShot} onOverlay={setOverlay}/>

    <div className="stage-inspectors stage-environment">
      <section className="panel stage-settings" aria-labelledby="stage-set-controls">
        <div className="panel-head"><div className="section-icon"><Icon name="cube"/></div><div><h2 id="stage-set-controls">Architecture</h2><p>Choisis un décor de départ, puis modifie chaque élément.</p></div></div>
        <div className="stage-settings-body">
          <div className="stage-tiles" aria-label="Décors de départ">
            {(Object.keys(architecture) as Architecture[]).map(id=><button type="button" className="quiet stage-tile" key={id}
              aria-pressed={setChoice===id} onClick={()=>{setSetChoice(id);setSetMessage('');}}>
              <strong>{architecture[id].label}</strong><span>{architecture[id].description}</span>
            </button>)}
          </div>
          {setChoice&&<div className="stage-confirm" role="group" aria-label="Remplacement du décor">
            <p>Installer <strong>{architecture[setChoice].label}</strong> remplace le décor modulaire et le sol du plan. Les constructions par blocs, la caméra, la lumière et les personnages ne changent pas. Tu peux dupliquer le plan avant de remplacer le décor.</p>
            <div className="stage-actions"><button type="button" className="quiet" onClick={()=>setSetChoice(null)}>Annuler</button>
              <button type="button" className="primary" onClick={applySet}>Remplacer le décor</button></div>
          </div>}
          {setMessage&&<p role="status" className="stage-feedback">{setMessage}</p>}
          <label>Matière du sol<select value={shot.floor} onChange={event=>{const floor=event.target.value as Material;update(s=>({...s,floor}));}}>
            {(Object.keys(materials) as Material[]).map(key=><option key={key} value={key}>{materials[key].label}</option>)}
          </select></label>
          <p className="stage-feedback">Ajoute des murs, fenêtres, passages, piliers, tables ou blocs dans <strong>Personnages et décor</strong>. Clique sur un élément dans le plan du dessus pour le sélectionner.</p>
        </div>
      </section>
      <section className="panel stage-settings" aria-labelledby="stage-light-controls">
        <div className="panel-head"><div className="section-icon"><Icon name="spark"/></div><div><h2 id="stage-light-controls">Ambiance lumineuse</h2><p>La source principale et la lumière ambiante colorent la vue caméra.</p></div></div>
        <div className="stage-settings-body">
          <div className="stage-tiles stage-light-tiles" aria-label="Préréglages d’éclairage">
            {Object.values(lightingPresets).map(preset=><button type="button" className="quiet stage-tile" key={preset.label}
              onClick={()=>update(s=>({...s,lighting:preset.create()}))}>
              <strong>{preset.label}</strong><span>{preset.description}</span>
            </button>)}
          </div>
          <div className="stage-axis">
            <fieldset><legend>Source principale</legend>
              <Slider label="Lumière · gauche / droite" value={shot.lighting.key.x} min={-7} max={7} change={x=>moveLight({x})}/>
              <Slider label="Lumière · hauteur" value={shot.lighting.key.y} min={.2} max={6} change={y=>moveLight({y})}/>
              <Slider label="Lumière · profondeur" value={shot.lighting.key.z} min={-7} max={7} change={z=>moveLight({z})}/>
              <Slider label="Intensité de la source" value={shot.lighting.strength} min={0} max={2.4} step={.05} unit="×" change={strength=>editLight({strength})}/>
              <label className="stage-light-color">Couleur de la source<input type="color" value={shot.lighting.color} onChange={event=>editLight({color:event.target.value})}/></label>
            </fieldset>
            <fieldset><legend>Lumière ambiante</legend>
              <Slider label="Intensité ambiante" value={shot.lighting.fill} min={0} max={1.2} step={.05} unit="×" change={fill=>editLight({fill})}/>
              <Slider label="Brume de profondeur" value={Math.round(shot.lighting.fog*100)} min={0} max={80} step={1} unit=" %" change={percent=>editLight({fog:percent/100})}/>
              <label className="stage-light-color">Couleur ambiante<input type="color" value={shot.lighting.fillColor} onChange={event=>editLight({fillColor:event.target.value})}/></label>
              <p className="stage-feedback">Réduis l’ambiance pour renforcer les ombres, ou ajoute un peu de brume pour séparer les plans.</p>
            </fieldset>
          </div>
        </div>
      </section>
    </div>

    <div className="stage-inspectors">
      <section className="panel stage-settings" aria-labelledby="stage-camera-controls">
        <div className="panel-head"><div className="section-icon"><Icon name="tune"/></div><div><h2 id="stage-camera-controls">Réglages caméra</h2><p>Position, point visé et angle de champ</p></div></div>
        <div className="stage-settings-body">
          <div className="stage-actions" aria-label="Préréglages de cadrage">
            {([['wide','Plan large'],['medium','Plan moyen'],['close','Gros plan']] as const).map(([id,label])=><button type="button" className="quiet" key={id}
              onClick={()=>update(s=>({...s,camera:preset(s,obj,id)}))}>{label}</button>)}
          </div>
          <div className="stage-axis">
            <fieldset><legend>Position caméra</legend>
              <Slider label="Caméra · gauche / droite" value={position.x} min={-7} max={7} change={x=>editCamera('position',{x})}/>
              <Slider label="Caméra · hauteur" value={position.y} min={.15} max={6} step={.05} change={y=>editCamera('position',{y})}/>
              <Slider label="Caméra · profondeur" value={position.z} min={-7} max={7} change={z=>editCamera('position',{z})}/>
            </fieldset>
            <fieldset><legend>Point visé</legend>
              <Slider label="Cible · gauche / droite" value={target.x} min={-7} max={7} change={x=>editCamera('target',{x})}/>
              <Slider label="Cible · hauteur" value={target.y} min={0} max={6} step={.05} change={y=>editCamera('target',{y})}/>
              <Slider label="Cible · profondeur" value={target.z} min={-7} max={7} change={z=>editCamera('target',{z})}/>
            </fieldset>
          </div>
          <Slider label="Angle de champ" value={shot.camera.fov} min={18} max={85} step={1} unit="°" change={fov=>update(s=>({...s,camera:{...s.camera,fov:clamp(fov,18,85)}}))}/>
          <Slider label="Inclinaison latérale" value={shot.camera.roll??0} min={-180} max={180} step={.5} unit="°" change={roll=>update(s=>({...s,camera:{...s.camera,roll}}))}/>
        </div>
      </section>
      <section className="panel stage-settings" aria-labelledby="stage-object-controls">
        <div className="panel-head"><div className="section-icon"><Icon name="cube"/></div><div><h2 id="stage-object-controls">Personnages et décor</h2><p>Formes simples pour travailler la mise en scène</p></div></div>
        <div className="stage-settings-body">
          <div className="stage-actions">{(Object.keys(kinds) as Kind[]).map(kind=><button type="button" className="quiet" key={kind} disabled={shot.objects.length>=maxObjects} onClick={()=>addObject(kind)}>+ {kinds[kind]}</button>)}</div>
          {shot.objects.length>=maxObjects&&<p className="stage-feedback">Limite de {maxObjects} objets pour ce plan.</p>}
          <label>Objet sélectionné<select value={obj?.id??''} onChange={event=>setSelection(event.target.value)}>
            <option value="">Aucun</option>
            {shot.objects.map(item=><option value={item.id} key={item.id}>{item.name.trim()||kinds[item.kind]}</option>)}
          </select></label>
          {obj && <>
            <label>Nom de l’objet<input value={obj.name} maxLength={48} onChange={event=>editObject(obj.id,{name:event.target.value})}/></label>
            <Slider label="Objet · gauche / droite" min={-7} max={7} value={obj.x} change={x=>editObject(obj.id,{x})}/>
            <Slider label="Objet · profondeur" min={-7} max={7} value={obj.z} change={z=>editObject(obj.id,{z})}/>
            <Slider label="Objet · hauteur au-dessus du sol" min={0} max={5} value={obj.elevation} change={elevation=>editObject(obj.id,{elevation})}/>
            <Slider label="Orientation" min={-180} max={180} step={1} value={obj.angle} unit="°" change={angle=>editObject(obj.id,{angle})}/>
            {obj.kind!=='actor'&&<>
              <label>Matière de l’objet<select value={obj.material} onChange={event=>editObject(obj.id,{material:event.target.value as Material})}>
                {(Object.keys(materials) as Material[]).map(key=><option key={key} value={key}>{materials[key].label}</option>)}
              </select></label>
              <div className="stage-dimensions" aria-label="Dimensions de l’objet">
                <Slider label="Largeur de l’objet" min={.2} max={9} step={.05} value={obj.width} change={width=>editObject(obj.id,{width})}/>
                <Slider label="Hauteur de l’objet" min={.3} max={5} step={.05} value={obj.height} change={height=>editObject(obj.id,{height})}/>
                <Slider label="Épaisseur de l’objet" min={.1} max={4} step={.05} value={obj.depth} change={depth=>editObject(obj.id,{depth})}/>
              </div>
            </>}
            <button type="button" className="quiet stage-remove" onClick={()=>{update(s=>({...s,objects:s.objects.filter(item=>item.id!==obj.id)}));setSelection('');}}>Retirer l’objet du plan</button>
          </>}
        </div>
      </section>
    </div>
    <p className="stage-footer"><Icon name="drive" size={16}/> Les plans 3D restent dans ce navigateur. Garde des PNG pour retrouver les cadrages sur un autre ordinateur.</p>
  </main>;
}
