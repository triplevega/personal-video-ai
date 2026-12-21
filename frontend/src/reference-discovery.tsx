import {useEffect,useRef,useState} from 'react';
import {Icon} from './icons';
import {ReferencePreview} from './reference-preview';
import './reference-discovery.css';

export type Provider='commons'|'filmgrab'|'artstation';
export type Suggestion={provider:Provider;title:string;page:string;preview:string;credit:string;license:string;license_url:string};
type Cursor=Partial<Record<'commons'|'filmgrab',number>> & {commons_simple?:boolean};
type Result={results:Suggestion[];sources:Partial<Record<Provider,string>>;next?:Cursor;variants?:Partial<Record<Provider,string>>};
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
  const banks=providers.map(p=>ranked(all.filter(x=>x.provider===p&&!saved.has(x.page)&&!keep.has(ident(x))),query));
  const selected:Suggestion[]=[...pinned];
  function fill(groups:Suggestion[][]) {
    while(selected.length<maxVisible&&groups.some(x=>x.length)){
      for(const group of groups){
        if(selected.length===maxVisible)break;
        const item=group.shift();
        if(item&&!keep.has(ident(item))){selected.push(item);keep.add(ident(item));}
      }
    }
  }
  // Promote truly new cards above already seen ones, even if they come from a different source.
  fill(banks.map(bank=>bank.filter(x=>!excluded.has(ident(x)))));
  fill(banks.map(bank=>bank.filter(x=>excluded.has(ident(x)))));
  return selected;
}

