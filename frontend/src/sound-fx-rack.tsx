import {normalizeFx,fxPresets,limits,defaultFx,fxTail,type TrackFX,type NumericFX,type Modulation} from './sound-fx-model';
import {loadGroove} from './groove-model';
function Control({label,k,fx,change,unit='',percent=false,step=1}:{label:string;k:NumericFX;fx:TrackFX;change:(fields:Partial<TrackFX>)=>void;unit?:string;percent?:boolean;step?:number}){
 const [lo,hi]=limits[k],factor=percent?100:1,value=Number((fx[k]*factor).toFixed(2));
 return <label className="fx-field">{label}<input aria-label={label} type="range" min={lo*factor} max={hi*factor} step={step} value={value} onChange={e=>change({[k]:+e.target.value/factor})}/><output>{value}{percent?' %':unit?' '+unit:''}</output><input aria-label={label+' valeur'} type="number" min={lo*factor} max={hi*factor} step={step} value={value} onChange={e=>{if(e.target.value!=='')change({[k]:+e.target.value/factor})}}/></label>
}
export function SoundFxRack({value,onChange,busy}:{value:TrackFX|undefined;onChange:(fx:TrackFX|undefined)=>void;busy:boolean}){
 const fx=normalizeFx(value);const bpm=loadGroove().bpm;
 function change(fields:Partial<TrackFX>){onChange(normalizeFx({...fx,...fields}))}
 function apply(name:string){onChange(normalizeFx({...defaultFx,...fxPresets[name]}))}
 const percent=(label:string,k:NumericFX)=><Control key={k} label={label} k={k} fx={fx} change={change} percent/>;
 const numeric=(label:string,k:NumericFX,unit='',step=1)=><Control key={k} label={label} k={k} fx={fx} change={change} unit={unit} step={step}/>;
 return <div className="fx-rack">
  <div className="sound-actions"><strong>Rack d’effets de la piste</strong><label><input type="checkbox" checked={fx.enabled} disabled={busy} onChange={e=>change({enabled:e.target.checked})}/> Activer les effets</label><button className="quiet" disabled={busy} onClick={()=>onChange(undefined)}>Rack neutre</button></div>
  <div className="sound-actions fx-presets"><small>Préréglages originaux :</small>{Object.keys(fxPresets).map(n=><button className="quiet" disabled={busy} key={n} onClick={()=>apply(n)}>{n}</button>)}</div>
  <fieldset className="fx-grid" disabled={busy||!fx.enabled}>
   <section className="fx-card"><h4>Égaliseur 3 bandes</h4><p>Façonner la basse, la présence et les aigus.</p>{numeric('Graves · 100 Hz','low_db','dB',.5)}{numeric('Médiums · 1 kHz','mid_db','dB',.5)}{numeric('Aigus · 6 kHz','high_db','dB',.5)}</section>
   <section className="fx-card"><h4>Saturation & grain numérique</h4><p>Épaissir une Reese ou salir un signal.</p>{percent('Saturation','drive')}{percent('Bitcrusher','crush')}{numeric('Résolution','bits','bits')}{numeric('Sous-échantillonnage','downsample','×')}</section>
   <section className="fx-card"><h4>Compresseur</h4><p>Contrôler les transitoires d'un break et renforcer son impact.</p>{percent('Quantité','compress')}{numeric('Seuil','comp_threshold','dB',.5)}{numeric('Ratio','comp_ratio',':1',.5)}{numeric('Attaque','comp_attack','ms',.5)}{numeric('Relâchement','comp_release','ms',5)}</section>
   <section className="fx-card"><h4>Modulation</h4><p>Créer de la largeur ou un mouvement métallique.</p><label>Effet <select aria-label="Effet de modulation" value={fx.modulation} onChange={e=>change({modulation:e.target.value as Modulation})}><option value="none">Aucun</option><option value="chorus">Chorus</option><option value="flanger">Flanger</option><option value="phaser">Phaser</option></select></label>{percent('Intensité de modulation','mod_amount')}{numeric('Vitesse modulation','mod_rate','Hz',.05)}</section>
   <section className="fx-card"><h4>Delay rythmique</h4><p>Quatre échos décroissants au maximum.</p>{percent('Quantité de delay','delay_mix')}{numeric('Temps du delay','delay_ms','ms')}{percent('Feedback','feedback')}<div className="sound-actions fx-sync"><small>Adapter au tempo actuel · {bpm} BPM</small>{[[1,'Noire'],[.5,'Croche'],[.75,'Croche pointée'],[.25,'Double croche']].map(([ratio,label])=><button className="quiet" type="button" key={label} onClick={()=>change({delay_ms:Math.round(60000/bpm*Number(ratio))})}>{label}</button>)}</div></section>
  </fieldset>
  <p className="sound-hint">Queue des effets estimée : {fxTail(fx).toFixed(2)} s (en plus de la réverbération). Le rack est non destructif ; recalcule le mix WAV pour entendre les changements. Désactive-le pour comparer.</p>
 </div>
}
