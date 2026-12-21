import {useEffect,useRef,useState} from 'react';
import {Icon} from './icons';
import {ReferencePreview} from './reference-preview';
import './reference-discovery.css';

export type Provider='commons'|'filmgrab'|'artstation';
export type Suggestion={provider:Provider;title:string;page:string;preview:string;credit:string;license:string;license_url:string};
type Result={results:Suggestion[];sources:Partial<Record<Provider,string>>};
const names:Record<Provider,string>={commons:'Wikimedia Commons',filmgrab:'FilmGrab',artstation:'ArtStation'};
const providers=Object.keys(names) as Provider[];
const statusText:Record<string,string>={empty:'Aucun résultat pour ce sujet',key_required:'Clé Brave requise pour les vignettes',key_rejected:'Clé refusée ou recherche Images non incluse',rate_limit:'Limite de requêtes atteinte',unavailable:'Source indisponible pour le moment'};
const ident=(item:Suggestion)=>item.page;
const maxVisible=50;
const labelOrder=(s:Suggestion,q:string)=>{
  const normalize=(text:string)=>text.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();
  const title=normalize(s.title), tokens=normalize(q).match(/[\p{L}\p{N}]{3,}/gu)??[];
  return tokens.reduce((score,token)=>score+Number(title.includes(token)),0);
};

function ranked(pool:Suggestion[],query:string) {
  const keys=new Set<string>();
  return pool.filter(item=>{const key=ident(item);if(keys.has(key))return false;keys.add(key);return true;})
    .map((item,rank)=>({item,score:labelOrder(item,query)*2.5+3*(1-rank/Math.max(1,pool.length))+Math.random()*4}))
    .sort((a,b)=>b.score-a.score).map(x=>x.item);
}

function sample(all:Suggestion[],query:string,excluded:Set<string>,saved:Set<string>,pinned:Suggestion[]=[]){
  const keep=new Set(pinned.map(ident));
  const banks=providers.map(p=>{
    const candidates=ranked(all.filter(x=>x.provider===p&&!saved.has(x.page)&&!keep.has(ident(x))),query);
    return [...candidates.filter(x=>!excluded.has(ident(x))),...candidates.filter(x=>excluded.has(ident(x)))];
  });
  const selected:Suggestion[]=[...pinned];
  while(selected.length<maxVisible&&banks.some(x=>x.length)){
    for(const bank of banks){
      if(selected.length===maxVisible)break;
      const item=bank.shift();
      if(item&&!keep.has(ident(item))){selected.push(item);keep.add(ident(item));}
    }
  }
  return selected;
}

