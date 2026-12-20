import {useEffect,useState} from 'react';
import {json} from './engine';
import type {Shot} from './project';

const widths={fast:{landscape:'480 × 272',portrait:'272 × 480',square:'384 × 384'},
 detailed:{landscape:'832 × 480',portrait:'480 × 832',square:'576 × 576'}} as const;
type Check={variant:string;message:string;ready:boolean};
export function WanRapidControls({shot,change}:{shot:Shot;change:(patch:Partial<Shot>)=>void}){
  const variant=shot.rapidVariant??'q3';
  const [check,setCheck]=useState<Check|null>(null);
  const [revision,setRevision]=useState(0);
  useEffect(()=>{
    if(!revision)return;
    const c=new AbortController();
    setCheck(null);
    void json<{ready:boolean;missing:string[]}>('/api/wan-rapid/status?variant='+variant,{signal:c.signal})
      .then(s=>{if(!c.signal.aborted)setCheck({variant,ready:s.ready,message:s.ready?'Modèle et composants détectés dans ComfyUI.':'À installer : '+s.missing.join(', ')});})
      .catch(e=>{if(!c.signal.aborted)setCheck({variant,ready:false,message:e instanceof Error?e.message:'ComfyUI est indisponible.'});});
    return ()=>c.abort();
  },[variant,revision]);
  return <section className="d-element" aria-label="Wan Rapid local">
    <label className="d-field"><span>Modèle Wan Rapid v10</span><select value={variant} onChange={e=>change({rapidVariant:e.target.value==='q4'?'q4':'q3'})}>
      <option value="q3">Q3_K · 8,09 Go · conseillé</option><option value="q4">Q4_K · 10,8 Go · plus lourd</option>
    </select></label>
    <p className="d-hint">{widths[shot.quality==='detailed'?'detailed':'fast'][shot.format]} px · MP4 muet · 4 étapes</p>
    {!shot.start&&<p className="d-hint">Ajoute d’abord une image dans Images clés → Image de départ.</p>}
    <label className="d-field"><span>Graine Wan Rapid (facultative)</span><input inputMode="numeric" maxLength={10} value={shot.rapidSeed??''}
      onChange={e=>{if(/^\d{0,10}$/.test(e.target.value))change({rapidSeed:e.target.value});}}/></label>
    <button type="button" onClick={()=>setRevision(i=>i+1)}>Vérifier l’installation</button>
    {check?.variant===variant&&<p className="d-hint" role="status">{check.message}</p>}
    <details className="d-prompt"><summary>Fichiers et installation</summary>
      <p className="d-hint">Utilise un seul GGUF à la fois. Les versions Q3 et Q4 sont le même modèle, avec une précision différente.</p>
      <p><a className="d-link" href="https://github.com/city96/ComfyUI-GGUF" target="_blank" rel="noreferrer">Extension ComfyUI-GGUF</a></p>
      <p><a className="d-link" href="https://huggingface.co/befox/WAN2.2-14B-Rapid-AllInOne-GGUF/tree/main/v10" target="_blank" rel="noreferrer">GGUF I2V v10 NSFW</a> → models/unet</p>
      <p><a className="d-link" href="https://huggingface.co/Comfy-Org/Wan-2.2/tree/main/split_files" target="_blank" rel="noreferrer">Encodeur UMT5 et VAE Wan 2.1</a></p>
      <p className="d-hint">Redémarre ComfyUI après installation. Pas de service cloud, pas d’audio ni d’image de fin dans ce mode.</p>
    </details>
  </section>;
}
