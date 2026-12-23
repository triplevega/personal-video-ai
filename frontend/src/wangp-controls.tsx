import {useEffect,useState} from 'react';
export type WanGPQuality='fast'|'detailed'|'maximum';
export type WanGPFormat='landscape'|'portrait'|'square';
export type WanGPDuration=2|3|5|8|10;
export type WanGPSettings={quality:WanGPQuality;videoFormat:WanGPFormat;duration:WanGPDuration;seed:string};
export const defaultWanGP:WanGPSettings={quality:'fast',videoFormat:'landscape',duration:3,seed:''};
export const wangpSizes={fast:{landscape:'832 × 448',portrait:'448 × 832',square:'640 × 640'},detailed:{landscape:'1024 × 576',portrait:'576 × 1024',square:'768 × 768'},maximum:{landscape:'1280 × 704',portrait:'704 × 1280',square:'960 × 960'}};
export function WanGPStatus(){
  const [detail,setDetail]=useState('Vérification de WanGP…');
  async function check(){try{const r=await fetch('/api/wangp/status'),d=await r.json();setDetail(d.ready?'WanGP MCP local détecté. LTX-2.5 Distilled disponible.':d.detail||'WanGP indisponible.');}catch{setDetail('WanGP indisponible. Lance WanGP Manager puis Start WanGP.');}}
  useEffect(()=>{void check()},[]);
  return <div><p className="field-note" role="status">{detail}</p><button className="quiet" type="button" onClick={()=>void check()}>Vérifier WanGP</button><p className="field-note">LTX-2.5 22B Distilled · 8 étapes · 24 i/s · son synchronisé. Garde WanGP ouvert (MCP port 8000). Pour rester hors ligne, utilise les modèles déjà téléchargés et le mode offline de WanGP.</p></div>
}
export function WanGPControls({value,onChange,disabled}:{value:WanGPSettings;onChange:(p:Partial<WanGPSettings>)=>void;disabled:boolean}){
 return <>
 <WanGPStatus/>
 <div className="select-grid">
 <label className="field">Qualité<select disabled={disabled} value={value.quality} onChange={e=>onChange({quality:e.target.value as WanGPQuality})}><option value="fast">480p · Essai</option><option value="detailed">576p · Détaillée</option><option value="maximum">704p · HD expérimental</option></select></label>
 <label className="field">Format<select disabled={disabled} value={value.videoFormat} onChange={e=>onChange({videoFormat:e.target.value as WanGPFormat})}><option value="landscape">Paysage</option><option value="portrait">Portrait</option><option value="square">Carré</option></select></label>
 <label className="field">Durée<select disabled={disabled} value={value.duration} onChange={e=>onChange({duration:Number(e.target.value) as WanGPDuration})}>{[2,3,5,8,10].map(s=><option key={s} value={s}>≈ {s} s</option>)}</select></label>
 <label className="field">Graine (facultative)<input type="number" min={0} max={4294967295} step={1} placeholder="Aléatoire" disabled={disabled} value={value.seed} onChange={e=>onChange({seed:e.target.value})}/></label>
 </div>
 <div className="render-summary">{wangpSizes[value.quality][value.videoFormat]} px · ≈ {value.duration} s · avec son</div>
 <p className="field-note">Commence par 480p et 3 secondes sur le ROG. Indique les sons ou dialogues dans la description du plan.</p>
 </>
}
