import {useEffect,useState} from 'react';
import {Icon} from './icons';

export const MAX_STILL_REFERENCES=6;
export const stillRoles={
  character:{title:'Personnages',hint:'Identité, visage, silhouette, costumes.',note:'Ex. la femme à gauche / même personnage de profil'},
  decor:{title:'Décors',hint:'Architecture, mobilier et matières.',note:'Ex. garder les verrières et les matières'},
  lighting:{title:'Ambiance lumineuse',hint:'Éclairage, ombres, couleur et atmosphère.',note:'Ex. lumière rasante et contre-jour bleuté'},
} as const;
export type StillRole=keyof typeof stillRoles;
export type StillExtra={id:string;file:File;role:StillRole;note:string};
export function orderedRefs(refs:StillExtra[]):StillExtra[]{
  return (Object.keys(stillRoles) as StillRole[]).flatMap(role=>refs.filter(r=>r.role===role));
}
function Thumb({file}:{file:File}){
  const [url,setUrl]=useState('');
  useEffect(()=>{const u=URL.createObjectURL(file);setUrl(u);return()=>URL.revokeObjectURL(u);},[file]);
  return url?<img src={url} alt="Référence"/>:null;
}
type FieldsProps={refs:StillExtra[];hasComposition:boolean;busy:boolean;enabled:boolean;dom:(suffix:string)=>string;
  onAdd:(role:StillRole,files:File[])=>void;onRemove:(id:string)=>void;onNote:(id:string,note:string)=>void};
export function StillReferenceFields({refs,hasComposition,busy,enabled,dom,onAdd,onRemove,onNote}:FieldsProps){
  const ordered=orderedRefs(refs);
  const total=refs.length+Number(hasComposition);
  const addDisabled=busy||!enabled||total>=MAX_STILL_REFERENCES;
  return <section className="stills-role-panel" aria-label="Références par rôle">
    <div className="stills-role-heading"><strong>Références par rôle</strong><span>{total} / {MAX_STILL_REFERENCES}</span></div>
    <p>FLUX.2 Klein combine les images séparément. Sur le ROG, commence avec une image par rôle et le profil Essai.</p>
    {(Object.keys(stillRoles) as StillRole[]).map(role=>{
      const info=stillRoles[role],entries=ordered.filter(r=>r.role===role);
      return <div key={role} className="stills-role-card" onDragOver={e=>e.preventDefault()} onDrop={e=>{
        e.preventDefault();if(!addDisabled)onAdd(role,Array.from(e.dataTransfer.files));
      }}>
        <label htmlFor={dom('still-role-'+role)}>{info.title} ({entries.length})</label>
        <p>{info.hint}</p>
        <input id={dom('still-role-'+role)} type="file" multiple accept="image/png,image/jpeg,image/webp" disabled={addDisabled}
          onChange={event=>{const files=Array.from(event.currentTarget.files??[]);event.currentTarget.value='';onAdd(role,files);}}/>
        {entries.map(ref=><div key={ref.id} className="stills-role-entry">
          <div className="stills-file-thumb">
            <Thumb file={ref.file}/><strong title={ref.file.name}>Réf. {ordered.indexOf(ref)+1+Number(hasComposition)} · {ref.file.name}</strong>
            <button type="button" className="icon-btn" aria-label={'Retirer '+ref.file.name} disabled={busy} onClick={()=>onRemove(ref.id)}><Icon name="close" size={15}/></button>
          </div>
          <label>Précision (facultative)<input type="text" maxLength={180} disabled={busy} value={ref.note}
            placeholder={info.note} onChange={e=>onNote(ref.id,e.target.value)}/></label>
        </div>)}
      </div>;
    })}
    {total>=MAX_STILL_REFERENCES&&<p>Limite atteinte. Retire une référence pour en ajouter une autre.</p>}
    {!enabled&&<p>Choisis FLUX.2 Klein pour utiliser ces trois catégories. Les références déjà chargées restent disponibles.</p>}
  </section>;
}
