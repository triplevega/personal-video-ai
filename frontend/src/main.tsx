import {OllamaChat} from './ollama-chat';
import type {ChatTransfer} from './chat-model';
import type {SeriesScenarioTransfer} from './series-model';
import { Scenario } from './scenario';
import type {Film} from './director/project';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { Icon } from './icons';
import { archivedCreationLink, directorPath, directorTransfer, uuidPattern } from './creation-bridge';
import type { TrainedKandinsky } from './kandinsky-training';
import { LoRAWizard } from './lora-wizard';
import { MiniMaxPanel } from './minimax-panel';
import { WanGuide } from './wan-guide';
import { EndFrameField } from './end-frame-field';
import { kandinskyProfiles, kandinskyResolution } from './kandinsky-controls';
import { WanGPControls, defaultWanGP, wangpSizes } from './wangp-controls';
import { Montage } from './montage';
import type { MontageDelivery } from './montage-model';
import { ProductionMemo } from './production-memo';
import { Stage3D } from './stage-3d';
import { StillsStudio } from './stills-studio';
import { StudioIntroShell } from './studio-intro';
import { VideoStopButton } from './video-stop';
import './style.css';
import './theme.css';

const SoundStudio=lazy(()=>import('./sound-studio').then(m=>({default:m.SoundStudio})));
const VoiceStudio=lazy(()=>import('./voice-studio').then(m=>({default:m.VoiceStudio})));
const Series=lazy(()=>import('./series').then(m=>({default:m.Series})));
const References=lazy(()=>import('./references').then(m=>({default:m.References})));
const Realisation=lazy(()=>import('./director/main').then(m=>({default:m.Realisation})));

type VideoFormat = 'landscape' | 'square' | 'portrait';
type Quality = 'fast' | 'detailed' | 'maximum';
type SamplingSteps = 30 | 40 | 50;
type Job = { id: string; prompt: string; created_at: string; video_format: VideoFormat | null; duration_seconds: number | null; quality: Quality | null; sampling_steps: SamplingSteps | null; seed?: number | null; provider?:'wan'|'minimax'|'kandinsky'|'runway'|'wan_rapid'|'wangp' };
type Phase = 'idle' | 'loading' | 'queued' | 'running' | 'stopping' | 'cancelled' | 'ready' | 'error';
type Preview = { phase: Phase; message?: string; url?: string };
type Health = 'checking' | 'online' | 'offline';

const formatLabels: Record<VideoFormat, string> = { landscape: 'Paysage', square: 'Carré', portrait: 'Portrait' };
const formats = Object.keys(formatLabels) as VideoFormat[];
const qualities: Record<Quality, string> = { fast: 'Rapide', detailed: 'Détaillée', maximum: 'Qualité maximale' };
const resolutions: Record<Quality, Record<VideoFormat, string>> = {
  fast: { landscape: '640 × 352', square: '512 × 512', portrait: '352 × 640' },
  detailed: { landscape: '832 × 480', square: '640 × 640', portrait: '480 × 832' },
  maximum: { landscape: '1 280 × 704', square: '928 × 928', portrait: '704 × 1 280' },
};
const phaseLabels: Record<Phase, string> = {
  idle: 'Prêt pour un premier plan', loading: 'Ouverture du plan', queued: 'En file d’attente', running: 'Génération en cours',
  stopping: 'Arrêt demandé au moteur', cancelled: 'Plan arrêté', ready: 'MP4 sauvegardé', error: 'Plan indisponible',
};
const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
const shortDate = (date: string) => {
  const value = new Date(date);
  return Number.isNaN(value.getTime()) ? '' : dateFormat.format(value);
};
const normalize = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('fr-FR').trim();

function errorText(detail: unknown, fallback: string) {
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    const messages = detail.map(item => typeof item?.msg === 'string' ? item.msg.replace(/^Value error, /, '') : '').filter(Boolean);
    if (messages.length) return messages.join(' ');
  }
  return fallback;
}

