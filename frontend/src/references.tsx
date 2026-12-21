import {useEffect,useRef,useState} from 'react';
import {Icon} from './icons';
import {ReferenceDiscovery} from './reference-discovery';
import type {Suggestion} from './reference-discovery';
import {exportReferenceBoard,loadReferenceBoards,makeReference,referenceLimit,referenceTypes,removeReferenceBoard,safeSource,saveReferenceBoard} from './reference-library';
import type {ReferenceBoard,ReferenceCard} from './reference-library';
import './references.css';

const emptyCard=():ReferenceCard=>({id:crypto.randomUUID(),title:'',image:null,source:'',credit:'',note:''});
const maxBoardBytes=120*1024*1024;
const imageBytes=(board:ReferenceBoard)=>board.entries.reduce((total,x)=>total+(x.image?.size??0),0);
const selectedKey='v-studio.references.selected';
const lastSelected=()=>{try{return sessionStorage.getItem(selectedKey);}catch{return null;}};
const suggestions=['Décors et matières','Lumière et cadrage','Costumes et silhouettes'];

function Picture({image,alt,large=false}:{image:Blob;alt:string;large?:boolean}) {
  const [url,setUrl]=useState('');
  useEffect(()=>{
    const next=URL.createObjectURL(image);
    setUrl(next);
    return ()=>URL.revokeObjectURL(next);
  },[image]);
  return url?<img className={large?'ref-large-image':undefined} src={url} alt={alt} loading={large?'eager':'lazy'}/>:null;
}

function OnlinePreview({src,large=false}:{src:string;large?:boolean}) {
  const [failed,setFailed]=useState(false);
  const address=safeSource(src);
  return failed||!address?<span className="ref-discover-unavailable"><Icon name="image" size={22}/> Aperçu en ligne indisponible</span>:
    <img className={large?'ref-large-image':'ref-web-image'} src={address} alt="" loading={large?'eager':'lazy'} referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>;
}