function reshuffle(previous:Suggestion[],pinned:Suggestion[]) {
  const keys=new Set(pinned.map(ident));
  const other=previous.filter(x=>!keys.has(ident(x)));
  if(other.length<2)return null;
  const first=other[0];
  for(let i=other.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1));
    [other[i],other[j]]=[other[j],other[i]];
  }
  if(other[0]===first)other.push(other.shift()!);
  return [...pinned,...other];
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
  const commonsDirect='https://commons.wikimedia.org/wiki/Special:MediaSearch?'+new URLSearchParams({search:query.trim(),type:'image'});
  const manualArtStation='https://www.artstation.com/search?sort_by=relevance&query='+encodeURIComponent(query.trim());
  const [renewing,setRenewing]=useState(false);

  async function search() {
    if(active.current||busy||query.trim().length<2||!checked.length)return;
    const controller=new AbortController();
    active.current=controller;
    setError('');setHint('');setPending(true);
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
      if(!data.results.length&&visible.length){
        setHint('Aucune image reçue pour « '+q+' ». La sélection précédente reste affichée.');
        return;
      }
      setPicked(new Set());
      avoid.current=new Set(next.map(ident));
      setResult(data);setCurrent(next);setUsedQuery(q);
    } catch {
      if(active.current===controller)setError('Recherche indisponible. Vérifie la connexion et les réglages, puis relance.');
    } finally {clearTimeout(timer);if(active.current===controller){active.current=null;setPending(false);}}
  }

  async function renew() {
    if(!result||busy||active.current)return;
    const pinned=visible.filter(x=>picked.has(ident(x)));
    if(pinned.length>=maxVisible){
      setHint('Les 50 images sont cochées. Décoche une image pour libérer une place.');
      return;
    }
    const available=(pool:Suggestion[])=>pool.some(x=>!saved.has(x.page)&&!avoid.current.has(ident(x)));
    setError('');setHint('');
    let updated=result;
    let interrupted=false;
    const cursor=result.next??{};
    if(!available(result.results)&&(cursor.commons||cursor.filmgrab)&&result.results.length<350) {
      const controller=new AbortController();
      active.current=controller;setPending(true);setRenewing(true);
      const timer=setTimeout(()=>controller.abort(),16_000);
      try {
        const response=await fetch('/api/references/discover',{
          method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',
          body:JSON.stringify({query:usedQuery,cursor}), signal:controller.signal,
        });
        if(!response.ok)throw new Error();
        const data:Result=await response.json();
        if(active.current!==controller)return;
        const items=new Map(result.results.map(x=>[ident(x),x]));
        for(const candidate of data.results)if(!items.has(ident(candidate))&&items.size<350)items.set(ident(candidate),candidate);
        interrupted=Object.values(data.sources).some(s=>s==='unavailable'||s==='rate_limit');
        updated={results:[...items.values()],sources:{...result.sources,...data.sources},next:data.next,variants:{...result.variants,...data.variants}};
        for(const provider of providers)if(updated.results.some(x=>x.provider===provider))updated.sources[provider]='ok';
        setResult(updated);
      } catch {
        if(active.current!==controller)return;
        interrupted=true;
      } finally {
        clearTimeout(timer);
        if(active.current===controller){active.current=null;setPending(false);setRenewing(false);}
      }
    }
    if(available(updated.results)){
      const next=sample(updated.results,usedQuery,avoid.current,saved,pinned);
      next.forEach(x=>avoid.current.add(ident(x)));setCurrent(next);
      setHint('De nouvelles images sont affichées. Les images cochées restent sélectionnées.');
    } else {
      const shown=new Set(visible.map(ident));
      const canRecycle=updated.results.some(x=>!saved.has(x.page)&&!shown.has(ident(x)));
      if(canRecycle){
        setCurrent(sample(updated.results,usedQuery,shown,saved,pinned));
        setHint('Les images non gardées des sélections précédentes sont de nouveau disponibles.');
        return;
      }
      const next=reshuffle(visible,pinned);
      if(next)setCurrent(next);
      setHint(interrupted?'Une source n’a pas répondu. Tu peux réessayer sans perdre tes choix.':
        next?'Aucune nouvelle image disponible pour ce sujet. Les images non cochées ont été mélangées.':
        'Pas d’autre image à afficher. Essaie un sujet plus large ou vérifie les sources cochées.');
    }
  }

  return <section className="ref-discover" aria-label="Recherche d’inspiration">
    <div className="ref-discover-head"><div><p className="eyebrow">RECHERCHE EN LIGNE</p><h3>Trouver de l’inspiration</h3></div>
      <span>{usedQuery&&result?'Sujet recherché : '+usedQuery:'Seuls les mots-clés saisis sont envoyés.'}</span></div>
    <form onSubmit={event=>{event.preventDefault();void search();}}>
      <div className="ref-discover-search">
        <label>Sujet de recherche<input value={query} onChange={event=>setQuery(event.target.value)} maxLength={160} placeholder="Ex. brutalist corridor, ou le titre d’un film"/></label>
        <button className="quiet ref-primary" type="submit" disabled={pending||busy||query.trim().length<2||!checked.length}><Icon name="search" size={16}/> Chercher des images</button>
        <button className="quiet" type="button" disabled={pending||busy||!result} onClick={()=>void renew()}><Icon name="refresh" size={15}/> Renouveler la sélection</button>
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
    {pending&&<p role="status">{renewing?'Recherche d’autres images…':'Recherche en cours…'}</p>}
    {error&&<p className="ref-error" role="alert">{error}</p>}
    {result&&<ul className="ref-discover-status">{providers.flatMap(p=>{
      const state=result.sources[p];if(!state)return [];
      return [<li key={p}>{names[p]} : {state==='ok'?result.results.filter(x=>x.provider===p).length+' résultat(s)':statusText[state]??'Indisponible'}</li>];
    })}</ul>}
    {result?.variants?.commons&&<p>Recherche Wikimedia élargie à « {result.variants.commons} ».</p>}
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
    {result&&!visible.length&&!pending&&<div className="ref-empty-results">
      <p>{result.sources.commons==='unavailable'||result.sources.commons==='rate_limit'?'Wikimedia n’a pas répondu ou a atteint sa limite. Tu peux ouvrir la recherche sur le site.':'Pas de nouvelle image pour ce sujet. Essaie le nom du lieu ou de l’objet seul, ou un titre de film pour FilmGrab.'}</p>
      {query.trim()&&<a href={commonsDirect} target="_blank" rel="noopener noreferrer">Chercher directement sur Wikimedia Commons ↗</a>}
    </div>}
    {checked.includes('artstation')&&!key.trim()&&<a href={manualArtStation} target="_blank" rel="noopener noreferrer">Chercher directement sur ArtStation ↗</a>}
  </section>;
}
