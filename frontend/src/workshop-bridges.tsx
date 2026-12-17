import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons';
import { assertOkay, downloadBlob } from './bridge-common';
import type { Shot } from './stage-model';
import type { Piece } from './montage-model';
import './workshop-bridges.css';

type Available='unknown'|'yes'|'missing'|'error';
const BLENDER='https://www.blender.org/download/';
const KDENLIVE='https://kdenlive.org/download/';
const FFMPEG='https://ffmpeg.org/download.html#build-windows';
const MAX_AUDIO=32*1024*1024;
const audioTypes:Record<string,string>={wav:'audio/wav',mp3:'audio/mpeg',ogg:'audio/ogg',m4a:'audio/mp4'};

function useTool(name:'blender'|'preview-export', active:boolean) {
  const [available,setAvailable]=useState<Available>('unknown');
  const [refresh,setRefresh]=useState(0);
  useEffect(()=>{
    if(!active)return;
    const controller=new AbortController();
    setAvailable('unknown');
    void fetch('/api/'+name+'/check',{signal:controller.signal}).then(async response=>{
      if(!response.ok)throw Error('check');
      const info=await response.json();
      if(!controller.signal.aborted)setAvailable(info.available===true?'yes':info.available===false?'missing':'error');
    }).catch(()=>{if(!controller.signal.aborted)setAvailable('error');});
    return ()=>controller.abort();
  },[active,name,refresh]);
  return {available,check:()=>setRefresh(r=>r+1)};
}

export function BlenderBridge({shot,active}:{shot:Shot;active:boolean}) {
  const {available,check}=useTool('blender',active);
  const [busy,setBusy]=useState<'open'|'export'|null>(null);
  const lock=useRef(false);
  const [feedback,setFeedback]=useState('');
  const [error,setError]=useState('');
  useEffect(()=>{setFeedback('');setError('');},[shot.id]);
  async function send(mode:'open'|'export') {
    if(lock.current)return;
    lock.current=true;setBusy(mode);setFeedback('');setError('');
    try {
      const response=await fetch('/api/blender/'+mode,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(shot)});
      await assertOkay(response,'Impossible de préparer la scène Blender.');
      if(mode==='open'){
        const data=await response.json();
        if(typeof data.file!=='string')throw Error('Le studio n’a pas confirmé le lancement.');
        setFeedback('Scène créée et ouverture demandée à Blender. La copie est dans data/blender.');
      }else{
        const blob=await response.blob();
        if(!blob.size)throw Error('Le fichier Blender est vide.');
        const base=shot.name.trim().normalize('NFD').replace(/\p{Diacritic}/gu,'').replace(/[^a-z\d]+/gi,'-').replace(/^-|-$/g,'').slice(0,48).toLowerCase()||'plateau';
        downloadBlob(blob,'v-studio-'+base+'.blend');
        setFeedback('Scène Blender téléchargée.');
      }
    }catch(issue){setError(issue instanceof Error?issue.message:'Impossible de préparer la scène Blender.');}
    finally{lock.current=false;setBusy(null);}
  }
  return <section className="workshop-bridge stage-blender" aria-labelledby="blender-bridge-title">
    <h3 id="blender-bridge-title">Relais Blender</h3>
    <p>Repars du décor, de la caméra et de la lumière du plan dans une scène éditable. Les lumières sont approximatives et la brume n’est pas reproduite. Blender calcule son propre rendu.</p>
    <div className="bridge-actions">
      <button type="button" className="quiet" disabled={available!=='yes'||Boolean(busy)} onClick={()=>void send('open')}><Icon name="cube" size={15}/>{busy==='open'?'Ouverture…':'Ouvrir le plan dans Blender'}</button>
      <button type="button" className="quiet" disabled={available!=='yes'||Boolean(busy)} onClick={()=>void send('export')}><Icon name="download" size={15}/>{busy==='export'?'Préparation…':'Télécharger le .blend'}</button>
    </div>
    {available==='missing'&&<div className="bridge-setup"><p>Blender n’est pas détecté sur ce PC. <a href={BLENDER} target="_blank" rel="noopener noreferrer">Télécharger Blender</a> puis vérifie de nouveau.</p><button className="quiet" type="button" onClick={check}>Vérifier Blender</button></div>}
    {available==='error'&&<div className="bridge-setup"><p>Impossible de vérifier Blender via l’API du studio.</p><button className="quiet" type="button" onClick={check}>Vérifier Blender</button></div>}
    {error&&<p className="bridge-error" role="alert">{error}</p>}
    {feedback&&<p className="bridge-success" role="status">{feedback}</p>}
  </section>;
}

