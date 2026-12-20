import { useState } from 'react';
import { Icon } from '../icons';
import { Picture } from './panels';
import type { Film, Scene, Shot } from './project';
export function Storyboard({film,shot,onPlan,onEdit}:{film:Film;shot:Shot;onPlan:(s:Scene,p:Shot)=>void;onEdit:(patch:Partial<Shot>)=>void}){
  let time=0;
  const cells=film.scenes.flatMap((s,si)=>s.shots.map((p,pi)=>{
    const start=time;time+=p.holdSeconds??p.seconds;
    return {s,p,si,pi,start,end:time};
  }));
  const [field,setField]=useState(String(shot.holdSeconds??shot.seconds));
  const tc=(v:number)=>String(Math.floor(v/60)).padStart(2,'0')+':'+String(v%60).padStart(2,'0');
  return <section className="story-grid-view" aria-label="Storyboard du film">
    <div className="story-grid-heading"><div><p className="d-kicker">DÉCOUPAGE DU FILM</p><h3>Storyboard</h3></div><strong>{cells.length} plans · {tc(time)}</strong></div>
    <div className="story-grid">{cells.map(({s,p,si,pi,start,end})=><button type="button" className="story-cell" key={p.id} aria-pressed={p.id===shot.id} onClick={()=>onPlan(s,p)}>
      <div className="story-picture">{p.blackFrame?<span>NOIR</span>:<Picture file={film.assets.find(a=>a.id===p.start)?.image} sample={p.sample}/>}</div>
      <span className="d-kicker">S{si+1} · P{pi+1} / {tc(start)}–{tc(end)}</span><strong>{p.title}</strong>
      {p.soundCue&&<span className="story-sound"><Icon name="play" size={12}/>{p.soundCue}</span>}
    </button>)}</div>
    <div className="d-fields story-fields">
      <label className="d-field"><span>Temps prévu à l’écran (s)</span><input type="number" min="1" max="60" value={field}
        onChange={event=>setField(event.target.value)} onBlur={()=>{const seconds=Math.min(60,Math.max(1,Math.round(Number(field)||shot.seconds)));setField(String(seconds));onEdit({holdSeconds:seconds});}}/></label>
      <label className="d-field"><span>Repère sonore</span><input value={shot.soundCue??''} maxLength={200} onChange={e=>onEdit({soundCue:e.target.value})}/></label>
    </div>
    <p className="d-hint">Ces durées servent à préparer le montage. Elles ne changent pas les secondes demandées à Kandinsky.</p>
  </section>;
}
