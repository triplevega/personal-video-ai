import { useState } from 'react';
import { Icon } from './icons';
import { castStory, castingBrief, castingIdentity, castingImagePrompt, castingThemes, sampleSynopsis } from './story-casting';
import type { CastingIdea } from './story-casting';
import './story-casting.css';

type Props={canLink:boolean; hasIdentity:boolean; onLink:(data:{name:string;token:string;brief:string})=>boolean; onImagePrompt:(prompt:string)=>void};
type Edits={name:string;look:string};
const key='v-studio:story-casting:v1';
function readInputs():{synopsis:string;preference:string}{
  try{const p=JSON.parse(localStorage.getItem(key)||'null');
    if(typeof p?.synopsis==='string'&&typeof p?.preference==='string')return {synopsis:p.synopsis.slice(0,2400),preference:p.preference};
  }catch{/* Still usable without storage. */}
  return {synopsis:'',preference:'auto'};
}
export function StoryCasting({canLink,hasIdentity,onLink,onImagePrompt}:Props){
  const [initial]=useState(readInputs);
  const [synopsis,setSynopsis]=useState(initial.synopsis);
  const [preference,setPreference]=useState(initial.preference);
  const [result,setResult]=useState(()=>castStory(initial.synopsis,initial.preference));
  const [selected,setSelected]=useState('');
  const [edits,setEdits]=useState<Record<string,Edits>>({});
  const [notice,setNotice]=useState('');
  const [pending,setPending]=useState(false);
  const active=result?.cards.find(c=>c.id===selected)??result?.cards[0];
  const changed=active ? edits[active.id]??{name:active.role,look:active.look} : null;
  const ready=!!changed?.name.trim()&&!!changed.look.trim();
  function generate(){
    setNotice('');setPending(false);
    const produced=castStory(synopsis,preference);
    setResult(produced);setSelected('');setEdits({});
    if(!produced){setNotice('Ajoute deux ou trois phrases : qui agit et qu’est-ce qui vient déranger la situation ?');return;}
    try{localStorage.setItem(key,JSON.stringify({synopsis,preference}));}catch{/* No model or service required. */}
  }
  function brief(idea:CastingIdea,data:Edits){
    return castingBrief({...idea,look:data.look},data.name)+'\n\nPiste de portrait : '+castingImagePrompt(data.look);
  }
  function saveFile(idea:CastingIdea,data:Edits){
    const blob=new Blob([brief(idea,data)+'\n'],{type:'text/plain;charset=utf-8'});
    const url=URL.createObjectURL(blob), a=document.createElement('a');
    a.href=url;a.download='fiche-'+castingIdentity(data.name).token+'.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),30_000);
  }
  function apply(idea:CastingIdea,data:Edits){
    if(!canLink||!ready)return;
    const ok=onLink({...castingIdentity(data.name),brief:brief(idea,data)});
    setPending(false);
    setNotice(ok?'Fiche liée au brouillon LoRA. Ajoute ensuite des photos de ce personnage.':'Le brouillon contient déjà des images. Ouvre un nouveau projet pour lier cette fiche.');
  }
  function patch(data:Partial<Edits>){
    if(!active||!changed)return;
    setEdits(current=>({...current,[active.id]:{...changed,...data}}));setPending(false);setNotice('');
  }
  return <details className="story-casting">
    <summary><span className="section-icon"><Icon name="portrait" size={18}/></span><span><strong>Casting d’après un scénario</strong><small>Trois pistes de rôles et de jeu, inspirées du cinéma.</small></span><Icon name="chevron" size={16}/></summary>
    <div className="story-casting-body">
      <p className="field-note">Décris les personnages et ce qui bouleverse leur situation. L’atelier rapproche les thèmes repérés d’une petite cinémathèque locale. Il suggère des rôles possibles, sans inventer des faits sur ton film ni copier le visage d’un acteur.</p>
      <div className="lora-field"><label htmlFor="story-synopsis">Résumé du scénario</label><textarea id="story-synopsis" rows={4} maxLength={2400} placeholder="Qui est au centre du film ? Que veut cette personne ? Qu’est-ce qui lui résiste ?" value={synopsis} onChange={e=>{setSynopsis(e.target.value);setNotice('');}}/></div>
      <div className="lora-field"><label htmlFor="story-angle">Angle de lecture</label><select id="story-angle" value={preference} onChange={e=>setPreference(e.target.value)}><option value="auto">Repérer le thème dans le résumé</option>{castingThemes.map(t=><option key={t.key} value={t.key}>{t.label}</option>)}</select></div>
      <div className="story-actions">
        <button type="button" className="quiet" onClick={()=>{setSynopsis(sampleSynopsis);setPreference('auto');setNotice('');}} disabled={!!synopsis.trim()}>Essayer avec Mara</button>
        <button type="button" className="primary" onClick={generate}>Proposer un casting</button>
        {(synopsis||result)&&<button type="button" className="quiet" onClick={()=>{setSynopsis('');setPreference('auto');setResult(null);setSelected('');setEdits({});setPending(false);setNotice('');try{localStorage.removeItem(key);}catch{/* Local draft only. */}}}>Effacer le résumé</button>}
      </div>
      {result&&active&&changed&&<>
        <p className="story-anchor"><strong>{result.theme}</strong><br/>Point de départ : « {result.anchor} »</p>
        <div className="story-roles" role="group" aria-label="Pistes de casting">{result.cards.map((idea,index)=><button type="button" className="quiet" aria-pressed={idea.id===active.id} key={idea.id} onClick={()=>{setSelected(idea.id);setPending(false);setNotice('');}}>{index+1}. {edits[idea.id]?.name.trim()||idea.role}</button>)}</div>
        <article className="story-card" aria-label="Fiche de casting">
          <div className="lora-field"><label htmlFor="story-name">Nom du rôle ou du personnage</label><input id="story-name" value={changed.name} maxLength={70} onChange={e=>patch({name:e.target.value})}/></div>
          {active.storyCue&&<p className="field-note">Piste à partir de ton texte : « {active.storyCue} »</p>}
          <dl><div><dt>Utilité dans le film</dt><dd>{active.function}</dd></div><div><dt>Ce qui le tiraille</dt><dd>{active.tension}</dd></div><div><dt>Direction de jeu</dt><dd>{active.acting}</dd></div><div><dt>Mini-essai caméra</dt><dd>{active.audition}</dd></div><div><dt>Repère cinéma</dt><dd>{active.reference.title}. {active.reference.angle} <a href={active.reference.url} target="_blank" rel="noreferrer">Fiche du film ↗</a></dd></div></dl>
          <div className="lora-field"><label htmlFor="story-look">Silhouette et costume (modifiables)</label><textarea id="story-look" rows={2} maxLength={430} value={changed.look} onChange={e=>patch({look:e.target.value})}/></div>
          <div className="story-actions">
            <button type="button" className="quiet" disabled={!ready} onClick={()=>saveFile(active,changed)}>Télécharger la fiche</button>
            <button type="button" className="quiet" disabled={!changed.look.trim()} onClick={()=>onImagePrompt(castingImagePrompt(changed.look))}>Préparer le portrait dans Images</button>
            <button type="button" className="quiet" disabled={!canLink||!ready} onClick={()=>hasIdentity?setPending(true):apply(active,changed)}>Lier la fiche au LoRA</button>
          </div>
          {pending&&<div className="story-confirm" role="group" aria-label="Confirmer le changement de personnage"><p>Remplacer le nom et le mot déclencheur du brouillon LoRA par ceux de cette fiche ?</p><div className="story-actions"><button type="button" className="quiet" onClick={()=>setPending(false)}>Annuler</button><button type="button" className="quiet" disabled={!canLink} onClick={()=>apply(active,changed)}>Confirmer le remplacement</button></div></div>}
          {!canLink&&<p className="field-note">Ce projet contient déjà des images. Pour éviter de mélanger des personnages, crée un nouveau projet LoRA avant de lier cette fiche.</p>}
        </article>
      </>}
      {notice&&<p className="lora-message" role="status">{notice}</p>}
      <p className="field-note">Le texte validé reste dans ce navigateur. Aucune connexion, aucun modèle à installer et aucune image calculée à cette étape. Les fiches de films sont facultatives et s’ouvrent seulement si tu cliques dessus.</p>
    </div>
  </details>;
}