export function MontageBridges({active,pieces}:{active:boolean;pieces:Piece[]}) {
  const {available,check}=useTool('preview-export',active);
  const previewTooLong=pieces.length>60||pieces.reduce((total,piece)=>total+piece.outPoint-piece.inPoint,0)>300;
  const [audio,setAudio]=useState<File|null>(null);
  const [audioURL,setAudioURL]=useState('');
  const [volume,setVolume]=useState(45);
  const [mute,setMute]=useState(false);
  const [busy,setBusy]=useState<'preview'|'kdenlive'|null>(null);
  const [error,setError]=useState('');
  const [feedback,setFeedback]=useState('');
  const lock=useRef(false);
  useEffect(()=>{
    if(!audio){setAudioURL('');return;}
    const link=URL.createObjectURL(audio);setAudioURL(link);
    return ()=>URL.revokeObjectURL(link);
  },[audio]);
  function chooseAudio(file?:File) {
    if(!file)return;
    setError('');setFeedback('');
    const ext=file.name.split('.').pop()?.toLowerCase()??'';
    if(!Object.hasOwn(audioTypes,ext)||!file.size||file.size>MAX_AUDIO){
      setError('Choisis un fichier WAV, MP3, OGG ou M4A de 32 Mo maximum.');return;
    }
    setAudio(file);
  }
  async function exportScene(type:'preview'|'kdenlive') {
    if(!pieces.length||lock.current||(type==='preview'&&previewTooLong))return;
    lock.current=true;setBusy(type);setError('');setFeedback('');
    try {
      let audioId:string|undefined;
      if(type==='preview'&&audio){
        const ext=audio.name.split('.').pop()?.toLowerCase()??'';
        const upload=await fetch('/api/preview-export/audio',{method:'POST',headers:{'Content-Type':audioTypes[ext]},body:audio});
        await assertOkay(upload,'Impossible de préparer la piste d’ambiance.');
        const result=await upload.json();
        if(typeof result.audio_id!=='string')throw Error('La piste d’ambiance n’a pas été confirmée.');
        audioId=result.audio_id;
      }
      const sequence=pieces.map(p=>({clip_id:p.clip.id,in_point:p.inPoint,out_point:p.outPoint}));
      const payload=type==='preview'?{pieces:sequence,audio_id:audioId,audio_level:volume/100,mute_clips:mute}:{pieces:sequence};
      const response=await fetch(type==='preview'?'/api/preview-export/render':'/api/kdenlive/export',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),
      });
      await assertOkay(response,'Impossible d’exporter cette séquence.');
      const blob=await response.blob();
      if(!blob.size)throw Error('L’export est vide.');
      downloadBlob(blob,type==='preview'?'v-studio-apercu.mp4':'v-studio-montage-kdenlive.zip');
      setFeedback(type==='preview'?'Aperçu MP4 téléchargé.':'ZIP téléchargé : extrais-le avant d’ouvrir la séquence .otio dans Kdenlive.');
    }catch(issue){setError(issue instanceof Error?issue.message:'Impossible d’exporter cette séquence.');}
    finally{lock.current=false;setBusy(null);}
  }
  return <section className="panel montage-bridges" aria-labelledby="montage-exports-title">
    <div className="panel-head"><div className="section-icon"><Icon name="download"/></div><div><h2 id="montage-exports-title">Sorties du montage</h2><p>Un brouillon à regarder ou les coupes à reprendre dans Kdenlive.</p></div></div>
    {!pieces.length&&<p className="bridge-empty">Ajoute au moins un plan à la piste pour pouvoir exporter.</p>}
    <div className="workshop-bridges-grid">
      <section className="workshop-bridge" aria-labelledby="ffmpeg-title">
        <h3 id="ffmpeg-title">Aperçu MP4 avec FFmpeg</h3>
        <p>Exporte les coupes et, si tu veux, ajoute une ambiance sonore. Le premier clip détermine le format de l’image.</p>
        <label>Piste d’ambiance (facultative)<input type="file" accept=".wav,.mp3,.ogg,.m4a,audio/wav,audio/mpeg,audio/ogg,audio/mp4" disabled={Boolean(busy)}
          onChange={event=>{const file=event.target.files?.[0];event.target.value='';chooseAudio(file);}}/></label>
        {audio&&<div className="bridge-audio">
          <div className="bridge-actions"><strong>{audio.name}</strong><button className="quiet" type="button" disabled={Boolean(busy)} onClick={()=>setAudio(null)}>Retirer l’ambiance</button></div>
          {audioURL&&<audio controls src={audioURL} preload="metadata" aria-label="Écouter la piste d’ambiance"/>}
          <label>Niveau de l’ambiance <input type="range" min={0} max={100} value={volume} disabled={Boolean(busy)}
            onChange={event=>setVolume(Number(event.target.value))}/><output>{volume} %</output></label>
        </div>}
        <label className="bridge-mute"><input type="checkbox" checked={mute} disabled={Boolean(busy)} onChange={event=>setMute(event.target.checked)}/> Couper le son des clips à l’export</label>
        <button type="button" className="primary" disabled={!pieces.length||previewTooLong||available!=='yes'||Boolean(busy)} onClick={()=>void exportScene('preview')}>
          <Icon name="download" size={15}/>{busy==='preview'?'Calcul de l’aperçu…':'Exporter l’aperçu MP4'}</button>
        {previewTooLong&&<p className="bridge-error">L’aperçu est limité à 5 minutes et 60 extraits. Pour un montage plus long, utilise le transfert Kdenlive.</p>}
        {available==='missing'&&<div className="bridge-setup"><p>FFmpeg et FFprobe ne sont pas détectés. <a href={FFMPEG} target="_blank" rel="noopener noreferrer">Installation Windows</a> · ajoute leur dossier au PATH ou suis le README du kit.</p><button type="button" className="quiet" onClick={check}>Vérifier FFmpeg</button></div>}
        {available==='error'&&<div className="bridge-setup"><p>Vérification de FFmpeg indisponible.</p><button type="button" className="quiet" onClick={check}>Vérifier FFmpeg</button></div>}
      </section>
      <section className="workshop-bridge" aria-labelledby="kdenlive-title">
        <h3 id="kdenlive-title">Relais Kdenlive</h3>
        <p>Récupère une piste vidéo avec l’ordre des plans et les coupes. Le ZIP contient le fichier OpenTimelineIO, les MP4 et une liste des coupes.</p>
        <p>Extrais tout le ZIP, puis importe la séquence .otio dans une version de <a href={KDENLIVE} target="_blank" rel="noopener noreferrer">Kdenlive</a> 25.04 ou plus récente avec OpenTimelineIO. L’ambiance de l’aperçu MP4 n’est pas incluse.</p>
        <button type="button" className="quiet" disabled={!pieces.length||Boolean(busy)} onClick={()=>void exportScene('kdenlive')}>
          <Icon name="download" size={15}/>{busy==='kdenlive'?'Préparation du ZIP…':'Exporter vers Kdenlive'}</button>
      </section>
    </div>
    {error&&<p className="bridge-error bridge-message" role="alert">{error}</p>}
    {feedback&&<p className="bridge-success bridge-message" role="status">{feedback}</p>}
  </section>;
}