export function ReferenceDiscovery({title,busy,saved,onKeep,retry=0}:{title:string;busy:boolean;retry?:number;saved:Set<string>;onKeep:(items:Suggestion[])=>Promise<void>}) {
  const [query,setQuery]=useState(title.slice(0,160));
  const [result,setResult]=useState<Result|null>(null);
  const [current,setCurrent]=useState<Suggestion[]>([]);
  const [checked,setChecked]=useState<Provider[]>(providers);
  const [picked,setPicked]=useState(new Set<string>());
  const [key,setKey]=useState('');
  const [error,setError]=useState('');
  const [pending,setPending]=useState(false);
  const [usedQuery,setUsedQuery]=useState('');
  const [hint,setHint]=useState('');
  const avoid=useRef(new Set<string>());
  const active=useRef<AbortController|null>(null);
  useEffect(()=>()=>active.current?.abort(),[]);
  const visible=current.filter(x=>!saved.has(x.page));
  const addable=visible.filter(x=>x.provider!=='artstation');
  const selection=addable.filter(x=>picked.has(ident(x)));
  const googleImages='https://www.google.com/search?'+new URLSearchParams({q:query.trim(),udm:'2'});
  const manualArtStation='https://www.artstation.com/search?sort_by=relevance&query='+encodeURIComponent(query.trim());
  const available=result?.results.filter(x=>!saved.has(x.page))??[];
  const canShuffle=available.some(x=>!current.some(c=>ident(c)===ident(x)))||visible.length-selection.length>1;

  async function search() {
    if(pending||busy||query.trim().length<2||!checked.length)return;
    const controller=new AbortController();
    active.current?.abort();active.current=controller;
    setError('');setHint('');setPending(true);setCurrent([]);setPicked(new Set());setResult(null);
    const q=query.trim();
    const timer=setTimeout(()=>controller.abort(),24_000);
    try {
      const response=await fetch('/api/references/discover',{
        method:'POST',headers:{'Content-Type':'application/json',...(checked.includes('artstation')&&key.trim()?{'X-vstudio-Brave-Key':key.trim()}:{})},cache:'no-store',
        body:JSON.stringify({query:q,sources:checked}),
        signal:controller.signal,
      });
      if(!response.ok)throw new Error();
      const data:Result=await response.json();
      const next=sample(data.results,q,new Set(),saved);
      avoid.current=new Set(next.map(ident));
      setResult(data);setCurrent(next);setUsedQuery(q);
    } catch {
      if(active.current===controller)setError('Recherche indisponible. Vérifie la connexion et les réglages, puis relance.');
    } finally {clearTimeout(timer);if(active.current===controller){active.current=null;setPending(false);}}
  }

  return <section className="ref-discover" aria-label="Recherche d’inspiration">
    <div className="ref-discover-head"><div><p className="eyebrow">RECHERCHE EN LIGNE</p><h3>Trouver de l’inspiration</h3></div>
      <span>{usedQuery&&result?'Sujet recherché : '+usedQuery:'Seuls les mots-clés saisis sont envoyés.'}</span></div>
    <form onSubmit={event=>{event.preventDefault();void search();}}>
      <div className="ref-discover-search">
        <label>Sujet de recherche<input value={query} onChange={event=>setQuery(event.target.value)} maxLength={160} placeholder="Ex. brutalist corridor, ou le titre d’un film"/></label>
        <button className="quiet ref-primary" type="submit" disabled={pending||busy||query.trim().length<2||!checked.length}><Icon name="search" size={16}/> Chercher des images</button>
        <button className="quiet" type="button" disabled={pending||busy||!canShuffle} onClick={()=>{
          if(!result)return;
          if(!result.results.some(x=>!saved.has(x.page)&&!avoid.current.has(ident(x))))avoid.current=new Set(current.map(ident));
          const pinned=visible.filter(x=>picked.has(ident(x)));
          const next=sample(result.results,usedQuery,avoid.current,saved,pinned);
          if(next.length) {
            const same=next.length===visible.length&&next.every((item,i)=>ident(item)===ident(visible[i]));
            if(same&&next.length>pinned.length+1)next.push(...next.splice(pinned.length,1));
            const different=next.some(x=>!visible.some(y=>ident(x)===ident(y)));
            next.forEach(x=>avoid.current.add(ident(x)));setCurrent(next);
            setHint(different?'Nouvelle sélection. Les images cochées restent affichées.':'Même réserve d’images : les résultats non cochés ont été réorganisés.');
          }
        }}><Icon name="refresh" size={15}/> Renouveler la sélection</button>
      </div>
      <div className="ref-discover-options">
        {providers.map(p=><label key={p}><input type="checkbox" checked={checked.includes(p)} disabled={pending}
          onChange={event=>setChecked(event.target.checked?[...checked,p]:checked.filter(value=>value!==p))}/>{names[p]}</label>)}
      </div>
      {query.trim()&&<div className="ref-google">
        <a className="quiet" href={googleImages} target="_blank" rel="noopener noreferrer">Ouvrir Google Images ↗</a>
        <span>Ouvre l’image sur son site, copie-la, puis colle-la dans ta collection (Ctrl+V). Les résultats Google restent dans leur onglet.</span>
      </div>}
      {checked.includes('artstation')&&<details className="ref-discover-config">
        <summary>ArtStation · recherche via Brave (facultatif)</summary>
        <label>Clé Brave Images<input type="password" value={key} maxLength={256} autoComplete="off" placeholder="Non enregistrée" onChange={event=>setKey(event.target.value)}/></label>
        <p>Les aperçus ArtStation restent temporaires. Ouvre la page de l’artiste et ajoute à la main un lien ou une image que tu peux utiliser. Brave peut facturer les requêtes selon ton compte.</p>
        <a href="https://api-dashboard.search.brave.com/documentation/pricing" target="_blank" rel="noopener noreferrer">Voir les conditions et tarifs de Brave ↗</a>
      </details>}
    </form>
    {pending&&<p role="status">Recherche en cours…</p>}
    {error&&<p className="ref-error" role="alert">{error}</p>}
    {result&&<ul className="ref-discover-status">{providers.flatMap(p=>{
      const state=result.sources[p];if(!state)return [];
      return [<li key={p}>{names[p]} : {state==='ok'?result.results.filter(x=>x.provider===p).length+' résultat(s)':statusText[state]??'Indisponible'}</li>];
    })}</ul>}
    {hint&&<p role="status">{hint}</p>}
    {visible.length>0&&<>
      <div className="stage-actions ref-discover-save">
        {addable.length>0&&<>
          <button type="button" className="quiet ref-primary" disabled={busy||pending||!selection.length}
            onClick={()=>void onKeep(selection)}>Garder la sélection ({selection.length})</button>
          <button type="button" className="quiet" disabled={busy||pending||selection.length===addable.length}
            onClick={()=>setPicked(new Set(addable.map(ident)))}>Tout cocher</button>
          <button type="button" className="quiet" disabled={busy||pending||!selection.length}
            onClick={()=>setPicked(new Set())}>Tout décocher</button>
        </>}
        <span>{visible.length} résultat{visible.length>1?'s':''} affiché{visible.length>1?'s':''} (50 max). Les aperçus gardés nécessitent Internet.</span>
      </div>
      <ul className="ref-grid ref-discover-grid">{visible.map(item=><li className="ref-card" data-picked={picked.has(ident(item))||undefined} key={ident(item)}>
        <a className="ref-cover" href={item.page} target="_blank" rel="noopener noreferrer" aria-label={'Voir la source : '+item.title}><ReferencePreview src={item.preview} source={item.page} direct={item.provider==='artstation'} retry={retry}/></a>
        <div className="ref-card-text"><p className="ref-source-tag">{names[item.provider]}</p><h4>{item.title}</h4>
          <p>{[item.credit,item.license].filter(Boolean).join(' · ')}</p>
          <div className="stage-actions"><a className="quiet" href={item.page} target="_blank" rel="noopener noreferrer">Source ↗</a>
            {item.provider!=='artstation'&&<label className="ref-pick">
              <input type="checkbox" checked={picked.has(ident(item))} disabled={busy||pending} aria-label={'Garder '+item.title}
                onChange={event=>{const keep=event.target.checked;setPicked(old=>{const next=new Set(old);if(keep)next.add(ident(item));else next.delete(ident(item));return next;});}}/> Garder
            </label>}
          </div>
        </div>
      </li>)}</ul>
    </>}
    {result&&!visible.length&&!pending&&<p>Aucune nouvelle vignette pour ce sujet. Essaie des mots-clés plus courts ou en anglais, ou un titre de film pour FilmGrab.</p>}
    {checked.includes('artstation')&&!key.trim()&&<a href={manualArtStation} target="_blank" rel="noopener noreferrer">Chercher directement sur ArtStation ↗</a>}
  </section>;
}
