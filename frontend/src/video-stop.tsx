import { useState } from 'react';
import { Icon } from './icons';

export function VideoStopButton({jobId,onRefresh}: {jobId:string;onRefresh:()=>void}) {
  const [pending,setPending]=useState(false);
  const [notice,setNotice]=useState('');
  async function stop() {
    if(pending) return;
    setPending(true);
    setNotice('');
    try {
      const response=await fetch(`/api/jobs/${encodeURIComponent(jobId)}/cancel`,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
      const data=await response.json();
      if(!response.ok) {
        setNotice(typeof data.detail==='string' ? data.detail : 'Impossible de confirmer l’arrêt.');
        return;
      }
      onRefresh();
    } catch {setNotice('Impossible de confirmer l’arrêt. Réessaie si le plan est toujours en cours.');}
    finally {setPending(false);}
  }
  return <div>
    <button className="quiet" type="button" disabled={pending} onClick={()=>void stop()}>
      <Icon name="close" size={15}/>{pending ? 'Demande d’arrêt…' : 'Arrêter le plan'}
    </button>
    {notice&&<p role="status">{notice}</p>}
  </div>;
}
