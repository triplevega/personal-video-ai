import {episodeTitle} from './episode';
import type {Film,Scene,Shot} from './project';

const tc=(v:number)=>String(Math.floor(v/60)).padStart(2,'0')+':'+String(v%60).padStart(2,'0');
export function EpisodePanel({film,shot,onPlan,onImage,onRender,onTakes}:{film:Film;shot:Shot;onPlan:(s:Scene,p:Shot)=>void;onImage:()=>void;onRender:()=>void;onTakes:()=>void}){
  let time=0,count=0;
  const scenes=film.scenes.map(s=>({s,cells:s.shots.map(p=>{
    const start=time;time+=p.holdSeconds??p.seconds; count+=1;
    return {p,start,end:time,index:count};
  })}));
  const status=(p:Shot)=>p.blackFrame?'Noir · au montage':p.takes.some(t=>t.id===p.approvedTake&&t.phase==='completed')?'Prise validée':
    p.takes.some(t=>t.phase==='completed')?'Prise à vérifier':p.takes.some(t=>['queued','running','stopping'].includes(t.phase))?'Rendu en cours':
    p.start?'Image de départ prête':'Image à préparer';
  return <section className="story-grid-view episode-panel" aria-label="Plans de La première respiration">
    <div className="story-grid-heading"><div><p className="d-kicker">ÉPISODE · PLAN DE TOURNAGE</p><h3>{episodeTitle}</h3></div><strong>{count} plans · {tc(time)}</strong></div>
    <p className="d-hint">Sélectionne un plan. Prépare son image, rends une prise puis valide-la. Les durées ci-dessous sont celles du montage, pas celles du rendu IA.</p>
    {scenes.map(({s,cells})=><section className="ep-scene" key={s.id}><h4>{s.title}</h4>
      <p className="d-hint">{s.intent}</p>
      <div className="ep-shots">{cells.map(({p,start,end,index})=><button type="button" className="ep-shot" aria-pressed={p.id===shot.id} key={p.id} onClick={()=>onPlan(s,p)}>
        <span className="d-kicker">P{String(index).padStart(2,'0')} · {tc(start)}–{tc(end)}</span><strong>{p.title}</strong><small>{status(p)}</small>
      </button>)}</div>
    </section>)}
    <article className="ep-brief" aria-label="Fiche du plan sélectionné">
      <h4>{shot.title}</h4>
      <p><strong>Cadrage :</strong> {shot.framing}, {shot.lens} mm, {shot.move.toLowerCase()}.</p>
      <p><strong>Son :</strong> {shot.soundCue||'À définir dans Storyboard.'}</p>
      {shot.blackFrame?<p>Ajoute le noir dans le montage final. Ce plan n’a pas besoin de rendu.</p>:<>
        <div className="d-row"><button type="button" onClick={onImage}>{shot.keyCue?'Préparer l’image clé':'Ouvrir Images clés'}</button>
          <button type="button" onClick={onRender}>Préparer le rendu</button>
          <button type="button" onClick={onTakes}>Voir les prises</button></div>
        {shot.keyCue&&<details className="d-prompt"><summary>Description de départ pour l’image</summary><pre>{shot.keyCue}</pre></details>}
      </>}
    </article>
  </section>;
}