function App() {
  const [health, setHealth] = useState<Health>('checking');
  const [guideOpen, setGuideOpen] = useState(false);
  const [engine,setEngine]=useState<'wan'|'minimax'|'wangp'>('wangp');
  const [wangpSettings,setWanGPSettings]=useState(defaultWanGP);
  function selectEngine(value: typeof engine) {
    setNotice('');
    setEngine(value);
  }
  const [chatTransfer,setChatTransfer]=useState<ChatTransfer|null>(null);
  const [seriesTransfer,setSeriesTransfer]=useState<SeriesScenarioTransfer|null>(null);
  const [scenarioFilm,setScenarioFilm]=useState<Film|null>(null);
  const [trained,setTrained]=useState<TrainedKandinsky|null>(null);
  const [montageDelivery,setMontageDelivery]=useState<MontageDelivery|null>(null);
  const [hash,setHash]=useState(()=>location.hash);
  const panel=hash.split('?')[0];
  const montageParam=panel==='#montage'?new URLSearchParams(hash.split('?')[1]).get('film')??'':'';
  const montageScope=uuidPattern.test(montageParam)?montageParam:undefined;
  const inRealisation=panel===directorPath;
  const [realisationVisited,setRealisationVisited]=useState(inRealisation);
  const activePanel=inRealisation?'realisation':panel==='#lora'?'lora':panel==='#montage'?'montage':panel==='#memo'?'memo':panel==='#plateau'?'plateau':panel==='#images'?'images':panel==='#horreur'?'horreur':panel==='#references'?'references':panel==='#scenario'?'scenario':panel==='#series'?'series':panel==='#chat'?'chat':panel==='#voice'?'voice':panel==='#sound'?'sound':'video';
  const [storyPrompt,setStoryPrompt]=useState('');
  const [episodePrompt,setEpisodePrompt]=useState('');
  const [horrorReference,setHorrorReference]=useState<File|null>(null);
  const [stillReference,setStillReference]=useState<File|null>(null);
  const loraOpen = activePanel === 'lora';
  useEffect(() => {
    const updateLocation=()=>{
      setHash(location.hash);
      if(location.hash.split('?')[0]===directorPath)setRealisationVisited(true);
    };
    window.addEventListener('hashchange', updateLocation);
    return () => window.removeEventListener('hashchange', updateLocation);
  }, []);
  useEffect(()=>{
    if(inRealisation)window.scrollTo(0,0);
  },[inRealisation,hash]);
  const [prompt, setPrompt] = useState('');
  const [videoFormat, setVideoFormat] = useState<VideoFormat>('landscape');
  const [duration, setDuration] = useState<2 | 3>(2);
  const [quality, setQuality] = useState<Quality>('detailed');
  const [steps, setSteps] = useState<SamplingSteps>(50);
  const [image, setImage] = useState<File | null>(null);
  const [endImage, setEndImage] = useState<File | null>(null);
  const [imageFormat, setImageFormat] = useState<VideoFormat | null>(null);
  const [imageUrl, setImageUrl] = useState('');
  const [notice, setNotice] = useState('');
  const [sending, setSending] = useState(false);
  const [jobId, setJobId] = useState(() => new URLSearchParams(location.search).get('job') || localStorage.getItem('lastJobId') || '');
  const [refresh, setRefresh] = useState(0);
  const [preview, setPreview] = useState<Preview>({ phase: jobId ? 'loading' : 'idle' });
  const [jobs, setJobs] = useState<Job[]>([]);
  const [libraryState, setLibraryState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [query, setQuery] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const promptInput = useRef<HTMLTextAreaElement>(null);
  const imageRevision = useRef(0);
  const loadRevision = useRef(0);

  async function checkHealth() {
    try {
      const response = await fetch('/api/health');
      if (!response.ok) throw new Error();
      const data = await response.json();
      setHealth(data.status === 'ok' ? 'online' : 'offline');
    } catch { setHealth('offline'); }
  }

  async function loadJobs() {
    const revision = ++loadRevision.current;
    try {
      const response = await fetch('/api/jobs');
      if (!response.ok) throw new Error();
      const data: Job[] = await response.json();
      if (revision !== loadRevision.current) return;
      setJobs(data);
      setLibraryState('ready');
    } catch {
      if (revision === loadRevision.current) setLibraryState('error');
    }
  }

  useEffect(() => { void checkHealth(); void loadJobs(); }, []);

  useEffect(() => {
    if (!image) { setImageUrl(''); return; }
    const url = URL.createObjectURL(image);
    setImageUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [image]);

  useEffect(() => {
    if (!jobId) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const controller = new AbortController();
    async function check() {
      try {
        const response = await fetch(`/api/jobs/${encodeURIComponent(jobId)}`, { signal: controller.signal });
        const data = await response.json();
        if (!active) return;
        if (!response.ok) {
          setPreview({ phase: 'error', message: errorText(data.detail, 'Impossible de suivre le rendu.') });
          return;
        }
        if (data.status === 'completed' && data.video_url) {
          setPreview({ phase: 'ready', url: data.video_url });
          void loadJobs();
        } else if (data.status === 'cancelled') {
          setPreview({ phase: 'cancelled', message: 'Aucun MP4 n’a été ajouté à la bibliothèque pour ce plan.' });
        } else if (data.status === 'no_video') {
          setPreview({ phase: 'error', message: 'ComfyUI a terminé le rendu mais n’a pas produit de fichier MP4.' });
        } else if (data.status === 'failed') {
          setPreview({ phase: 'error', message: data.provider === 'wangp' ? 'Le rendu WanGP a échoué. Vérifie le journal WanGP.' : data.reason === 'out_of_memory'
            ? (data.provider === 'kandinsky'
              ? 'Mémoire insuffisante pour ce plan Kandinsky. Essaie Rapide, 2 s, et ferme les autres applications utilisant le GPU.'
              : 'ComfyUI a manqué de mémoire. Réessaie en qualité Détaillée ou Rapide.')
            : 'La génération a échoué dans ComfyUI.' });
        } else {
          setPreview({ phase: data.status === 'stopping' ? 'stopping' : data.status === 'running' ? 'running' : 'queued' });
          timer = setTimeout(check, 3000);
        }
      } catch {
        if (active) {
          setPreview({ phase: 'loading', message: 'Connexion interrompue. Nouvelle tentative…' });
          timer = setTimeout(check, 5000);
        }
      }
    }
    void check();
    return () => { active = false; controller.abort(); clearTimeout(timer); };
  }, [jobId, refresh]);

  function openJob(id: string, phase: Phase = 'loading') {
    setJobId(id);
    setRefresh(value => value + 1);
    setPreview({ phase });
    localStorage.setItem('lastJobId', id);
    window.history.replaceState(null, '', `?job=${encodeURIComponent(id)}${location.hash}`);
  }

  function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void generateScene();
  }

  async function generateScene(): Promise<string | undefined> {
    if (engine==='minimax'||sending || !prompt.trim()) return;
    const wangp = engine==='wangp';
    const seed = wangpSettings.seed.trim()==='' ? undefined : Number(wangpSettings.seed);
    if(wangp && seed!==undefined && (!Number.isInteger(seed)||seed<0||seed>4294967295)) {
      setNotice('La graine doit être un entier entre 0 et 4 294 967 295.');
      return;
    }
    const wanEnd = image ? endImage : null;
    setSending(true);
    setNotice('');
    try {
      const uploadUrl = wangp ? '/api/wangp/images' : wanEnd ? '/api/images?provider=wan_end' : '/api/images';
      async function uploadImage(file: File): Promise<string> {
        const upload = await fetch(uploadUrl, { method: 'POST', headers: { 'Content-Type': file.type }, body: file });
        const data = await upload.json();
        if (!upload.ok) throw new Error(errorText(data.detail, 'Impossible d’envoyer l’image.'));
        return data.name;
      }
      const common = { prompt: prompt.trim(), start_image: image ? await uploadImage(image) : undefined };
      const endImageName = wanEnd ? await uploadImage(wanEnd) : undefined;
      const response = await fetch(wangp ? '/api/wangp/generate' : '/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(wangp
          ? {
              ...common, end_image:endImageName, quality:wangpSettings.quality, video_format:wangpSettings.videoFormat,
              duration_seconds:wangpSettings.duration, seed,
            }
          : {...common, end_image:endImageName, video_format:videoFormat, duration_seconds:duration, quality, sampling_steps:quality === 'maximum' ? steps : undefined}) });
      const data = await response.json();
      if (!response.ok) throw new Error(errorText(data.detail, 'Impossible de lancer le rendu.'));
      openJob(data.prompt_id, 'queued');
      void loadJobs();
      return data.prompt_id;
    } catch (error) {
      setNotice(error instanceof Error && error.name !== 'SyntaxError' && error.name !== 'TypeError'
        ? error.message : 'L’API locale ne répond pas. Vérifie que le serveur est démarré.');
    } finally { setSending(false); }
  }

  async function chooseImage(file: File | null) {
    const revision = ++imageRevision.current;
    setNotice('');
    setImageFormat(null);
    if (!file || !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 10_000_000) {
      setImage(null);
      setEndImage(null);
      if (fileInput.current) fileInput.current.value = '';
      if (file) setNotice('Choisis une image PNG, JPEG ou WebP de 10 Mo maximum.');
      return;
    }
    setImage(file);
    try {
      const bitmap = await createImageBitmap(file);
      const ratio = bitmap.width / bitmap.height;
      bitmap.close();
      if (revision !== imageRevision.current) return;
      const detected = ratio < .85 ? 'portrait' : ratio > 1.15 ? 'landscape' : 'square';
      setImageFormat(detected);
      setVideoFormat(detected);
      setWanGPSettings(v=>({...v,videoFormat:detected}));
    } catch {
      if (revision !== imageRevision.current) return;
      setImage(null);
      setEndImage(null);
      if (fileInput.current) fileInput.current.value = '';
      setNotice('Impossible d’ouvrir cette image. Essaie un autre fichier.');
    }
  }

  function chooseEndImage(file: File | null) {
    setNotice('');
    if (file && (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || !file.size || file.size > 10_000_000)) {
      setNotice('Pour l’image de fin, choisis un PNG, JPEG ou WebP de 10 Mo maximum.');
      return;
    }
    setEndImage(file);
  }

  const currentJob = jobs.find(job => job.id === jobId);
  async function useImageInVideo(file:File) {
    if(fileInput.current)fileInput.current.value='';
    await chooseImage(file);
    location.hash='#studio';
    requestAnimationFrame(()=>document.getElementById('studio')?.scrollIntoView());
  }

  const currentIsKandinsky = currentJob?.provider==='kandinsky';
  const currentIsWanGP=currentJob?.provider==='wangp'||(!jobId&&engine==='wangp');
  const currentFormat = currentJob?.video_format ?? (jobId ? null : currentIsWanGP?wangpSettings.videoFormat:videoFormat);
  const currentQuality = currentJob?.quality ?? (jobId ? null : currentIsWanGP?wangpSettings.quality:quality);
  const currentResolution = currentIsWanGP && currentFormat ? wangpSizes[currentQuality??'fast'][currentFormat] : currentIsKandinsky && currentFormat
    ? kandinskyResolution(currentQuality??'detailed',currentFormat)
    : currentFormat && currentQuality ? resolutions[currentQuality][currentFormat] : null;
  const visibleJobs = jobs.filter(job => normalize(job.prompt).includes(normalize(query)));
  const busy = ['loading', 'queued', 'running', 'stopping'].includes(preview.phase);
  const canStop = Boolean(jobId && currentJob && (currentJob.provider == null || ['wan', 'kandinsky', 'wangp'].includes(currentJob.provider)) && ['queued', 'running'].includes(preview.phase));

  return <>
    <a className="skip" href={activePanel==='video'?'#studio':`#${activePanel}-studio`} onClick={event => { if(activePanel!=='video'){event.preventDefault();document.getElementById(`${activePanel}-studio`)?.focus();} }}>Aller à l’atelier</a>
    <header className="topbar">
      <div className="brand"><img className="brand-mark" src="/studio.svg" width={40} height={40} alt=""/><div><strong>v studio</strong><small>ATELIER VIDÉO LOCAL</small></div></div>
      <nav className="studio-nav" aria-label="Espace de travail"><a href="#studio" aria-current={activePanel==='video' ? 'page' : undefined}><Icon name="video" size={16}/> Vidéo</a><a href="#images" aria-current={activePanel==='images' ? 'page' : undefined}><Icon name="image" size={16}/> Images</a><a href="#series" aria-current={activePanel==='series' ? 'page' : undefined}><Icon name="notebook" size={16}/> Série</a><a href="#chat" aria-current={activePanel==='chat' ? 'page' : undefined}><Icon name="notebook" size={16}/> Ollama</a><a href="#voice" aria-current={activePanel==='voice' ? 'page' : undefined}><Icon name="notebook" size={16}/> Assistant vocal</a><a href="#scenario" aria-current={activePanel==='scenario' ? 'page' : undefined}><Icon name="notebook" size={16}/> Scénario</a><a href="#references" aria-current={activePanel==='references' ? 'page' : undefined}><Icon name="notebook" size={16}/> Références</a><a href="#horreur" aria-current={activePanel==='horreur' ? 'page' : undefined}><Icon name="spark" size={16}/> Horreur</a><a href="#plateau" aria-current={activePanel==='plateau' ? 'page' : undefined}><Icon name="cube" size={16}/> Plateau 3D</a><a href="#sound" aria-current={activePanel==='sound' ? 'page' : undefined}><Icon name="tune" size={16}/> Son</a><a href="#montage" aria-current={activePanel==='montage' ? 'page' : undefined}><Icon name="tune" size={16}/> Montage</a><a href="#lora" aria-current={loraOpen ? 'page' : undefined}><Icon name="spark" size={16}/> LoRA</a><a href="#memo" aria-current={activePanel==='memo' ? 'page' : undefined}><Icon name="notebook" size={16}/> Mémo</a><a href={directorPath} aria-current={inRealisation ? 'page' : undefined}><Icon name="tune" size={16}/> Réalisation</a></nav>
      <div className="topbar-right">
        <a className="quiet" href="/transfert.html" title="Sauvegarder ou récupérer les projets de ce profil">Transfert</a>
        {!inRealisation&&activePanel!=='references'&&activePanel!=='scenario'&&activePanel!=='series'&&activePanel!=='chat'&&activePanel!=='voice'&&activePanel!=='sound'&&<span className="model-pill"><span>MODÈLE</span> {activePanel==='video'&&engine==='minimax'?'MiniMax H3 · en ligne':activePanel==='video'&&engine==='wangp'?'WanGP · LTX-2.5':activePanel==='horreur'||activePanel==='images'?'ComfyUI · local':<>Wan 2.2 <span className="model-size">5B</span></>}</span>}
        <span className={`connection ${health}`} role="status"><i />{health === 'online' ? 'API locale connectée' : health === 'offline' ? 'API locale indisponible' : 'Vérification de l’API'}</span>
      </div>
    </header>
    <main id="studio" className="studio" hidden={activePanel!=='video'}>
      <div className="workspace-title">
        <div><p className="eyebrow"><span /> ESPACE DE TRAVAIL</p><h1>Atelier vidéo</h1><p className="subtitle">Crée, prévisualise et archive tes plans. WanGP et Wan fonctionnent hors ligne une fois les modèles installés ; MiniMax est facultatif.</p></div>
        <a className="quiet jump" href="#bibliotheque"><Icon name="video" size={16} /> Bibliothèque <Icon name="arrow" size={14} /></a>
      </div>
      <div className="panel video-engine-selector" role="group" aria-label="Moteur vidéo">
        <strong>Moteur vidéo</strong>
        <div className="stage-actions">
          <button type="button" className="quiet" aria-pressed={engine==='wan'} disabled={sending} onClick={()=>selectEngine('wan')}>Wan 2.2 5B · local</button>
          <button type="button" className="quiet" aria-pressed={engine==='wangp'} disabled={sending} onClick={()=>selectEngine('wangp')}>WanGP · LTX-2.5 22B Distilled · local</button>
          <button type="button" className="quiet" aria-pressed={engine==='minimax'} disabled={sending} onClick={()=>selectEngine('minimax')}><span data-online>MiniMax H3 · en ligne</span></button>
        </div>
      </div>
      {engine==='wan'&&<WanGuide open={guideOpen} onToggle={() => setGuideOpen(value => !value)}
        prompt={prompt} imageName={image?.name} formatLabel={formatLabels[videoFormat]} resolution={resolutions[quality][videoFormat]}
        presetReady={quality === 'fast' && duration === 2} canRun={Boolean(prompt.trim())}
        sending={sending} notice={notice} activeJob={jobId} phase={preview.phase} phaseMessage={preview.message} videoUrl={preview.url}
        onPickImage={() => fileInput.current?.click()} onRemoveImage={() => void chooseImage(null)}
        onPreset={() => { setQuality('fast'); setDuration(2); }} onPrompt={value => { setPrompt(value); setNotice(''); }}
        onEditPrompt={() => promptInput.current?.focus()} onGenerate={generateScene} onOpenJob={openJob}/>}
      <div className="workspace">
        <MiniMaxPanel active={activePanel==='video'&&engine==='minimax'} wanImage={image} prompt={prompt} onPrompt={setPrompt}
          onArchived={id=>{openJob(id);void loadJobs();}}/>
        <aside className="panel inspector" aria-labelledby="create-title" hidden={engine==='minimax'}>
          <div className="panel-head"><div className="section-icon"><Icon name="tune" size={20} /></div><div><h2 id="create-title">Créer un plan</h2><p>Scène et réglages de rendu</p></div></div>
          <form onSubmit={generate}>
            <div className="form-content">
              <div className="field prompt-field">
                <label htmlFor="prompt">Description du plan</label>
                <textarea id="prompt" ref={promptInput} value={prompt} onChange={event => setPrompt(event.target.value)} minLength={1} maxLength={4000} required
                  placeholder="Un phare dans la brume. La caméra s’avance lentement vers la côte…"
                  onKeyDown={event => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} />
                <div className="field-foot"><span>Sujet · mouvement · caméra</span><span>{prompt.length.toLocaleString('fr-FR')} / 4 000</span></div>
              </div>
              <div className="field">
                <div className="field-label">Image de départ <span className="optional">Facultatif</span></div>
                <input ref={fileInput} className="visually-hidden image-input" id="start-image" type="file" accept="image/png,image/jpeg,image/webp" onChange={event => void chooseImage(event.target.files?.[0] ?? null)} />
                <div className="image-row">
                  <label htmlFor="start-image" className="image-picker">
                    {image && imageUrl ? <img src={imageUrl} alt="" /> : <span className="image-symbol"><Icon name="image" size={18} /></span>}
                    <span><strong>{image?.name ?? 'Choisir une image'}</strong><small>{image ? 'Cliquer pour remplacer' : 'PNG, JPEG ou WebP · 10 Mo max.'}</small></span>
                  </label>
                  {image && <button className="icon-btn image-remove" type="button" onClick={() => void chooseImage(null)} aria-label="Retirer l’image" title="Retirer l’image"><Icon name="close" size={16} /></button>}
                </div>
                {imageFormat && (engine==='wangp'?wangpSettings.videoFormat:videoFormat) !== imageFormat && <p className="field-note caution">Ce format peut recadrer ton image de départ.</p>}
              </div>
              {engine!=='minimax'&&image&&<EndFrameField file={endImage} disabled={sending} onChange={chooseEndImage}/>}
              {engine==='wangp' ? <>
                <WanGPControls value={wangpSettings} disabled={sending} onChange={part=>{setNotice('');setWanGPSettings(value=>({...value,...part}));}} />
              </> : <>
              <fieldset className="field format-field"><legend>Format</legend><div className="segments">
                {formats.map(format => <label className="segment" key={format}><input type="radio" name="video-format" checked={videoFormat === format} onChange={() => setVideoFormat(format)} /><span><Icon name={format} size={16} />{formatLabels[format]}</span></label>)}
              </div></fieldset>
              <div className="select-grid">
                <div className="field"><label htmlFor="duration">Durée</label><div className="select-wrap"><select id="duration" value={duration} onChange={event => setDuration(Number(event.target.value) as 2 | 3)}><option value={2}>≈ 2 secondes</option><option value={3} disabled={quality !== 'fast'}>≈ 3 secondes</option></select><Icon name="chevron" size={14} /></div></div>
                <div className="field"><label htmlFor="quality">Qualité</label><div className="select-wrap"><select id="quality" aria-describedby="quality-info" value={quality} onChange={event => { const next = event.target.value as Quality; setQuality(next); if (next !== 'fast') setDuration(2); }}>
                  <option value="fast">Rapide</option><option value="detailed">Détaillée</option><option value="maximum">Qualité maximale</option>
                </select><Icon name="chevron" size={14} /></div></div>
              </div>
              <div className="render-summary" id="quality-info"><div><Icon name="landscape" size={15} /><strong>{resolutions[quality][videoFormat]} px</strong></div><span>24 i/s</span></div>
              {quality === 'maximum' && <div className="field advanced"><label htmlFor="sampling-steps">Étapes de calcul</label><div className="select-wrap"><select id="sampling-steps" value={steps} onChange={event => setSteps(Number(event.target.value) as SamplingSteps)} aria-describedby="steps-note">
                <option value={30}>30 · essai haute résolution</option><option value={40}>40 · intermédiaire</option><option value={50}>50 · référence Wan</option>
              </select><Icon name="chevron" size={14} /></div><p id="steps-note" className="field-note">Plus lent et plus gourmand en mémoire. Si le rendu échoue, essaie Détaillée.{videoFormat === 'square' ? ' Le carré est expérimental.' : ''}</p></div>}
              {quality !== 'fast' && <p className="field-note duration-note">Le mode Rapide permet aussi des plans de 3 secondes.</p>}
              </>}
            </div>
            <div className="form-actions">
              {notice && <p className="form-error" role="alert"><Icon name="warning" size={16} />{notice}</p>}
              <button className="primary" type="submit" disabled={sending || !prompt.trim()}><Icon name="spark" size={18} />{sending ? 'Envoi du plan…' : 'Générer le plan'}<span className="shortcut" aria-hidden="true">Ctrl ↵</span></button>
            </div>
          </form>
        </aside>
        <div className="workspace-main">
          <section className="panel monitor" aria-labelledby="monitor-title">
            <div className="panel-head monitor-head">
              <div className="section-icon"><Icon name="play" size={19} /></div><div><h2 id="monitor-title">Moniteur</h2><p>Aperçu du plan sélectionné</p></div>
              <span className={`monitor-state state-${preview.phase}`}><i />{preview.phase === 'idle' ? 'EN ATTENTE' : preview.phase === 'ready' ? 'PRÊT' : preview.phase === 'error' ? 'INDISPONIBLE' : preview.phase === 'cancelled' ? 'ARRÊTÉ' : preview.phase === 'stopping' ? 'ARRÊT EN COURS' : 'EN COURS'}</span>
            </div>
            <div className={`stage ${preview.url ? 'stage-video' : ''}`}>
              {preview.url ? <video key={preview.url} src={preview.url} controls playsInline preload="metadata" aria-label="Vidéo générée" /> : <div className="viewfinder">
                <div className="frame-overlay" aria-hidden="true"><i /><i /><i /><i /></div>
                <span className="view-meta" aria-hidden="true">APERÇU <i /> {currentFormat ? formatLabels[currentFormat].toUpperCase() : 'VIDÉO'}</span>
                <div className="view-message" aria-live="polite">
                  <div className={`view-icon ${busy ? 'loading' : ''}`}><Icon name={preview.phase === 'error' ? 'warning' : busy ? 'refresh' : 'video'} size={26} /></div>
                  <h3>{preview.phase === 'idle' ? 'Aucun plan à prévisualiser' : phaseLabels[preview.phase]}</h3>
                  <p>{preview.message ?? (preview.phase === 'idle' ? 'Lance un rendu ou ouvre un plan de la bibliothèque.' : 'Le résultat s’affichera ici quand le MP4 sera prêt.')}</p>
                  {canStop && <VideoStopButton key={jobId} jobId={jobId} onRefresh={()=>setRefresh(value=>value+1)}/>}
                  {preview.phase === 'error' && <button type="button" className="quiet" onClick={() => openJob(jobId)}><Icon name="refresh" size={15} /> Actualiser le plan</button>}
                </div>
                <span className="view-index" aria-hidden="true">{currentResolution ?? '—'}</span>
              </div>}
            </div>
            {engine === 'minimax' && <p className="field-note">Une génération MiniMax déjà envoyée ne peut pas être arrêtée depuis v studio.</p>}
            <div className="monitor-foot">
              <div className="clip-meta">
                <span className="clip-code"><Icon name={preview.phase === 'ready' ? 'check' : 'video'} size={15} />{jobId ? `PLAN ${jobId.slice(0, 6).toUpperCase()}` : 'APERÇU VIDÉO'}</span>
                {currentFormat && <span>{formatLabels[currentFormat]}</span>}
                {currentResolution && <span>{currentResolution}</span>}
                {currentJob?.duration_seconds && <span>≈ {currentJob.duration_seconds} s</span>}
                {(currentJob?.provider==='kandinsky'||currentJob?.provider==='wangp')&&currentJob.seed!=null&&<span title="Graine utilisée pour ce plan">Graine {currentJob.seed}</span>}
              </div>
              {preview.url ? <div className="stage-actions"><a className="quiet download" href={preview.url} download={`personal-video-ai-${jobId}.mp4`}><Icon name="download" size={16} /> Télécharger le MP4</a><a className="quiet" href={archivedCreationLink('clip',jobId)}>Utiliser dans Réalisation</a></div>
                : <span className="clip-storage"><Icon name="drive" size={15} /> Enregistrement local</span>}
            </div>
          </section>
          <section id="bibliotheque" className="panel library" aria-labelledby="library-title">
            <div className="panel-head library-head">
              <div className="section-icon"><Icon name="video" size={19} /></div><div><h2 id="library-title">Bibliothèque <span className="count">{jobs.length}</span></h2><p>Tes plans générés</p></div>
              <div className="library-tools"><label className="search"><Icon name="search" size={16} /><span className="visually-hidden">Rechercher un plan</span><input type="search" placeholder="Rechercher un plan" value={query} onChange={event => setQuery(event.target.value)} /></label><button className="icon-btn" type="button" aria-label="Actualiser la bibliothèque" title="Actualiser la bibliothèque" onClick={() => { void loadJobs(); void checkHealth(); }}><Icon name="refresh" size={16} /></button></div>
            </div>
            {libraryState === 'error' && <p className="library-alert" role="status">Impossible de charger l’historique. Vérifie l’API locale, puis actualise.</p>}
            {visibleJobs.length ? <ul className="clips">{visibleJobs.map(job => <li key={job.id}><button type="button" className="clip" aria-pressed={jobId === job.id} onClick={() => openJob(job.id)}>
              <span className="clip-thumb"><Icon name={job.video_format ?? 'video'} size={24} /></span>
              <span className="clip-description"><strong title={job.prompt}>{job.prompt}</strong><small>{[shortDate(job.created_at), job.video_format && formatLabels[job.video_format], job.duration_seconds && `≈ ${job.duration_seconds} s`, job.provider==='minimax'?'MiniMax H3':job.provider==='runway'?'Runway':job.provider==='wan_rapid'?'Wan Rapid I2V':job.provider==='wangp'?'WanGP · LTX-2.5':job.provider==='kandinsky'?('Kandinsky 6'+(job.quality?' · '+kandinskyProfiles[job.quality].label:'')):job.quality && qualities[job.quality], job.sampling_steps && `${job.sampling_steps} étapes`].filter(Boolean).join(' · ')}</small></span><Icon name="play" size={15} className="clip-open" />
            </button></li>)}</ul> : libraryState !== 'error' && <div className="library-empty"><Icon name={query ? 'search' : 'video'} size={23} /><div><strong>{libraryState === 'loading' ? 'Chargement de la bibliothèque…' : query ? 'Aucun plan trouvé' : 'Ta bibliothèque est vide'}</strong><p>{libraryState === 'loading' ? 'Lecture de l’historique local.' : query ? 'Essaie un autre mot de la description.' : 'Les plans WanGP, Wan et autres rendus archivés apparaissent ici.'}</p></div></div>}
          </section>
        </div>
      </div>
      <footer className="studio-footer"><span><Icon name="drive" size={15} /> Stockage sur cet ordinateur</span><span>{engine==='wangp'?'WanGP doit rester ouvert jusqu’à la sauvegarde du MP4.':engine!=='minimax'?'ComfyUI doit rester ouvert jusqu’à la sauvegarde du MP4.':'Les vidéos MiniMax déjà archivées restent lisibles hors ligne.'}</span></footer>
    </main>
    {activePanel==='sound'&&<Suspense fallback={<main className="studio"><p role="status">Ouverture de l’atelier Son…</p></main>}><SoundStudio/></Suspense>}
    {activePanel==='voice'&&<Suspense fallback={<main className="studio"><p role="status">Ouverture de l’assistant vocal…</p></main>}><VoiceStudio/></Suspense>}
    <OllamaChat active={activePanel==='chat'} transfer={chatTransfer} clearTransfer={()=>setChatTransfer(null)}/>
    <Scenario transfer={seriesTransfer} clearTransfer={()=>setSeriesTransfer(null)} active={activePanel==='scenario'} onFilm={film=>{setScenarioFilm(film);location.hash='#realisation';}}/>
    {activePanel==='series'&&<Suspense fallback={<main className="studio" id="series-studio"><p role="status">Ouverture de la série…</p></main>}><Series onDiscussion={transfer=>{setChatTransfer(transfer);location.hash='#chat';window.scrollTo(0,0);}} onScenario={transfer=>{setSeriesTransfer(transfer);location.hash='#scenario';window.scrollTo(0,0);}}/></Suspense>}
    {activePanel==='references'&&<Suspense fallback={<main className="studio" id="references-studio" tabIndex={-1}><p role="status">Ouverture des références…</p></main>}>
      <References onUseImage={file=>{
        if(stillReference&&!window.confirm('Remplacer l’image de référence actuelle dans Atelier images ?'))return;
        setStillReference(file);location.hash='#images';window.scrollTo(0,0);
      }}/>
    </Suspense>}
    {realisationVisited&&<Suspense fallback={<main className="studio" hidden={!inRealisation} id="realisation-studio" tabIndex={-1}><p role="status">Ouverture de Réalisation…</p></main>}>
      <Realisation scenarioFilm={scenarioFilm} clearScenarioFilm={()=>setScenarioFilm(null)} active={inRealisation} transfer={directorTransfer(hash)} trained={trained} clearTrained={()=>setTrained(null)} toMontage={clip=>{setMontageDelivery(clip);location.hash='#montage?film='+encodeURIComponent(clip.filmId);}} onEpisodeStill={prompt=>{setEpisodePrompt(prompt);location.hash='#horreur';window.scrollTo(0,0);}}/>
    </Suspense>}
    <LoRAWizard active={loraOpen} onTrained={entry=>{setTrained(entry);location.hash='#realisation';}} onStoryPortrait={prompt=>{
      setStoryPrompt(prompt);location.hash='#images';window.scrollTo(0,0);
    }}/>
    <Montage key={montageScope??'historique'} active={activePanel==='montage'} scope={montageScope} delivery={montageDelivery} clearDelivery={()=>setMontageDelivery(null)}/>
    <ProductionMemo active={activePanel==='memo'} />
    <Stage3D active={activePanel==='plateau'} hasImage={Boolean(image)} hasStill={Boolean(stillReference)}
      onUseImage={useImageInVideo} onUseStill={file=>{
        setStillReference(file);location.hash='#images';
        requestAnimationFrame(()=>document.getElementById('images-studio')?.scrollIntoView());
      }}/>
    <StillsStudio mode="horreur" active={activePanel==='horreur'} storyPrompt={episodePrompt} clearStoryPrompt={()=>setEpisodePrompt('')} reference={horrorReference} onReference={setHorrorReference} hasVideoImage={Boolean(image)} onSendVideo={useImageInVideo}/>
    <StillsStudio active={activePanel==='images'} storyPrompt={storyPrompt} clearStoryPrompt={()=>setStoryPrompt('')} reference={stillReference} onReference={setStillReference} hasVideoImage={Boolean(image)} onSendVideo={useImageInVideo}/>
  </>;
}

createRoot(document.getElementById('root')!).render(<StudioIntroShell><App /></StudioIntroShell>);
