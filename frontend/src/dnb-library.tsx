import {useEffect,useRef,useState} from 'react';
import {dnbFamilies,dnbTemplates,templateGroove} from './dnb-templates';
import {parseGroove,renderGroove,type Groove} from './groove-model';
export const previousGrooveKey='v-studio:groove-template-previous:1';
function readPrevious(){try{return parseGroove(localStorage.getItem(previousGrooveKey))}catch{return null}}
export function DnbLibrary({current,onLoad,pauseCurrent,stopSignal}:{current:Groove;onLoad:(g:Groove)=>void;pauseCurrent:()=>void;stopSignal:number}){
 const [chosen,setChosen]=useState(''),[previous,setPrevious]=useState(readPrevious),[previewName,setPreviewName]=useState(''),[notice,setNotice]=useState('');
 const audio=useRef<HTMLAudioElement>(null),url=useRef('');
 const item=dnbTemplates.find(x=>x.id===chosen);
 function stopPreview(){audio.current?.pause();if(url.current){URL.revokeObjectURL(url.current);url.current='';}audio.current?.removeAttribute('src');audio.current?.load();setPreviewName('')}
 useEffect(()=>()=>{if(url.current)URL.revokeObjectURL(url.current)},[]);
 useEffect(()=>{stopPreview()},[stopSignal]);
 function preview(){if(!item)return;stopPreview();pauseCurrent();const blob=renderGroove(templateGroove(item.id));const href=URL.createObjectURL(blob);url.current=href;setPreviewName(item.name);if(audio.current){audio.current.src=href;void audio.current.play().catch(()=>{})}}
 function backup(g:Groove){setPrevious(g);try{localStorage.setItem(previousGrooveKey,JSON.stringify(g))}catch{}}
 function activate(){if(!item)return;stopPreview();backup(current);onLoad(templateGroove(item.id));setNotice(item.name+' chargé. Toutes les pistes sont modifiables.')}
 function restore(){if(!previous)return;stopPreview();const old=previous;backup(current);onLoad(old);setNotice('Motif précédent restauré.')}
 return <div className="dnb-library">
  <div className="sound-actions"><strong>Bibliothèque · 50 templates DnB originaux</strong><select aria-label="Template drum and bass" value={chosen} onChange={e=>{stopPreview();setChosen(e.target.value);setNotice('')}}><option value="">Choisir un template…</option>{dnbFamilies.map(f=><optgroup label={f} key={f}>{dnbTemplates.filter(t=>t.family===f).map(t=><option key={t.id} value={t.id}>{t.id.slice(4)} · {t.name} · {t.bpm} BPM</option>)}</optgroup>)}</select><button className="quiet" disabled={!item} onClick={preview}>Préécouter le template</button><button className="primary" disabled={!item} onClick={activate}>Charger dans la groovebox</button><button className="quiet" disabled={!previous} onClick={restore}>Revenir au motif précédent</button></div>
  <div className="sound-actions dnb-library-preview"><audio ref={audio} controls preload="none" loop hidden={!previewName}/>{previewName&&<small>Préécoute · {previewName}</small>}{notice&&<small role="status">{notice}</small>}</div>
  <p className="sound-hint">Choisis un motif dans les cinq familles. La préécoute ne remplace pas ta composition. Charger change uniquement le motif de la groovebox, pas les pistes déjà importées dans le mixage. Aucune musique commerciale n'est intégrée.</p>
 </div>
}
