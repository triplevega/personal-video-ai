import config from '../../config/kandinsky-render.json';
import { Icon } from './icons';

export type KandinskySettings = {
  quality: keyof typeof config.profiles;
  videoFormat: 'landscape'|'portrait'|'square';
  duration: 2|3|5;
  withAudio: boolean;
  audioPrompt: string;
  seed: string;
};

export const defaultKandinsky: KandinskySettings = {
  quality:'detailed',videoFormat:'landscape',duration:5,withAudio:true,audioPrompt:'',seed:'',
};
export const kandinskyProfiles = config.profiles;
export function kandinskyResolution(quality: KandinskySettings['quality'], format: KandinskySettings['videoFormat']) {
  return config.profiles[quality].sizes[format].join(' × ');
}

export function KandinskyControls({value,onChange,disabled}:{
  value:KandinskySettings; onChange:(part:Partial<KandinskySettings>)=>void; disabled:boolean;
}) {
  const size=kandinskyResolution(value.quality,value.videoFormat);
  return <>
    <div className="select-grid">
      <div className="field"><label htmlFor="kandinsky-quality">Qualité de rendu</label>
        <div className="select-wrap"><select id="kandinsky-quality" value={value.quality} disabled={disabled}
          onChange={event=>onChange({quality:event.target.value as KandinskySettings['quality']})}>
          {Object.entries(config.profiles).map(([id,p])=><option key={id} value={id}>{p.label}</option>)}
        </select><Icon name="chevron" size={14}/></div>
      </div>
      <div className="field"><label htmlFor="kandinsky-format">Format</label>
        <div className="select-wrap"><select id="kandinsky-format" value={value.videoFormat} disabled={disabled}
          onChange={event=>onChange({videoFormat:event.target.value as KandinskySettings['videoFormat']})}>
          <option value="landscape">Paysage</option><option value="portrait">Portrait</option><option value="square">Carré</option>
        </select><Icon name="chevron" size={14}/></div>
      </div>
    </div>
    <div className="select-grid">
      <div className="field"><label htmlFor="kandinsky-duration">Durée</label>
        <div className="select-wrap"><select id="kandinsky-duration" value={value.duration} disabled={disabled}
          onChange={event=>onChange({duration:Number(event.target.value) as KandinskySettings['duration']})}>
          {[2,3,5].map(duration=><option key={duration} value={duration}>≈ {duration} s</option>)}
        </select><Icon name="chevron" size={14}/></div>
      </div>
      <div className="field"><label htmlFor="kandinsky-seed">Graine <span className="optional">Facultatif</span></label>
        <input id="kandinsky-seed" type="number" min={0} max={4294967295} step={1} placeholder="Aléatoire"
          value={value.seed} disabled={disabled} onChange={event=>onChange({seed:event.target.value})} />
      </div>
    </div>
    <p className="field-note">Réutilise la même graine pour comparer deux réglages avec le même point de départ aléatoire.</p>
    <label className="minimax-check"><input id="kandinsky-sound" type="checkbox" checked={value.withAudio} disabled={disabled}
      onChange={event=>onChange({withAudio:event.target.checked})}/> Inclure le son généré</label>
    {value.withAudio&&<div className="field">
      <label htmlFor="kandinsky-audio">Ambiance sonore <span className="optional">Facultatif</span></label>
      <textarea id="kandinsky-audio" value={value.audioPrompt} disabled={disabled}
        onChange={event=>onChange({audioPrompt:event.target.value})} maxLength={500}
        rows={2} placeholder="Bourdonnement des néons, pas de musique." />
    </div>}
    <div className="render-summary" aria-live="polite">
      <div><Icon name={value.videoFormat} size={15}/><strong>{size} px</strong></div>
      <span>≈ {value.duration} s · {config.fps} i/s · {value.withAudio?'avec son':'sans son'}</span>
    </div>
    {value.quality==='maximum'&&<p className="field-note caution">La HD peut manquer de mémoire. Essaie d’abord 2 s, ou reviens à Rapide.</p>}
    <p className="field-note"><a href="https://github.com/T8mars/Comfyui-Kandinsky-T8#install" target="_blank" rel="noreferrer">Prérequis Kandinsky T8</a> · aucun téléchargement automatique. Le VAE HunyuanVideo reste requis, même sans son. <a href="https://github.com/Tencent-Hunyuan/HunyuanVideo/blob/main/LICENSE.txt" target="_blank" rel="noreferrer">Licence du VAE</a> : UE exclue. Le décodeur audio fourni est non commercial.</p>
  </>;
}
