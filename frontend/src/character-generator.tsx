import { useRef, useState } from 'react';
import { Icon } from './icons';
import { CharacterArt } from './character-art';
import { appearance, newCharacterCode, readCharacter, sheetText, universes, viewPrompt, views } from './character-concept';
import type { Character, Universe } from './character-concept';
import './character.css';

function saveFile(file:Blob,name:string) {
  const url=URL.createObjectURL(file);
  const a=document.createElement('a');
  a.href=url; a.download=name; document.body.append(a); a.click(); a.remove();
  window.setTimeout(()=>URL.revokeObjectURL(url),30_000);
}

async function pngFromSvg(svg:SVGSVGElement) {
  const xml=new XMLSerializer().serializeToString(svg);
  const url=URL.createObjectURL(new Blob([xml],{type:'image/svg+xml;charset=utf-8'}));
  try {
    const img = new Image();
    await new Promise<void>((resolve,reject) => {
      img.onload=()=>resolve();
      img.onerror=()=>reject(new Error('Impossible de lire la planche.'));
      img.src=url;
    });
    const output=document.createElement('canvas');
    output.width=1336; output.height=684;
    const context=output.getContext('2d');
    if(!context) throw new Error('Export PNG indisponible.');
    context.drawImage(img,0,0,output.width,output.height);
    return await new Promise<Blob>((resolve,reject)=>{
      output.toBlob(blob=>blob?resolve(blob):reject(new Error('Export PNG indisponible.')),'image/png');
    });
  } finally { URL.revokeObjectURL(url); }
}

export function CharacterGenerator({ selectedCode, canApply, hasIdentity, onApply, onPhotograph, canPhotograph }: {
  selectedCode?:string; canApply:boolean; hasIdentity:boolean; onApply:(character:Character)=>void;
  onPhotograph:(character:Character)=>void; canPhotograph:(code:string)=>boolean;
}) {
  const [expanded,setExpanded]=useState(false);
  const [character,setCharacter]=useState<Character|null>(()=>selectedCode?readCharacter(selectedCode):null);
  const [requested,setRequested]=useState<Universe>(()=>character?.requested??'mix');
  const [codeEntry,setCodeEntry]=useState(()=>character?.code??'');
  const [notice,setNotice]=useState('');
  const [codeError,setCodeError]=useState('');
  const [exporting,setExporting]=useState(false);
  const svg=useRef<SVGSVGElement>(null);

  function setDraw(value:Character) {
    setCharacter(value);
    setRequested(value.requested);
    setCodeEntry(value.code);
    setNotice('');
    setCodeError('');
  }

  function draw(universe:Universe) {
    setDraw(readCharacter(newCharacterCode(universe))!);
  }

  function replay() {
    const candidate=readCharacter(codeEntry);
    if(!candidate) { setCodeError('Code non reconnu. Exemple : adv-0012ab34.'); return; }
    setDraw(candidate);
  }

  async function exportPng() {
    if(!svg.current||!character||exporting) return;
    setExporting(true);
    setNotice('');
    try {
      const file=await pngFromSvg(svg.current);
      saveFile(file,`planche-${character.code}.png`);
      setNotice('Planche PNG prête.');
    } catch { setNotice('Le PNG n’a pas pu être préparé. La fiche texte reste disponible.'); }
    finally { setExporting(false); }
  }

  const alreadyLinked=character?.code===selectedCode;
  return <section className="concept-tool" aria-labelledby="concept-heading">
    <div className="concept-intro">
      <span className="concept-icon"><Icon name="spark" size={20}/></span>
      <div><h3 id="concept-heading">Personnage aléatoire · Croquis</h3><p>Tire une identité, une silhouette et une palette pour préparer tes références.</p></div>
      <button className="quiet" type="button" aria-expanded={expanded} aria-controls="concept-body" onClick={()=>{
        if(!expanded && !character) draw(requested);
        setExpanded(!expanded);
      }}>{expanded?'Replier':'Ouvrir le générateur'} <Icon name="chevron" size={14}/></button>
    </div>
    <div className="concept-body" id="concept-body" hidden={!expanded}>
      {character && <>
        <div className="concept-controls">
          <div className="lora-field"><label htmlFor="char-universe">Univers</label><div className="select-wrap"><select id="char-universe" value={requested} onChange={event=>draw(event.target.value as Universe)}>
            {(Object.keys(universes) as Universe[]).map(key=><option key={key} value={key}>{universes[key]}</option>)}
          </select><Icon name="chevron" size={14}/></div></div>
          <button type="button" className="quiet" onClick={()=>draw(requested)}><Icon name="refresh" size={16}/> Nouveau tirage</button>
          <div className="lora-field concept-code"><label htmlFor="char-code">Code du tirage</label><div><input id="char-code" value={codeEntry} maxLength={14} onChange={event=>{setCodeEntry(event.target.value);setCodeError('');}} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();replay();}}} spellCheck={false} autoCapitalize="off" /><button className="quiet" type="button" onClick={replay}>Rejouer</button></div></div>
        </div>
        {codeError && <p className="form-error" role="alert">{codeError}</p>}
        <CharacterArt ref={svg} value={character}/>
        <div className="concept-description">
          <div aria-live="polite"><strong>{character.name} · {character.role}</strong><p>{appearance(character)}. {character.name} {character.quirk}.</p></div>
          <div className="concept-swatches" aria-label="Palette du personnage">
            {[['Veste',character.palette.coat],['Accessoire',character.palette.accent],['Pantalon',character.palette.pants]].map(([label,hex])=>
              <span key={label} title={`${label} ${hex}`} aria-label={`${label} ${hex}`} style={{background:hex}}/>)}
          </div>
        </div>
        <details className="concept-prompts"><summary>Textes de référence par angle</summary>
          {views.map(view=><p key={view.key}><strong>{view.label} :</strong> {viewPrompt(character,view)}</p>)}
        </details>
        <p className="field-note">Les croquis sont un point de départ. Prépare des images séparées et variées pour entraîner ton LoRA ; ne mets pas la planche entière dans le jeu d’images.</p>
        <div className="concept-actions">
          <button className="quiet" type="button" disabled={!canPhotograph(character.code)} onClick={()=>onPhotograph(character)}><Icon name="image" size={15}/> Photos réalistes de ce personnage</button>
          <button className="quiet" type="button" onClick={()=>void exportPng()} disabled={exporting}><Icon name="download" size={15}/> Planche PNG</button>
          <button className="quiet" type="button" onClick={()=>saveFile(new Blob([sheetText(character)],{type:'text/plain;charset=utf-8'}),`fiche-${character.code}.txt`)}><Icon name="download" size={15}/> Fiche texte</button>
          <button className="primary" type="button" disabled={!canApply||alreadyLinked} onClick={()=>{onApply(character);setNotice('Nom et mot déclencheur ajoutés au projet.');}}>
            <Icon name={alreadyLinked?'check':'arrow'} size={15}/>{alreadyLinked?'Personnage lié':hasIdentity?'Remplacer le nom et le mot déclencheur':'Utiliser ce personnage'}
          </button>
        </div>
        {!canApply && !alreadyLinked && <p className="field-note">Ce projet contient déjà des images. Ouvre un nouveau projet pour utiliser un autre personnage sans mélanger les références.</p>}
        {notice && <p role="status" className="lora-message">{notice}</p>}
      </>}
    </div>
  </section>;
}
