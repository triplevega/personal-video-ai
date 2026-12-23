import {adsrPresets,normalizeAdsr,envelopeDuration,envelopePoints,ADSR_LIMITS,type Adsr,type Shape} from './adsr-model';
import type {GrooveVoice} from './groove-model';
function Control({label,field,shape,change}:{label:string;field:keyof typeof ADSR_LIMITS;shape:Adsr;change:(fields:Partial<Adsr>)=>void}){
 const [lo,hi]=ADSR_LIMITS[field],percent=field==='sustain';
 const shown=percent?Math.round(shape[field]*100):Number(shape[field].toFixed(3));
 return <label className="adsr-control">{label}<input type="range" min={lo} max={hi} step={percent?.01:.005} value={shape[field]} onChange={e=>change({[field]:+e.target.value})}/><output>{shown}{percent?' %':' s'}</output><input aria-label={label+' valeur'} type="number" min={percent?lo*100:lo} max={percent?hi*100:hi} step={percent?1:.005} value={shown} onChange={e=>{if(e.target.value!=='')change({[field]:Math.max(lo,Math.min(hi,+e.target.value/(percent?100:1)))})}}/></label>
}
export function AdsrEditor({voice,onChange,keepTail,onTail}:{voice:GrooveVoice;onChange:(shape:Adsr)=>void;keepTail:boolean;onTail:(value:boolean)=>void}){
 const shape=normalizeAdsr(voice.adsr,voice.kind),total=envelopeDuration(shape);
 const points=envelopePoints(shape),x=(t:number)=>36+t/total*420,y=(v:number)=>116-v*94;
 const poly=points.map(([t,v])=>[x(t),y(v)].join(',')).join(' ');
 function change(fields:Partial<Adsr>){onChange(normalizeAdsr({...shape,...fields},voice.kind));}
 function apply(p:Shape){onChange({enabled:true,...adsrPresets[p]})}
 return <div className="adsr-panel">
  <div className="sound-actions adsr-heading"><strong>Enveloppe de volume · {voice.title}</strong><label><input type="checkbox" checked={shape.enabled} onChange={e=>change({enabled:e.target.checked})}/> ADSR avancée</label>{shape.enabled&&<><button className="quiet" onClick={()=>apply('nappe')}>Nappe</button><button className="quiet" onClick={()=>apply('impact')}>Impact</button><button className="quiet" onClick={()=>apply('pluck')}>Pincé</button><button className="quiet" onClick={()=>apply('swell')}>Montée lente</button></>}</div>
  {shape.enabled?<><div className="adsr-layout">
    <div className="adsr-graph"><svg viewBox="0 0 480 156" role="img" aria-label="Courbe ADSR : attaque, décroissance, maintien, relâchement">
      {[0,.25,.5,.75,1].map(v=><g key={v}><line x1={36} x2={456} y1={y(v)} y2={y(v)} stroke="#29424d" strokeWidth="1"/><text x={31} y={y(v)+4} textAnchor="end" fill="#9db7c2" fontSize="10">{Math.round(v*100)}%</text></g>)}
      <polygon points={poly+' '+x(total)+','+y(0)} fill="#70cead" fillOpacity=".14"/>
      <polyline points={poly} fill="none" stroke="#90ecd0" strokeWidth="3" strokeLinejoin="round"/>
      {points.slice(1,4).map(([t,v],i)=><g key={i}><line x1={x(t)} x2={x(t)} y1={13} y2={116} strokeDasharray="3 4" stroke="#577884"/><circle cx={x(t)} cy={y(v)} r="4" fill="#f3bb76"/></g>)}
      {[[0,shape.attack,'A'],[shape.attack,shape.attack+shape.decay,'D'],[shape.attack+shape.decay,shape.attack+shape.decay+shape.hold,'S'],[shape.attack+shape.decay+shape.hold,total,'R']].map(([a,b,label])=>(Number(b)-Number(a))/total>.04?<text key={label} x={x((Number(a)+Number(b))/2)} y={138} textAnchor="middle" fill="#b9d1da" fontSize="12" fontWeight="bold">{label}</text>:null)}
      <text x="36" y="152" fill="#9db7c2" fontSize="10">0 s</text><text x="456" y="152" fill="#9db7c2" fontSize="10" textAnchor="end">{total.toFixed(2)} s</text>
    </svg><p className="sound-hint">A : montée · D : baisse après le pic · S : niveau tenu · R : extinction.</p></div>
    <div className="adsr-controls"><Control label="Attaque (A)" field="attack" shape={shape} change={change}/><Control label="Décroissance (D)" field="decay" shape={shape} change={change}/><Control label="Maintien (S)" field="sustain" shape={shape} change={change}/><Control label="Durée du maintien" field="hold" shape={shape} change={change}/><Control label="Relâchement (R)" field="release" shape={shape} change={change}/></div>
  </div><div className="sound-actions"><label><input type="checkbox" checked={keepTail} onChange={e=>onTail(e.target.checked)}/> Conserver la fin des notes après la boucle</label><small>Durée d’une note : {total.toFixed(2)} s. L’enveloppe se déclenche à chaque note et suit ces durées, y compris au pad MIDI. Prépare de nouveau l’écoute après chaque modification.</small></div></>:<p className="sound-hint">Mode simple : le réglage Enveloppe (s) reste identique aux versions précédentes. Active l’ADSR pour préciser chaque phase.</p>}
 </div>
}
