import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

type VideoFormat = 'landscape' | 'square' | 'portrait';
type Quality = 'fast' | 'detailed' | 'maximum';
type SamplingSteps = 30 | 40 | 50;
type Job = { id: string; prompt: string; created_at: string; video_format: VideoFormat | null; duration_seconds: number | null; quality: Quality | null; sampling_steps: SamplingSteps | null };
const formatLabels: Record<VideoFormat, string> = { landscape: 'Paysage', square: 'Carré', portrait: 'Portrait' };
const qualityLabels: Record<Quality, string> = { fast: 'Rapide', detailed: 'Détaillée', maximum: 'Qualité maximale' };
const resolutionLabels: Record<Quality, Record<VideoFormat, string>> = {
  fast: { landscape: '640 × 352', square: '512 × 512', portrait: '352 × 640' },
  detailed: { landscape: '832 × 480', square: '640 × 640', portrait: '480 × 832' },
  maximum: { landscape: '1 280 × 704', square: '928 × 928', portrait: '704 × 1 280' },
};

function App() {
  const [health, setHealth] = useState('Vérification…');
  const [prompt, setPrompt] = useState('');
  const [videoFormat, setVideoFormat] = useState<VideoFormat>('landscape');
  const [durationSeconds, setDurationSeconds] = useState<2 | 3>(2);
  const [quality, setQuality] = useState<Quality>('detailed');
  const [samplingSteps, setSamplingSteps] = useState<SamplingSteps>(50);
  const [startImage, setStartImage] = useState<File | null>(null);
  const [imageFormat, setImageFormat] = useState<VideoFormat | null>(null);
  const [result, setResult] = useState('');
  const [busy, setBusy] = useState(false);
  const [jobId, setJobId] = useState(() => new URLSearchParams(window.location.search).get('job') || localStorage.getItem('lastJobId') || '');
  const [jobRefresh, setJobRefresh] = useState(0);
  const [jobStatus, setJobStatus] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [jobs, setJobs] = useState<Job[]>([]);

  async function loadJobs() {
    try {
      const response = await fetch('/api/jobs');
      if (response.ok) setJobs(await response.json());
    } catch {
      // The connection state above already reports when the API is unavailable.
    }
  }

  useEffect(() => {
    fetch('/api/health').then(r => r.json()).then(data => setHealth(data.status === 'ok' ? 'API connectée' : 'API indisponible')).catch(() => setHealth('API indisponible'));
    void loadJobs();
  }, []);

  useEffect(() => {
    if (!jobId) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function check() {
      try {
        const response = await fetch(`/api/jobs/${jobId}`);
        const data = await response.json();
        if (!active) return;
        if (!response.ok) {
          setJobStatus(data.detail ?? 'Impossible de suivre la tâche.');
          return;
        }
        if (data.status === 'completed') {
          setJobStatus('Vidéo terminée. Copie locale prête pour le montage.');
          setVideoUrl(data.video_url ?? '');
          void loadJobs();
        } else if (data.status === 'no_video') {
          setJobStatus('Le rendu est terminé, mais ComfyUI n’a produit aucun MP4.');
        } else if (data.status === 'failed') {
          setJobStatus(data.reason === 'out_of_memory'
            ? 'ComfyUI a manqué de mémoire. Réessaie en qualité Détaillée ou Rapide.'
            : 'La génération a échoué dans ComfyUI.');
        } else {
          setJobStatus(data.status === 'running' ? 'Génération en cours…' : 'En attente dans ComfyUI…');
          timer = setTimeout(check, 3000);
        }
      } catch {
        if (active) {
          setJobStatus('Connexion à ComfyUI interrompue. Nouvelle tentative…');
          timer = setTimeout(check, 5000);
        }
      }
    }
    void check();
    return () => { active = false; clearTimeout(timer); };
  }, [jobId, jobRefresh]);

  async function generate(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setResult('');
    try {
      let imageName: string | undefined;
      if (startImage) {
        if (startImage.size > 10_000_000) throw new Error('L’image doit faire moins de 10 Mo.');
        const upload = await fetch('/api/images', { method: 'POST', headers: { 'Content-Type': startImage.type }, body: startImage });
        const uploaded = await upload.json();
        if (!upload.ok) throw new Error(uploaded.detail ?? 'Impossible d’envoyer l’image.');
        imageName = uploaded.name;
      }
      const response = await fetch('/api/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt, video_format: videoFormat, duration_seconds: durationSeconds, start_image: imageName, quality, sampling_steps: quality === 'maximum' ? samplingSteps : undefined }) });
      const data = await response.json();
      if (response.ok) {
        localStorage.setItem('lastJobId', data.prompt_id);
        setVideoUrl('');
        setJobStatus('En attente dans ComfyUI…');
        setJobId(data.prompt_id);
        window.history.replaceState(null, '', `?job=${data.prompt_id}`);
        setResult(`Tâche envoyée à ComfyUI : ${data.prompt_id}`);
        void loadJobs();
      } else {
        setResult(data.detail ?? 'Erreur inconnue');
      }
    } catch (error) {
      setResult(error instanceof Error ? error.message : 'Impossible de joindre l’API. Démarrez le backend.');
    } finally {
      setBusy(false);
    }
  }

  function selectJob(id: string) {
    setResult('');
    setVideoUrl('');
    setJobStatus('Chargement de la vidéo…');
    setJobId(id);
    setJobRefresh(value => value + 1);
    localStorage.setItem('lastJobId', id);
    window.history.replaceState(null, '', `?job=${id}`);
  }

  async function chooseImage(file: File | null) {
    setStartImage(file);
    setImageFormat(null);
    if (!file) return;
    try {
      const bitmap = await createImageBitmap(file);
      const ratio = bitmap.width / bitmap.height;
      bitmap.close();
      const detected: VideoFormat = ratio < 0.85 ? 'portrait' : ratio > 1.15 ? 'landscape' : 'square';
      setImageFormat(detected);
      setVideoFormat(detected);
    } catch {
      setResult('Impossible de lire les dimensions de l’image choisie.');
    }
  }

  return <main>
    <div className="badge">MILESTONE 002</div><h1>Personal Video AI</h1>
    <p className="intro">Votre studio vidéo IA personnel, en construction.</p>
    <p className="status">● {health}</p>
    <form onSubmit={generate}>
      <label htmlFor="prompt">Décrivez une scène</label>
      <textarea id="prompt" value={prompt} onChange={e => setPrompt(e.target.value)} minLength={1} maxLength={4000} required placeholder="Une forêt brumeuse au lever du soleil…"/>
      <div className="image-field"><label htmlFor="start-image">Image de départ <span>(facultatif)</span></label><input id="start-image" type="file" accept="image/png,image/jpeg,image/webp" onChange={e => void chooseImage(e.target.files?.[0] ?? null)}/>{startImage && <button type="button" className="clear-image" onClick={() => { void chooseImage(null); const input = document.getElementById('start-image') as HTMLInputElement; input.value = ''; }}>Retirer l’image</button>}{imageFormat && videoFormat !== imageFormat && <p className="format-warning">L’image est au format {formatLabels[imageFormat].toLowerCase()}. Choisir un autre format peut couper une grande partie de l’image.</p>}</div>
      <div className="settings-row">
        <div><label htmlFor="video-format">Format</label><select id="video-format" value={videoFormat} onChange={e => setVideoFormat(e.target.value as VideoFormat)}><option value="landscape">Paysage</option><option value="square">Carré</option><option value="portrait">Portrait</option></select></div>
        <div><label htmlFor="duration">Durée</label><select id="duration" value={durationSeconds} onChange={e => setDurationSeconds(Number(e.target.value) as 2 | 3)}><option value={2}>Environ 2 secondes</option><option value={3} disabled={quality !== 'fast'}>Environ 3 secondes {quality !== 'fast' ? '(mode rapide)' : ''}</option></select></div>
      </div>
      <div className="quality-field">
        <label htmlFor="quality">Qualité</label>
        <select id="quality" aria-describedby="quality-info" value={quality} onChange={e => {
          const next = e.target.value as Quality;
          setQuality(next);
          if (next !== 'fast') setDurationSeconds(2);
        }}>
          <option value="detailed">Détaillée · plus nette</option>
          <option value="fast">Rapide · basse résolution</option>
          <option value="maximum">Qualité maximale · haute résolution</option>
        </select>
        <small id="quality-info">
          {resolutionLabels[quality][videoFormat]} px. {quality === 'maximum'
            ? 'Rendu natif, sans agrandissement. Plus lent et plus gourmand en mémoire. Le format carré est expérimental.'
            : quality === 'detailed' ? 'Rendu détaillé d’environ 2 secondes.'
              : 'Résolution réduite pour des essais plus rapides, jusqu’à environ 3 secondes.'}
        </small>
      </div>
      {quality === 'maximum' && <div className="quality-field">
        <label htmlFor="sampling-steps">Étapes de calcul</label>
        <select id="sampling-steps" aria-describedby="steps-info" value={samplingSteps} onChange={e => setSamplingSteps(Number(e.target.value) as SamplingSteps)}>
          <option value={30}>30 · essai haute résolution</option>
          <option value={40}>40 · intermédiaire</option>
          <option value={50}>50 · réglage de référence Wan</option>
        </select>
        <small id="steps-info">Plus d’étapes prennent plus de temps, sans garantir une meilleure image. En cas de manque de mémoire, baisse la résolution en passant en mode Détaillée.</small>
      </div>}
      <button disabled={busy || !prompt.trim()}>{busy ? 'Envoi…' : 'Envoyer à ComfyUI'}</button>
    </form>
    {result && <p className="result" role="status">{result}</p>}{jobStatus && <p className="result" role="status">{jobStatus}</p>}
    {videoUrl && <><video className="video" src={videoUrl} controls playsInline /><a className="download" href={videoUrl} download={`personal-video-ai-${jobId}.mp4`}>Télécharger le MP4</a></>}
    <section className="history"><div className="history-heading"><h2>Mes créations</h2><button type="button" onClick={() => void loadJobs()}>Actualiser</button></div>{jobs.length === 0 ? <p className="note">Les vidéos envoyées depuis cette interface apparaîtront ici.</p> : <ul>{jobs.map(job => <li key={job.id}><button type="button" className={`history-item${job.id === jobId ? ' selected' : ''}`} onClick={() => selectJob(job.id)} aria-pressed={job.id === jobId}><span>{job.prompt}</span><small>{new Date(job.created_at).toLocaleString('fr-FR')}{job.video_format && job.duration_seconds ? ` · ${formatLabels[job.video_format]} · ≈ ${job.duration_seconds} s` : ''}{job.quality ? ` · ${qualityLabels[job.quality]}` : ''}{job.sampling_steps ? ` · ${job.sampling_steps} étapes` : ''}</small></button></li>)}</ul>}</section>
    <p className="note">Gardez ComfyUI ouvert jusqu’à ce que la copie locale soit prête. Les MP4 sauvegardés dans data/clips restent lisibles sans ComfyUI.</p>
  </main>;
}

createRoot(document.getElementById('root')!).render(<App />);

