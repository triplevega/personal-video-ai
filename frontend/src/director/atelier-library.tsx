import { useEffect, useState } from 'react';
import { Icon } from '../icons';
import { clearInbox, readInbox, uuidPattern } from '../creation-bridge';
import type { Creation } from '../creation-bridge';
import { json } from './engine';
import { Picture } from './panels';

type Still={id:string;prompt:string;state:string};
type Clip={id:string;title:string;duration?:number;format?:Creation['format']};
type Kind=Creation['kind'];
const size=30;
export const stillFileUrl=(id:string)=>'/api/stills/jobs/'+encodeURIComponent(id)+'/file';
export async function fetchStill(item:Creation){
  if(item.file)return item.file;
  if(item.source!=='Images'||!uuidPattern.test(item.id))throw Error('Image de l’atelier indisponible.');
  const response=await fetch(stillFileUrl(item.id));
  const size=Number(response.headers.get('Content-Length')||0);
  if(!response.ok||size>10_000_000)throw Error('Cette image est trop lourde ou n’est plus archivée.');
  const blob=await response.blob();
  if(blob.type!=='image/png'||!blob.size||blob.size>10_000_000)throw Error('Cette image PNG ne peut pas être reprise.');
  return new File([blob],'image-'+item.id.slice(0,8)+'.png',{type:'image/png'});
}

export function AtelierLibrary({onImage,onClip,transfer}:{transfer:string;onImage:(creation:Creation,key:'start'|'end')=>Promise<void>;onClip:(creation:Creation)=>void;}){
  const [images,setImages]=useState<Creation[]>([]);
  const [clips,setClips]=useState<Creation[]>([]);
  const [inbox,setInbox]=useState<Creation>();
  const [current,setCurrent]=useState<Creation>();
  const [mode,setMode]=useState<Kind>(new URLSearchParams(transfer).has('clip')?'clip':'image');
  const [search,setSearch]=useState('');
  const [offset,setOffset]=useState(0);
  const [more,setMore]=useState(false);
  const [busy,setBusy]=useState(false);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const params=new URLSearchParams(transfer);
  const receivedId=params.get('image')||params.get('clip');
  const featured=!current&&!(params.has('reception')&&inbox)&&receivedId&&uuidPattern.test(receivedId)?receivedId:null;
  useEffect(()=>{
    let active=true;
    void readInbox().then(value=>{if(active)setInbox(value);}).catch(()=>{});
    return ()=>{active=false;};
  },[]);
  useEffect(()=>{
    let active=true;
    const controller=new AbortController();
    const local=mode==='image'
      ? json<Still[]>('/api/stills/jobs?limit='+size+'&offset='+offset,{signal:controller.signal}).then(rows=>{
        if(!active)return;
        setImages(rows.filter(r=>r.state==='ready'&&uuidPattern.test(r.id)).map(r=>({id:r.id,title:r.prompt,kind:'image',source:'Images'})));setMore(rows.length===size);
        const wanted=new URLSearchParams(transfer).get('image');
        if(wanted&&uuidPattern.test(wanted)&&!rows.some(r=>r.id===wanted&&r.state==='ready')&&offset===0){
          setCurrent(p=>p||{id:wanted,kind:'image',title:'Image envoyée depuis l’atelier Images',source:'Images'});
        }
      })
      : json<Clip[]>('/api/montage/clips',{signal:controller.signal}).then(rows=>{
        if(active)setClips(rows.filter(r=>uuidPattern.test(r.id)).map(r=>({id:r.id,title:r.title,kind:'clip',source:'Vidéo',duration:r.duration,format:r.format})));
      });
    setLoading(true);setError('');
    void local.catch(()=>{if(active)setError('Bibliothèque indisponible. Vérifie le serveur local.');}).finally(()=>{if(active)setLoading(false);});
    return ()=>{active=false;controller.abort();};
  },[mode,offset,transfer]);

  const list=mode==='image'?images:clips;
  const featuredItem=featured?list.find(item=>item.id===featured):undefined;
  const desired=params.has('reception')?inbox:undefined;
  const pick=current||desired||featuredItem;
  const filtered=list.filter(item=>item.title.toLowerCase().includes(search.trim().toLowerCase()));
  function choose(kind:Kind){setMode(kind);setOffset(0);setSearch('');setCurrent(undefined);}
  async function add(key:'start'|'end'){
    if(!pick||pick.kind!=='image'||busy)return;
    setError('');setBusy(true);
    try{await onImage(pick,key);}
    catch(issue){setError(issue instanceof Error?issue.message:'Impossible de récupérer cette image.');}
    finally{setBusy(false);}
  }
  async function removePending(){
    if(!inbox)return;
    try{await clearInbox(inbox.id);setInbox(undefined);setCurrent(p=>p?.id===inbox.id?undefined:p);}
    catch{setError('Impossible de retirer l’envoi de l’atelier.');}
  }
  return <section className="d-creations" aria-label="Créations des ateliers">
    <p className="d-hint">Réutilise une image ou un MP4 déjà sauvegardé. Rien n’est envoyé en ligne par ce passage.</p>
    {inbox&&<div className="d-creation-pick"><span className="d-kicker">ENVOI · {inbox.source}</span><strong>{inbox.title}</strong><div className="d-row"><button type="button" onClick={()=>setCurrent(inbox)}>Reprendre cette image</button><button type="button" onClick={()=>void removePending()}>Retirer l’envoi</button></div></div>}
    {pick&&<div className="d-creation-pick">
      <span className="d-kicker">{pick.source} · {pick.kind==='image'?'IMAGE':'MP4'}</span>
      <strong>{pick.title}</strong>
      {pick.kind==='image'&& (pick.file?<Picture file={pick.file}/>:<img src={stillFileUrl(pick.id)} alt="Aperçu de l’image archivée" loading="lazy"/>)}
      <div className="d-row">{pick.kind==='image'?<>
        <button type="button" disabled={busy} onClick={()=>void add('start')}>Image de départ du plan</button>
        <button type="button" disabled={busy} onClick={()=>void add('end')}>Image de fin du plan</button>
      </>:<button type="button" onClick={()=>onClip(pick)}>Ajouter comme prise</button>}</div>
    </div>}
    <div className="d-row" role="group" aria-label="Bibliothèque des ateliers">
      <button type="button" aria-pressed={mode==='image'} onClick={()=>choose('image')}>Images archivées</button>
      <button type="button" aria-pressed={mode==='clip'} onClick={()=>choose('clip')}>Clips archivés</button>
    </div>
    <label className="d-field"><span>Filtrer cette liste</span><input value={search} onChange={event=>setSearch(event.target.value)} placeholder="Couloir, Mara…"/></label>
    {loading?<p className="d-hint">Lecture de la bibliothèque…</p>:!filtered.length?<p className="d-hint">Aucun élément dans cette liste.</p>:
      <ul className="d-creation-list">{filtered.map(item=><li key={item.id}><button type="button" aria-pressed={pick?.id===item.id} onClick={()=>setCurrent(item)}><Icon name={item.kind==='image'?'image':'video'} size={15}/><span>{item.title||'Sans titre'}</span></button></li>)}</ul>}
    {mode==='image'&&(more||offset>0)&&<div className="d-row"><button type="button" disabled={!offset||loading} onClick={()=>setOffset(n=>Math.max(0,n-size))}>Précédentes</button><button type="button" disabled={!more||loading} onClick={()=>setOffset(n=>n+size)}>Plus anciennes</button></div>}
    {error&&<p className="d-hint" role="alert">{error}</p>}
  </section>;
}
