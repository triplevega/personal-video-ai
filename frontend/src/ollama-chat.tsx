import {useEffect,useRef,useState} from 'react';
import {Icon} from './icons';
import {chatKey,historyWindow,MAX_CONVERSATIONS,MAX_MESSAGES,newChatState,newConversation,parseChatState} from './chat-model';
import type {ChatMessage,ChatState,ChatTransfer,Conversation} from './chat-model';
import './ollama-chat.css';

type Model={name:string;size:number};
function load(){try{const raw=localStorage.getItem(chatKey);return {state:raw?parseChatState(JSON.parse(raw)):newChatState(),locked:false};}catch{return {state:newChatState(),locked:true};}}
function exportConversation(c:Conversation){const text=['# '+c.title,'Contexte : '+c.context,...c.messages.map(m=>'## '+(m.role==='user'?'Moi':m.model||'Ollama')+(m.incomplete?' (interrompu)':'')+'\n\n'+m.content)].join('\n\n');const link=document.createElement('a');const u=URL.createObjectURL(new Blob([text],{type:'text/markdown;charset=utf-8'}));link.href=u;link.download=c.title.replace(/[^\p{L}\p{N}-]+/gu,'-')+'.md';link.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
export function OllamaChat({active,transfer,clearTransfer}:{active:boolean;transfer:ChatTransfer|null;clearTransfer:()=>void}){
 const [start]=useState(load);
 const [state,setState]=useState<ChatState>(start.state);
 const [models,setModels]=useState<Model[]>([]);
 const [connection,setConnection]=useState('Ollama non vérifié');
 const [loading,setLoading]=useState(false);
 const [confirmed,setConfirmed]=useState(false);
 const [keepLoaded,setKeepLoaded]=useState(false);
 const [input,setInput]=useState('');
 const [partial,setPartial]=useState('');
 const [busy,setBusy]=useState(false);
 const [notice,setNotice]=useState('');
 const [error,setError]=useState('');
 const [saveError,setSaveError]=useState(start.locked);
 const controller=useRef<AbortController|null>(null);
 const transcript=useRef<HTMLDivElement>(null);
 const follow=useRef(true);
 const current=state.conversations.find(c=>c.id===state.selected)??state.conversations[0];
 const model=models.some(m=>m.name===current.model)?current.model:(models.find(m=>m.name.toLowerCase().includes('heretic'))??models[0])?.name??'';
 const pending=current.messages.at(-1)?.role==='user';
 const canSend=Boolean(model&&confirmed&&!loading&&!busy&&input.trim()&&!pending&&current.messages.length<MAX_MESSAGES-1);
 useEffect(()=>{if(start.locked)return;try{localStorage.setItem(chatKey,JSON.stringify(state));setSaveError(false);}catch{setSaveError(true);}},[state,start.locked]);
 useEffect(()=>{if(active&&connection==='Ollama non vérifié')void check();},[active]);
 useEffect(()=>{if(active&&transfer&&!busy&&!controller.current){
  if(state.conversations.length>=MAX_CONVERSATIONS){setError('30 conversations maximum. Exporte puis supprime une ancienne conversation.');clearTransfer();return;}
  if(start.locked){setError('Historique local illisible. Le contexte de Série n’a pas été modifié.');clearTransfer();return;}
  const c=newConversation(transfer.title,transfer.context);
  setState(s=>({...s,conversations:[c,...s.conversations],selected:c.id}));setInput('');setError('');setNotice('Contexte de l’épisode prêt. Aucune question n’a été envoyée.');clearTransfer();
 }},[active,transfer,busy]);
 useEffect(()=>{const el=transcript.current;if(active&&el&&follow.current)el.scrollTop=el.scrollHeight;},[partial,current.messages.length,active]);
 function patch(id:string,changes:Partial<Conversation>){setState(s=>({...s,conversations:s.conversations.map(c=>c.id===id?{...c,...changes,updated:new Date().toISOString()}:c)}));}
 async function check(){setLoading(true);setError('');try{
  const r=await fetch('/api/scenario/models');const data=await r.json();if(!r.ok||!Array.isArray(data.models))throw Error(typeof data.detail==='string'?data.detail:'Modèles indisponibles.');
  setModels(data.models);setConnection(data.models.length?'Modèles locaux détectés':'Aucun modèle local installé');
 }catch(e){setModels([]);setConnection('Ollama indisponible');setError(e instanceof Error?e.message:'Connexion impossible.');}finally{setLoading(false);}}
 function select(id:string){if(busy)return;follow.current=true;setState(s=>({...s,selected:id}));setInput('');setPartial('');setError('');setNotice('');}
 function add(){if(busy||state.conversations.length>=MAX_CONVERSATIONS)return;const c=newConversation();setState(s=>({...s,conversations:[c,...s.conversations],selected:c.id}));setInput('');setError('');setNotice('');}
 function remove(){if(busy||!window.confirm('Supprimer uniquement cette discussion locale ? Exporte-la d’abord si tu veux la garder.'))return;setState(s=>{const others=s.conversations.filter(c=>c.id!==current.id);if(!others.length)return newChatState();return {...s,conversations:others,selected:others[0].id};});setInput('');setError('');setNotice('Discussion supprimée.');}
 async function ask(retry=false){
  if(controller.current||!model||!confirmed||loading||(!retry&&!canSend)||(retry&&!pending))return;
  const id=current.id,selectedModel=model,ac=new AbortController();controller.current=ac;
  const messages:ChatMessage[]=retry?current.messages:[...current.messages,{role:'user',content:input.trim()}];
  if(!retry){patch(id,{messages,model:selectedModel,title:current.messages.length===0&&current.title==='Nouvelle discussion'?input.trim().replace(/\s+/g,' ').slice(0,72):current.title});setInput('');}
  else patch(id,{model:selectedModel});
  follow.current=true;setBusy(true);setPartial('');setError('');setNotice('');
  let received='',finished=false,limited=false,failed='';
  try{
   const response=await fetch('/api/scenario/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model:selectedModel,messages:historyWindow(messages),context:current.context,local_confirmed:confirmed,keep_loaded:keepLoaded}),signal:ac.signal});
   if(!response.ok){const e=await response.json().catch(()=>({}));throw Error(typeof e.detail==='string'?e.detail:'Ollama est indisponible.');}
   if(!response.body)throw Error('Flux de réponse indisponible.');
   const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='';
   const line=(raw:string)=>{if(!raw.trim())return;const event=JSON.parse(raw);
    if(event.type==='delta'&&typeof event.text==='string'){received=(received+event.text).slice(0,18000);setPartial(received);}
    else if(event.type==='done'){finished=true;limited=Boolean(event.limited);}
    else if(event.type==='error'){failed=typeof event.message==='string'?event.message:'Réponse interrompue.';}
   };
   try{while(true){const {done,value}=await reader.read();if(done)break;buffer+=decoder.decode(value,{stream:true});const lines=buffer.split('\n');buffer=lines.pop()??'';for(const raw of lines)line(raw);if(buffer.length>200000)throw Error('Flux incorrect.');}buffer+=decoder.decode();if(buffer.trim())line(buffer);}
   finally{reader.releaseLock();}
   if(failed)throw Error(failed);
   if(!finished)throw Error('La réponse s’est interrompue.');
   if(!received.trim())throw Error('Aucun texte reçu.');
  }catch(e){if(ac.signal.aborted){failed='Réponse interrompue par toi.';}else{failed=e instanceof Error?e.message:'La réponse a échoué.';}}
  finally{
   if(received.trim())setState(s=>({...s,conversations:s.conversations.map(c=>c.id===id?{...c,messages:[...messages,{role:'assistant',content:received,model:selectedModel,incomplete:!finished||limited||Boolean(failed)}],updated:new Date().toISOString()}:c)}));
   setPartial('');controller.current=null;setBusy(false);
   if(failed)setError(failed+(received.trim()?' Le texte partiel a été conservé.':' Tu peux réessayer la dernière question.'));
   else if(limited)setNotice('Réponse limitée en longueur. Demande à Ollama de continuer si besoin.');
  }
 }
 const reason=busy?'Ollama répond…':!model?'Sélectionne un modèle local.':!confirmed?'Confirme le mode local ci-dessous.':pending?'Réessaie la dernière question ou modifie-la.':current.messages.length>=MAX_MESSAGES-1?'Discussion pleine. Exporte-la et ouvre-en une nouvelle.':'';
 function editPending(){const last=current.messages.at(-1);if(last?.role!=='user'||busy)return;setInput(last.content);patch(current.id,{messages:current.messages.slice(0,-1)});setError('');}
 async function copy(value:string){try{await navigator.clipboard.writeText(value);setNotice('Texte copié.');}catch{setError('Copie indisponible. Sélectionne le texte pour le copier manuellement.');}}
 return <main className="studio ollama-chat" id="chat-studio" hidden={!active} tabIndex={-1}>
  <div className="workspace-title"><div><p className="eyebrow"><span/> ÉCHANGE · HORS LIGNE</p><h1>Discussion · Ollama</h1><p className="subtitle">Ton interlocuteur local pour écrire, réfléchir et discuter librement. Aucun outil ni rendu n’est exécuté.</p></div><span className="chat-local"><Icon name="drive" size={16}/> {connection}</span></div>
  {saveError&&<p className="chat-error" role="alert">L’historique local n’est pas enregistrable. Exporte tes discussions avant de quitter ; l’ancien stockage n’a pas été écrasé.</p>}
  {error&&<p className="chat-error" role="alert">{error}</p>}{notice&&<p className="chat-notice" role="status">{notice}</p>}
  <div className="chat-layout">
    <aside className="panel chat-side"><p className="eyebrow">01 / CONVERSATIONS</p><h2>Historique</h2><button className="primary" disabled={busy||state.conversations.length>=MAX_CONVERSATIONS} onClick={add}>+ Nouvelle discussion</button><div className="chat-list">{state.conversations.map(c=><button type="button" className="quiet" key={c.id} aria-pressed={c.id===current.id} disabled={busy} onClick={()=>select(c.id)}>{c.title||'Discussion'}<small>{c.messages.length} messages</small></button>)}</div><small>Les conversations restent dans ce navigateur.</small></aside>
    <section className="panel chat-work">
     <header className="chat-head"><label>Titre<input value={current.title} maxLength={120} disabled={busy} onChange={e=>patch(current.id,{title:e.target.value})}/></label><div className="chat-actions"><button className="quiet" disabled={busy} onClick={()=>exportConversation(current)}><Icon name="download" size={15}/> Exporter</button><button className="quiet" disabled={busy} onClick={remove}>Supprimer</button></div></header>
     <div className="chat-engine"><div className="chat-head"><strong>Ollama · modèle installé</strong><button className="quiet" disabled={busy||loading} onClick={()=>void check()}>Actualiser les modèles</button></div>
      <label>Modèle<select aria-label="Modèle Ollama" value={model} disabled={busy||loading} onChange={e=>patch(current.id,{model:e.target.value})}><option value="">Choisir un modèle local</option>{models.map(m=><option key={m.name} value={m.name}>{m.name} · {(m.size/1e9).toFixed(1)} Go</option>)}</select></label>
      <label className="chat-check"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/> J’ai activé le mode local sans cloud dans Ollama.</label>
      <label className="chat-check"><input type="checkbox" checked={keepLoaded} disabled={busy} onChange={e=>setKeepLoaded(e.target.checked)}/> Garder le modèle chargé deux minutes entre réponses (plus rapide, mémoire occupée).</label>
      <details><summary>Mode hors connexion et mémoire</summary><p>Dans PowerShell : <code style={{whiteSpace:'nowrap'}}>setx OLLAMA_NO_CLOUD 1</code>. Quitte complètement Ollama près de l’horloge et relance-le. Ferme ComfyUI pendant la discussion. Par défaut, v studio demande de décharger le modèle à la fin de chaque réponse.</p></details>
      <details open={current.context?true:undefined}><summary>Contexte de travail facultatif</summary><label>Notes de série, scène ou sujet (envoyées au modèle local avec la question)<textarea value={current.context} maxLength={6000} rows={4} disabled={busy} onChange={e=>patch(current.id,{context:e.target.value})}/></label></details>
     </div>
     <div ref={transcript} className="chat-transcript" aria-label="Conversation" aria-live="polite" onScroll={e=>{const el=e.currentTarget;follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<80;}}>
      {!current.messages.length&&!busy&&<div className="chat-empty"><Icon name="notebook" size={28}/><h2>De quoi veux-tu discuter ?</h2><p>Question, idée de scène, débat, dialogue, ou simple conversation. Choisis un modèle installé puis envoie ton message.</p><div className="chat-actions"><button className="quiet" onClick={()=>setInput('Propose-moi trois façons de développer une scène de science-fiction sans exposer toute l’intrigue.')}>Développer une scène</button><button className="quiet" onClick={()=>setInput('Aide-moi à confronter deux hypothèses scientifiques en distinguant les faits des pistes spéculatives.')}>Débattre d’une idée</button></div></div>}
      {current.messages.map((m,i)=><article key={i} className={'chat-message '+(m.role==='user'?'chat-user':'chat-assistant')}><div><strong>{m.role==='user'?'Moi':'Ollama'}</strong>{m.model&&<small>{m.model}</small>}{m.incomplete&&<small>Texte partiel</small>}<button className="quiet" disabled={busy} onClick={()=>void copy(m.content)}>Copier</button></div><p>{m.content}</p></article>)}
      {busy&&<article className="chat-message chat-assistant"><div><strong>Ollama</strong><small>{model}</small></div><p>{partial||'Préparation de la réponse…'}</p></article>}

     </div>
     <div className="chat-compose"><label>Ton message<textarea rows={3} value={input} disabled={busy||Boolean(pending)} maxLength={6000} placeholder="Écris ici… (Entrée pour envoyer, Maj+Entrée pour un saut de ligne)" onChange={e=>setInput(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void ask();}}}/></label><div className="chat-head"><small>{reason||'Les échanges récents servent de contexte ; tout l’historique reste consultable.'}</small><div className="chat-actions">{busy?<button className="quiet" onClick={()=>controller.current?.abort()}>Interrompre la réponse</button>:pending?<><button className="quiet" onClick={editPending}>Modifier la dernière question</button><button className="primary" disabled={!confirmed||!model||loading} onClick={()=>void ask(true)}>Réessayer</button></>:<button className="primary" disabled={!canSend} onClick={()=>void ask()}>Envoyer <Icon name="play" size={15}/></button>}</div></div></div>
    </section>
  </div>
 </main>;
}
