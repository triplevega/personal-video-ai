import {useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {archiveOf,parseArchive,snapshot,restore,stats,countConflicts} from './desktop-backup';
import './desktop-transfer.css';
const welcomeKey='v-studio:desktop-welcome:1';
const first=new URLSearchParams(location.search).has('welcome');
const go=()=>{try{localStorage.setItem(welcomeKey,'1');}catch{}location.replace('/');};
function App(){
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const [source,setSource]=useState<Awaited<ReturnType<typeof parseArchive>>|null>(null);
 const [name,setName]=useState(''),[conflicts,setConflicts]=useState(0),[overwrite,setOverwrite]=useState(false);
 useEffect(()=>{
  if(!busy)return;
  const prevent=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};
  window.addEventListener('beforeunload',prevent);return()=>window.removeEventListener('beforeunload',prevent);
 },[busy]);
 async function save(){
  setBusy(true);setError('');setNotice('');
  try{
   const data=await snapshot(),file=archiveOf(data),url=URL.createObjectURL(file);
   const a=document.createElement('a');a.href=url;a.download='v-studio-dossier-'+new Date().toISOString().slice(0,10)+'.vstudio';document.body.appendChild(a);a.click();a.remove();
   window.setTimeout(()=>URL.revokeObjectURL(url),120000);
   setNotice('Sauvegarde préparée : '+stats(data).settings+' éléments de texte/réglages, '+stats(data).records+' documents et références. Vérifie le fichier téléchargé.');
  }catch(e){setError(e instanceof Error?e.message:'Sauvegarde impossible.');}
  finally{setBusy(false);}
 }
 async function pick(file?:File){
  if(!file)return;
  setBusy(true);setError('');setNotice('');setSource(null);setOverwrite(false);
  try{const parsed=await parseArchive(file);setSource(parsed);setName(file.name);setConflicts(countConflicts(parsed,await snapshot()));}
  catch(e){setError(e instanceof Error?e.message:'Fichier illisible.');}
  finally{setBusy(false);}
 }
 async function apply(){
  if(!source)return;
  if(overwrite&&!window.confirm('Remplacer uniquement les éléments correspondants dans ce profil ? Le navigateur source reste intact.'))return;
  setBusy(true);setNotice('');setError('');
  try{const result=await restore(source,overwrite);setSource(null);setNotice(result.imported+' éléments récupérés, '+result.skipped+' éléments existants conservés. Tu peux ouvrir v studio.');}
  catch(e){setError(e instanceof Error?e.message:'Import interrompu.');}
  finally{setBusy(false);}
 }
 const summary=source?stats(source):null;
 return <main className="transfer">
  <header><img src="/studio.svg" width="56" height="56" alt=""/><div><span>V STUDIO · ESPACE LOCAL</span><h1>{first?'Bienvenue dans v studio':'Transfert du dossier de travail'}</h1></div></header>
  <p>Les projets du navigateur et ceux de la fenêtre Windows sont stockés séparément. Récupère tes textes, films, collections, images importées, montages et brouillons LoRA depuis ton ancien navigateur.</p>
  <section><h2>1 · Sauvegarder depuis l’ancien navigateur</h2><p>Dans ton navigateur habituel, ouvre <code>http://127.0.0.1:5173/transfert.html</code> (ou l’adresse que tu utilisais auparavant, suivie de /transfert.html). Ferme les autres onglets v studio avant de sauvegarder. Garde le fichier téléchargé sur ton disque.</p>
   <button disabled={busy} onClick={()=>void save()}>Sauvegarder ce dossier (.vstudio)</button>
  </section>
  <section><h2>2 · Importer dans la fenêtre Windows</h2><p>Ouvre ici la sauvegarde .vstudio. L’import ne touche pas à tes modèles ni aux archives MP4/PNG du dossier <code>data</code>. Elles sont déjà partagées si tu utilises le même dossier d’installation.</p>
   <label className="file">Choisir le fichier de transfert<input type="file" accept=".vstudio" disabled={busy} onChange={event=>{const f=event.target.files?.[0];event.target.value='';void pick(f);}}/></label>
   {source&&summary&&<div className="check"><strong>{name}</strong><p>{summary.settings} éléments de texte/réglages · {summary.records} documents et références · {conflicts} éléments déjà présents.</p>
    {conflicts>0&&<><p>Par défaut les éléments existants ne sont pas remplacés. Sauvegarde d’abord ce profil si tu souhaites les remplacer.</p><label><input type="checkbox" checked={overwrite} onChange={e=>setOverwrite(e.target.checked)} disabled={busy}/> Remplacer les éléments correspondants (facultatif)</label></>}
    <button disabled={busy} onClick={()=>void apply()}>{overwrite?'Importer et remplacer':'Importer sans écraser'}</button>
   </div>}
  </section>
  {busy&&<p role="status">Opération en cours… ne ferme pas cette fenêtre.</p>}{notice&&<p className="notice" role="status">{notice}</p>}{error&&<p className="error" role="alert">{error}</p>}
  <footer><button className="primary" disabled={busy} onClick={go}>Ouvrir v studio</button><small>Ce transfert reste entièrement local. Il ne contient pas les clés API, les fichiers de modèles ni les rendus archivés. Conserve aussi une copie du dossier du studio.</small></footer>
 </main>;
}
let seen=false;try{seen=localStorage.getItem(welcomeKey)==='1';}catch{}
if(first&&seen)location.replace('/');
else createRoot(document.getElementById('root')!).render(<App/>);