export function References({onUseImage}:{onUseImage:(file:File)=>void}) {
  const [boards,setBoards]=useState<ReferenceBoard[]>([]);
  const [selected,setSelected]=useState('');
  const [ready,setReady]=useState(false);
  const [newTitle,setNewTitle]=useState('');
  const [query,setQuery]=useState('');
  const [notice,setNotice]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  const [drag,setDrag]=useState(false);
  const [settings,setSettings]=useState<{title:string;brief:string}|null>(null);
  const [card,setCard]=useState<ReferenceCard|null>(null);
  const [cardMode,setCardMode]=useState<'new'|'edit'|'view'>('view');
  const dialog=useRef<HTMLDialogElement>(null);
  const input=useRef<HTMLInputElement>(null);
  const board=boards.find(x=>x.id===selected);
  const normalize=(text:string)=>text.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();
  const shown=board?.entries.filter(x=>normalize([x.title,x.note,x.credit,x.source].join(' ')).includes(normalize(query.trim())))??[];

  useEffect(()=>{
    let live=true;
    loadReferenceBoards().then(items=>{
      if(!live)return;
      items.sort((a,b)=>a.title.localeCompare(b.title,'fr'));
      setBoards(items);
      const preferred=location.hash.split('?')[1] ? new URLSearchParams(location.hash.split('?')[1]).get('collection'):null;
      setSelected(items.find(x=>x.id===(preferred??lastSelected()))?.id??items[0]?.id??'');
      setReady(true);
    }).catch(()=>{if(live)setError('Le navigateur ne permet pas de lire les collections locales. Réessaie dans le profil habituel de v studio.');});
    return ()=>{live=false;};
  },[]);

  useEffect(()=>{
    const el=dialog.current;
    if(!el)return;
    if(card&&!el.open)el.showModal();
    if(!card&&el.open)el.close();
  },[card]);

  function select(id:string) {
    setSelected(id);setQuery('');setSettings(null);setCard(null);
    const hash=id?'#references?collection='+encodeURIComponent(id):'#references';
    try{sessionStorage.setItem(selectedKey,id);}catch{/* Navigation still works without session storage. */}
    if(location.hash.split('?')[0]==='#references')history.replaceState(history.state,'',hash);
  }

  async function action(run:()=>Promise<void>) {
    if(lock.current)return;
    lock.current=true;setBusy(true);setError('');setNotice('');
    try {await run();}
    catch(e){setError(e instanceof DOMException && e.name==='QuotaExceededError'?'Le stockage du navigateur est plein. Aucun changement n’a été enregistré.':'Impossible de terminer cette action. Les modifications non enregistrées restent à valider.');}
    finally {lock.current=false;setBusy(false);}
  }
  async function save(next:ReferenceBoard) {
    await saveReferenceBoard(next);
    setBoards(current=>[...current.filter(x=>x.id!==next.id),next].sort((a,b)=>a.title.localeCompare(b.title,'fr')));
  }
  async function create(title:string) {
    title=title.trim();
    if(!title)return;
    await action(async()=>{
      const next={id:crypto.randomUUID(),title,brief:'',entries:[]};
      await save(next);select(next.id);setNewTitle('');
      setNotice('Collection créée.');
    });
  }
  async function addFiles(files:File[]) {
    if(!board||!files.length)return;
    await action(async()=>{
      const added:ReferenceCard[]=[];
      let bytes=imageBytes(board);
      for(const file of files.slice(0,referenceLimit-board.entries.length)){
        const item=await makeReference(file);
        if(item&&bytes+file.size<=maxBoardBytes){added.push(item);bytes+=file.size;}
      }
      if(added.length){await save({...board,entries:[...board.entries,...added]});setQuery('');}
      if(added.length<files.length)setError('Des fichiers n’ont pas été ajoutés : 12 Mo par image, 100 références ou 120 Mo par collection.');
      if(added.length)setNotice(added.length===1?'1 image ajoutée.':added.length+' images ajoutées.');
    });
  }
  function show(entry:ReferenceCard,mode:typeof cardMode) {
    if(busy)return;
    setError('');setNotice('');setCard(entry);setCardMode(mode);
  }
  async function saveCard() {
    if(!board||!card)return;
    await action(async()=>{
      const source=safeSource(card.source);
      if(card.source.trim()&&!source){setError('Indique une adresse complète qui commence par https:// ou http://.');return;}
      if(!card.image&&!source){setError('Ajoute une image ou un lien source.');return;}
      if(cardMode==='new'&&board.entries.length>=referenceLimit){setError('Cette collection contient déjà 100 références.');return;}
      if(imageBytes(board)-(board.entries.find(x=>x.id===card.id)?.image?.size??0)+(card.image?.size??0)>maxBoardBytes){setError('Cette collection dépasserait 120 Mo. Ajoute l’image à une autre collection.');return;}
      const next={...card,title:card.title.trim()||(source?new URL(source).hostname:'Référence sans titre'),source,credit:card.credit.trim(),note:card.note.trim()};
      await save({...board,entries:cardMode==='new'?[...board.entries,next]:board.entries.map(x=>x.id===next.id?next:x)});
      setCard(null);setNotice('Référence enregistrée.');
    });
  }

  async function keepSuggestions(items:Suggestion[]) {
    if(!board)return;
    await action(async()=>{
      const seen=new Set(board.entries.map(x=>x.source).filter(Boolean));
      const added:ReferenceCard[]=[];
      for(const item of items) {
        const source=safeSource(item.page), webPreview=safeSource(item.preview);
        if(item.provider==='artstation'||!source||!webPreview||seen.has(source)||board.entries.length+added.length>=referenceLimit)continue;
        seen.add(source);
        added.push({...emptyCard(),title:item.title.slice(0,120),source,webPreview,
          credit:[item.credit,item.license,item.license_url].filter(Boolean).join(' · ').slice(0,240)});
      }
      if(!added.length){setError('Aucune référence ajoutée : elles sont déjà présentes ou la collection est pleine.');return;}
      await save({...board,entries:[...board.entries,...added]});
      setNotice(added.length===1?'1 référence gardée.':added.length+' références gardées.');
    });
  }

  async function exportBoard() {
    if(!board)return;
    await action(async()=>{
      const html=await exportReferenceBoard(board);
      const url=URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'}));
      const link=document.createElement('a');
      link.href=url;link.download=('v studio - '+board.title).replace(/[<>:"/\\|?*\x00-\x1f]/g,'-')+'.html';
      document.body.append(link);link.click();link.remove();
      window.setTimeout(()=>URL.revokeObjectURL(url),30_000);
      setNotice('Planche exportée. Ouvre le fichier HTML pour la consulter ou l’imprimer en PDF.');
    });
  }

  return <main className="studio references" id="references-studio" tabIndex={-1}
    onPaste={event=>{
      if(!board||card||event.target instanceof HTMLInputElement||event.target instanceof HTMLTextAreaElement)return;
      const files=Array.from(event.clipboardData.files);
      if(files.length){event.preventDefault();void addFiles(files);}
    }}>
    <div className="workspace-title">
      <div><p className="eyebrow"><span/> DIRECTION ARTISTIQUE</p><h1>Références</h1>
        <p className="subtitle">Rassemble tes images par sujet et note ce que tu veux en reprendre.</p></div>
      <span className="ref-local"><Icon name="drive" size={16}/> Brouillons locaux · aucun moteur requis</span>
    </div>
    {!card&&error&&<p className="ref-error" role="alert">{error}</p>}
    {notice&&<p className="ref-notice" role="status">{notice}</p>}
    <div className="ref-layout">
      <aside className="panel ref-sidebar" aria-label="Collections">
        <p className="eyebrow">01 / COLLECTIONS</p>
        <h2>Par sujet</h2>
        <form className="ref-create" onSubmit={event=>{event.preventDefault();void create(newTitle);}}>
          <label htmlFor="ref-collection-title">Nouvelle collection</label>
          <div><input id="ref-collection-title" value={newTitle} onChange={event=>setNewTitle(event.target.value)} maxLength={100} placeholder="Ex. Couloirs de nuit" disabled={!ready||busy}/><button type="submit" className="quiet" disabled={!ready||busy||!newTitle.trim()}>Créer</button></div>
        </form>
        <ul className="ref-collections">{boards.map(item=><li key={item.id}><button type="button" className="quiet" aria-pressed={selected===item.id} disabled={busy} onClick={()=>select(item.id)}>{item.title}<span>{item.entries.length}</span></button></li>)}</ul>
      </aside>

      {board?<section className="panel ref-board" aria-label="Planche active">
        <div className="ref-board-head">
          <div><p className="eyebrow">02 / PLANCHE D’INSPIRATION</p><h2>{board.title}</h2><p>{board.brief||'Ajoute une intention pour donner un fil conducteur à cette planche.'}</p></div>
          <div className="stage-actions">
            <button type="button" className="quiet" disabled={busy} onClick={()=>setSettings(settings?null:{title:board.title,brief:board.brief})}>Modifier la collection</button>
            <button type="button" className="quiet" disabled={busy||!board.entries.length} onClick={()=>void exportBoard()}><Icon name="download" size={15}/> Exporter la planche</button>
          </div>
        </div>
        {settings&&<form className="ref-fields" onSubmit={event=>{
          event.preventDefault();if(!settings.title.trim())return;
          void action(async()=>{await save({...board,title:settings.title.trim(),brief:settings.brief.trim()});setSettings(null);setNotice('Collection mise à jour.');});
        }}>
          <label>Titre<input required maxLength={100} value={settings.title} onChange={event=>setSettings({...settings,title:event.target.value})}/></label>
          <label>Intention de la planche<textarea rows={2} maxLength={800} value={settings.brief} onChange={event=>setSettings({...settings,brief:event.target.value})}/></label>
          <div className="stage-actions"><button type="submit" className="quiet" disabled={busy}>Enregistrer la collection</button>
            <button type="button" className="quiet" disabled={busy} onClick={()=>setSettings(null)}>Annuler</button>
            <button type="button" className="quiet ref-danger" disabled={busy} onClick={()=>{
              if(!window.confirm('Supprimer la collection « '+board.title+' » et ses références enregistrées dans v studio ? Les fichiers originaux ne seront pas supprimés.'))return;
              void action(async()=>{await removeReferenceBoard(board.id);setBoards(current=>current.filter(x=>x.id!==board.id));select(boards.find(x=>x.id!==board.id)?.id??'');setNotice('Collection supprimée.');});
            }}>Supprimer la collection</button>
          </div>
        </form>}
        <div className={'ref-drop'+(drag?' ref-drag':'')}
          onDragOver={event=>{if(event.dataTransfer.types.includes('Files')){event.preventDefault();setDrag(!busy);}}}
          onDragLeave={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null))setDrag(false);}}
          onDrop={event=>{event.preventDefault();setDrag(false);void addFiles(Array.from(event.dataTransfer.files));}}>
          <div><strong>Dépose tes images ici</strong><small>Ou colle une image copiée dans le presse-papiers (Ctrl+V).</small></div>
          <div className="stage-actions"><input ref={input} type="file" accept={referenceTypes.join(',')} multiple hidden
            onChange={event=>{const files=Array.from(event.currentTarget.files??[]);event.currentTarget.value='';void addFiles(files);}}/>
            <button type="button" className="quiet ref-primary" disabled={busy} onClick={()=>input.current?.click()}><Icon name="image" size={16}/> Ajouter des images</button>
            <button type="button" className="quiet" disabled={busy} onClick={()=>show(emptyCard(),'new')}>Ajouter un lien</button>
          </div>
        </div>
        <ReferenceDiscovery key={board.id} title={board.title} busy={busy} saved={new Set(board.entries.map(x=>x.source).filter(Boolean))} onKeep={keepSuggestions}/>
        <div className="ref-toolbar"><span>{shown.length} / {board.entries.length} référence{board.entries.length!==1?'s':''}</span>
          <label className="search"><Icon name="search" size={16}/><span className="visually-hidden">Filtrer les références</span><input type="search" placeholder="Filtrer par titre, note ou source" value={query} onChange={event=>setQuery(event.target.value)}/></label>
        </div>
        {shown.length?<ul className="ref-grid">{shown.map(entry=><li key={entry.id} className="ref-card">
          <button type="button" className="ref-cover" aria-label={'Voir '+entry.title} disabled={busy} onClick={()=>show(entry,'view')}>
            {entry.image?<Picture image={entry.image} alt=""/>:entry.webPreview?<OnlinePreview src={entry.webPreview}/>:<span><Icon name="notebook" size={26}/> Lien de référence</span>}
          </button>
          <div className="ref-card-text"><h3>{entry.title}</h3>{entry.note&&<p>{entry.note}</p>}
            <div className="stage-actions"><button type="button" className="quiet" disabled={busy} onClick={()=>show(entry,'edit')}>Annoter</button>
            {safeSource(entry.source)&&<a className="quiet" href={safeSource(entry.source)} target="_blank" rel="noopener noreferrer">Source ↗</a>}</div>
          </div>
        </li>)}</ul>:<div className="ref-empty"><Icon name="image" size={26}/><strong>{query?'Aucune référence ne correspond.':'Ta planche est vide.'}</strong><p>{query?'Essaie un autre mot.':'Dépose quelques images ou ajoute un lien vers un film, un artiste ou un lieu.'}</p></div>}
      </section>:<section className="panel ref-empty ref-welcome">
        <Icon name="image" size={36}/><h2>{ready?'Une planche pour chaque sujet':'Ouverture des références…'}</h2>
        <p>Un décor, un costume ou une scène : choisis un sujet et commence avec quelques images.</p>
        {ready&&<div className="stage-actions">{suggestions.map(value=><button type="button" className="quiet" disabled={busy} key={value} onClick={()=>void create(value)}>{value}</button>)}</div>}
      </section>}
    </div>
    <footer className="studio-footer">Les images ajoutées restent dans ce navigateur. Un lien seul ne copie pas l’image de la page. Pour garder une copie consultable à part, exporte la planche.</footer>
    <dialog ref={dialog} className="ref-dialog" aria-label="Fiche de référence"
      onCancel={event=>{event.preventDefault();if(!busy)setCard(null);}}>
      {card&&<>
        <div className="ref-dialog-head"><h2>{cardMode==='new'?'Ajouter une référence':cardMode==='edit'?'Annoter la référence':card.title}</h2><button type="button" className="quiet" disabled={busy} onClick={()=>setCard(null)}>Fermer</button></div>
        {card.image?<Picture image={card.image} alt={card.title} large/>:card.webPreview?<OnlinePreview key={card.webPreview} src={card.webPreview} large/>:null}
        {error&&<p className="ref-error" role="alert">{error}</p>}
        {cardMode==='view'?<>
          {card.note&&<p className="ref-note">{card.note}</p>}
          {card.credit&&<p>{card.credit}</p>}
          <div className="stage-actions">
            <button type="button" className="quiet" onClick={()=>setCardMode('edit')}>Annoter</button>
            {safeSource(card.source)&&<a className="quiet" href={safeSource(card.source)} target="_blank" rel="noopener noreferrer">Ouvrir la source ↗</a>}
            {card.image&&<button type="button" className="quiet ref-primary" onClick={()=>{
              const ext=card.image!.type.split('/')[1]||'png';
              onUseImage(new File([card.image!],card.title+'.'+ext,{type:card.image!.type}));
            }}>Utiliser dans Atelier images</button>}
          </div>
        </>:<form className="ref-fields" onSubmit={event=>{event.preventDefault();void saveCard();}}>
          <label>Titre<input value={card.title} maxLength={120} onChange={event=>setCard({...card,title:event.target.value})}/></label>
          <label>Lien source<input value={card.source} maxLength={2048} type="url" placeholder="https://…" onChange={event=>setCard({...card,source:event.target.value})}/></label>
          <label>Auteur / licence<input value={card.credit} maxLength={240} placeholder="Ex. Nom du photographe · CC BY 4.0" onChange={event=>setCard({...card,credit:event.target.value})}/></label>
          <label>Ce que je veux en reprendre<textarea value={card.note} maxLength={1500} rows={3} placeholder="Ex. Lumière froide en avant-plan, fond illisible." onChange={event=>setCard({...card,note:event.target.value})}/></label>
          {!card.image&&<label>Joindre une image (facultatif)<input type="file" disabled={busy} accept={referenceTypes.join(',')} onChange={event=>{
            const file=event.target.files?.[0];if(!file)return;
            void action(async()=>{const image=await makeReference(file);if(image)setCard({...card,image:image.image,title:card.title||image.title});else setError('Choisis une image valide de 12 Mo maximum.');});
          }}/></label>}
          <div className="stage-actions"><button type="submit" className="quiet ref-primary" disabled={busy}>Enregistrer la référence</button>
          {cardMode==='edit'&&board&&<button type="button" className="quiet ref-danger" disabled={busy} onClick={()=>{
            if(!window.confirm('Retirer cette référence de la collection ?'))return;
            void action(async()=>{await save({...board,entries:board.entries.filter(x=>x.id!==card.id)});setCard(null);setNotice('Référence retirée.');});
          }}>Retirer la référence</button>}</div>
        </form>}
      </>}
    </dialog>
  </main>;
}
