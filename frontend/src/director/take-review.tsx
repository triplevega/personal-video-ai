import { useState } from 'react';
import { archiveUrl, takeLabel } from './project';
import type { Shot, Take } from './project';

const engineNames={wangp:'WanGP · LTX-2.5',wan:'Wan',wan_rapid:'Wan Rapid',kandinsky:'Kandinsky',runway:'Runway',archive:'Archive locale'};

function ReviewCard({slot,shot,takeId,options,onChange,onApprove}:{slot:string;shot:Shot;takeId:string;options:Take[];onChange:(id:string)=>void;onApprove:(id:string)=>void}){
  const [status,setStatus]=useState<{id:string;result:'ready'|'missing'}>();
  const media=status?.id===takeId?status.result:'loading';
  const take=options.find(t=>t.id===takeId);
  const approved=shot.approvedTake===take?.id;
  return <article className="take-review-card">
    <label className="d-field"><span>Version {slot}</span><select value={takeId} onChange={event=>onChange(event.target.value)} aria-label={'Version '+slot}>
      {!options.length&&<option value="">Aucune prise</option>}
      {options.map(t=><option key={t.id} value={t.id}>{takeLabel(shot,t.id)} · {t.modelLabel||engineNames[t.engine]}</option>)}
    </select></label>
    {take&&<><video key={take.id} src={archiveUrl(take.id)} controls playsInline preload="metadata" aria-label={'Lecteur version '+slot}
      onLoadedMetadata={()=>setStatus({id:take.id,result:'ready'})} onError={()=>setStatus({id:take.id,result:'missing'})}/>
      {media==='missing'&&<p role="status">Le MP4 de cette prise n’est plus lisible dans les archives.</p>}
      <button type="button" aria-pressed={approved} disabled={approved||media!=='ready'} onClick={()=>onApprove(take.id)}>{approved?'Prise validée':'Valider la version '+slot}</button>
      {take.prompt&&<details className="d-prompt"><summary>Consigne utilisée</summary><pre>{take.prompt}</pre></details>}
    </>}
  </article>;
}
export function TakeReview({shot,onApprove,onSend}:{shot:Shot;onApprove:(id:string)=>void;onSend:()=>void}){
  const complete=shot.takes.filter(t=>t.phase==='completed');
  const [a,setA]=useState('');
  const [b,setB]=useState('');
  const aId=complete.find(t=>t.id===a)?.id||complete[0]?.id||'';
  const bOptions=complete.filter(t=>t.id!==aId);
  const bId=bOptions.find(t=>t.id===b)?.id||bOptions[0]?.id||'';
  const approved=complete.find(t=>t.id===shot.approvedTake);
  return <section className="take-review" aria-label="Comparer les prises">
    <h3>Comparer les prises</h3>
    {!complete.length?<p className="d-hint">Génère un rendu ou rattache un MP4 depuis Créations pour commencer.</p>:<>
      <p className="d-hint">{complete.length===1?'Une seule prise pour le moment. Tu peux déjà la valider.':'Arrête les deux vidéos sur le même geste pour comparer le visage, le mouvement et le décor.'}</p>
      <div className="take-review-grid">
        <ReviewCard slot="A" shot={shot} takeId={aId} options={complete} onChange={setA} onApprove={onApprove}/>
        {!!bId&&<ReviewCard slot="B" shot={shot} takeId={bId} options={bOptions} onChange={setB} onApprove={onApprove}/>}
      </div>
      <div className="take-review-action">
        <span role="status">{approved?takeLabel(shot,approved.id)+' validée':'Aucune prise validée'}</span>
        <button type="button" className="primary" disabled={!approved} onClick={onSend}>Ajouter au montage</button>
      </div>
    </>}
  </section>;
}
