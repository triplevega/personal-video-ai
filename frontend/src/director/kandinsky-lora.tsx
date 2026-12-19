import { useEffect, useRef, useState } from 'react';
import { Icon } from '../icons';
import { json } from './engine';
import type { Shot } from './project';
import './kandinsky-lora.css';

type Entry={id:string;label:string;layers?:number};
const endpoint='/api/kandinsky/loras';
const maxFile=384*1024**2;

export function KandinskyLoRA({shot,change}:{shot:Shot;change:(patch:Partial<Shot>)=>void}){
  const variant=shot.kandinskyVariant??'distill';
  const [entries,setEntries]=useState<Entry[]>([]);
  const [loaded,setLoaded]=useState(false);
  const [reading,setReading]=useState(false);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const [error,setError]=useState('');
  const revision=useRef(0);
  const importing=useRef(false);
  const abort=useRef<AbortController|null>(null);
  const stillHere=useRef(true);
  const input=useRef<HTMLInputElement>(null);
  const selected=entries.find(x=>x.id===shot.kandinskyLora);
  const visibleStrength=shot.kandinskyLoraStrength??0.8;

  async function refresh(){
    const seq=++revision.current;
    setReading(true);setError('');setLoaded(false);
    try{
      const data=await json<{items:Entry[]}>(endpoint+'?variant='+variant);
      if(stillHere.current&&seq===revision.current){setEntries(data.items);setLoaded(true);}
    }catch(error){
      if(stillHere.current&&seq===revision.current)setError(error instanceof Error?error.message:'Impossible de lire les LoRA.');
    }finally{if(stillHere.current&&seq===revision.current)setReading(false);}
  }
  useEffect(()=>{
    stillHere.current=true;
    void refresh();
    return ()=>{stillHere.current=false;++revision.current;abort.current?.abort();};
  },[]);
  async function accept(file?:File){
    if(!file||importing.current)return;
    setError('');setNotice('');
    if(!file.name.toLowerCase().endsWith('.safetensors')||!file.size||file.size>maxFile){
      setError('Choisis un LoRA .safetensors de 384 Mio maximum. Les ZIP de photos ne sont pas des LoRA.');return;
    }
    const controller=new AbortController();
    abort.current=controller;importing.current=true;setBusy(true);
    try{
      const item=await json<Entry>(endpoint+'?'+new URLSearchParams({filename:file.name,variant}),{
        method:'POST',body:file,headers:{'Content-Type':'application/octet-stream'},signal:controller.signal,
      });
      if(!stillHere.current)return;
      setEntries(old=>old.some(x=>x.id===item.id)?old:[...old,item]);setLoaded(true);
      change({kandinskyLora:item.id,kandinskyLoraStrength:0.8,kandinskyLoraToken:undefined});
      setNotice(`LoRA sélectionné pour ce plan. ${item.layers??0} couche(s) concordent avec le modèle. Aucun rendu n’a été lancé.`);
    }catch(error){
      if(stillHere.current&&!controller.signal.aborted)setError(error instanceof Error?error.message:'Impossible d’importer ce LoRA.');
    }finally{
      if(stillHere.current){importing.current=false;abort.current=null;setBusy(false);}
    }
  }

  return <section className="k-lora" aria-label="LoRA Kandinsky">
    <div className="k-lora-head"><Icon name="spark" size={16}/><div><h3>LoRA de personnage ou de style</h3><p className="d-hint">Local · Kandinsky 6 Lite {variant==='base'?'Base':'Distill'} INT8</p></div></div>
    <p className="d-hint">Importe les poids d’un LoRA compatible, puis choisis celui à appliquer à ce plan. Un LoRA Wan ou FLUX ne fonctionne pas ici.</p>
    <input type="file" className="visually-hidden" tabIndex={-1} aria-label="Fichier LoRA Kandinsky" accept=".safetensors" ref={input} disabled={busy} onChange={event=>{
      const file=event.target.files?.[0];event.target.value='';void accept(file);
    }}/>
    <div className="d-row"><button type="button" disabled={busy||reading} onClick={()=>input.current?.click()}><Icon name="download" size={14}/> {busy?'Import en cours…':'Importer un LoRA'}</button>
      <button type="button" disabled={reading||busy} title="Actualiser les LoRA" aria-label="Actualiser les LoRA" onClick={()=>void refresh()}><Icon name="refresh" size={14}/></button></div>
    <label className="d-field"><span>LoRA du plan</span><select value={shot.kandinskyLora??''} disabled={busy} onChange={event=>{
      const id=event.target.value;setNotice('');change({kandinskyLora:id||undefined,kandinskyLoraStrength:0.8,kandinskyLoraToken:undefined});
    }}><option value="">Sans LoRA</option>
      {shot.kandinskyLora&&!selected&&<option value={shot.kandinskyLora}>LoRA sélectionné · {loaded?'introuvable':'à vérifier'}</option>}
      {entries.map(item=><option key={item.id} value={item.id}>{item.label} · {item.id.slice(0,6)}</option>)}</select></label>
    {shot.kandinskyLora&&<>
      <label className="d-field"><span>Intensité du LoRA <output>{visibleStrength.toLocaleString('fr-FR',{minimumFractionDigits:2})}</output></span>
        <input aria-label="Intensité du LoRA" type="range" min="0.05" max="1.5" step="0.05" value={visibleStrength} onChange={e=>change({kandinskyLoraStrength:Number(e.target.value)})}/></label>
      <label className="d-field"><span>Mot déclencheur du LoRA (facultatif)</span><input value={shot.kandinskyLoraToken??''} maxLength={70} onChange={e=>change({kandinskyLoraToken:e.target.value})} placeholder="Celui donné avec le modèle" /></label>
    </>}
    {reading&&<p className="d-hint" role="status">Lecture de la bibliothèque locale…</p>}
    {error&&<p className="k-lora-error" role="alert">{error}</p>}
    {notice&&<p className="d-hint" role="status">{notice}</p>}
    <details><summary>Comparer avec et sans LoRA</summary><p className="d-hint">Fixe une graine, rends un plan court, puis choisis Sans LoRA et relance avec la même graine et les mêmes réglages.</p>
      <label className="d-field"><span>Graine Kandinsky (facultative)</span><input type="text" inputMode="numeric" maxLength={10} value={shot.kandinskySeed??''} onChange={e=>{
        if(/^\d{0,10}$/.test(e.target.value))change({kandinskySeed:e.target.value});
      }} placeholder="Aléatoire" /></label>
    </details>
  </section>;
}
