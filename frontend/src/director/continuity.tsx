import { useRef, useState } from 'react';
import { archiveUrl, takeLabel } from './project';
import type { Film, Shot } from './project';

type Candidate = {shot: Shot; label: string};

export function continuityCandidates(film: Film): Candidate[] {
  return film.scenes.flatMap((scene, i) => scene.shots.flatMap((shot, j) =>
    !shot.blackFrame && shot.takes.some(t => t.phase === 'completed')
      ? [{shot, label: `S${i+1} · P${j+1} · ${shot.title || 'Plan sans titre'}`}] : []
  ));
}

export function defaultComparison(plans: Candidate[], currentId: string): [string, string] {
  const idx = plans.findIndex(p => p.shot.id === currentId);
  const start = idx < 0 ? 0 : Math.min(idx, Math.max(0, plans.length - 2));
  return [plans[start]?.shot.id ?? '', plans[start+1]?.shot.id ?? ''];
}

export function comparisonTake(shot: Shot, requestedId?: string) {
  const finished = shot.takes.filter(t => t.phase === 'completed');
  return finished.find(t => t.id === requestedId)
    ?? finished.find(t => t.id === shot.approvedTake)
    ?? finished.find(t => t.id === shot.selectedTake)
    ?? finished[0];
}

export function comparisonTime(duration: number, pos: 'start'|'middle'|'end') {
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  return pos === 'middle' ? duration / 2 : pos === 'end' ? Math.max(0, duration - 0.05) : 0;
}

export function Continuity({film, currentId}: {film: Film; currentId: string}) {
  const plans = continuityCandidates(film);
  const [initialA, initialB] = defaultComparison(plans, currentId);
  const [inputs, setInputs] = useState<[{plan?: string; take?: string},{plan?: string; take?: string}]>([{}, {}]);
  const [media, setMedia] = useState<Record<string, 'loading'|'ready'|'missing'>>({});
  const [status, setStatus] = useState('');
  const aVideo = useRef<HTMLVideoElement>(null);
  const bVideo = useRef<HTMLVideoElement>(null);
  const a = plans.find(p => p.shot.id === inputs[0].plan) ?? plans.find(p => p.shot.id === initialA);
  const remaining = plans.filter(p => p.shot.id !== a?.shot.id);
  const b = remaining.find(p => p.shot.id === inputs[1].plan) ?? remaining.find(p => p.shot.id === initialB) ?? remaining[0];
  const cards = [a, b] as const;
  const choices = [plans, remaining] as const;
  const refs = [aVideo, bVideo] as const;
  const takes = cards.map((p, i) => p && comparisonTake(p.shot, inputs[i].plan === p.shot.id ? inputs[i].take : undefined));
  const mediaKeys = takes.map((t,i) => i + ':' + (t?.id ?? ''));
  const ready = takes.length === 2 && takes.every((t,i) => t && media[mediaKeys[i]] === 'ready');
  function choose(index: number, plan: string, take?: string) {
    setStatus('');
    setInputs(prev => index === 0 ? [{plan, take}, prev[1]] : [prev[0], {plan, take}]);
  }
  function align(mode: 'cut'|'middle') {
    if (!ready) return;
    try {
      refs.forEach((ref, i) => {
        const video = ref.current;
        if (!video) return;
        video.pause();
        video.currentTime = comparisonTime(video.duration, mode === 'middle' ? 'middle' : i === 0 ? 'end' : 'start');
      });
      setStatus(mode === 'cut' ? 'Fin du premier plan · début du second.' : 'Milieu des deux prises.');
    } catch {
      setStatus('Impossible de positionner une vidéo. Essaie les commandes du lecteur.');
    }
  }
  return <section className="take-review d-continuity" aria-label="Test de continuité du personnage">
    <h3>Tester la continuité</h3>
    <p className="d-hint">Compare des prises de deux plans du même film. Le test n’ajoute rien au montage et ne relance aucun rendu.</p>
    {plans.length < 2 ? <p className="d-hint" role="status">Il faut au moins une prise terminée sur deux plans différents. Tu peux aussi rattacher un MP4 via Créations.</p> : <>
      <div className="take-review-grid">
        {cards.map((p, i) => {
          if (!p) return null;
          const slot = i === 0 ? 'A' : 'B';
          const take = takes[i];
          const mediaKey = mediaKeys[i];
          return <article className="take-review-card" key={slot}>
            <label className="d-field"><span>Plan {slot}</span><select value={p.shot.id} onChange={e => choose(i, e.target.value)}>{choices[i].map(o=><option key={o.shot.id} value={o.shot.id}>{o.label}</option>)}</select></label>
            {take && <>
              <label className="d-field"><span>Prise {slot}</span><select value={take.id} onChange={e=>choose(i, p.shot.id, e.target.value)}>{p.shot.takes.filter(t=>t.phase === 'completed').map(t=><option key={t.id} value={t.id}>{takeLabel(p.shot,t.id)}{t.id === p.shot.approvedTake ? ' · validée' : ''}{t.modelLabel ? ' · '+t.modelLabel : ''}</option>)}</select></label>
              <video key={take.id} ref={refs[i]} aria-label={'Lecture du plan '+slot} controls playsInline preload="metadata" src={archiveUrl(take.id)}
                onLoadStart={()=>setMedia(m=>({...m,[mediaKey]:'loading'}))}
                onLoadedMetadata={e=>{const duration=e.currentTarget.duration; setMedia(m=>({...m,[mediaKey]: Number.isFinite(duration) && duration>0 ? 'ready':'missing'}));}}
                onError={()=>setMedia(m=>({...m,[mediaKey]:'missing'}))}/>
              {media[mediaKey] === 'missing' && <p role="status">Ce MP4 n’est pas lisible dans les archives. Choisis une autre prise.</p>}
            </>}
          </article>;
        })}
      </div>
      <div className="take-review-action">
        <button type="button" className="primary" disabled={!ready} onClick={()=>align('cut')}>Voir le raccord</button>
        <button type="button" className="quiet" disabled={!ready} onClick={()=>align('middle')}>Voir le milieu des deux prises</button>
      </div>
      <p className="d-hint" role="status">{status}</p>
      <p className="d-hint">Compare d’abord les yeux, le nez et le menton, puis la tenue et la direction du regard. Le choix de la bonne prise reste le tien.</p>
    </>}
  </section>;
}
