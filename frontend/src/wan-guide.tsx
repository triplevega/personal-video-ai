import { useRef, useState } from 'react';
import { Icon } from './icons';
import './wan-guide.css';

type Mode = 'text' | 'image';
type GuideProps = {
  open: boolean; onToggle: () => void;
  prompt: string; imageName?: string; formatLabel: string; resolution: string; presetReady: boolean;
  canRun: boolean; sending: boolean; notice: string; activeJob: string; phase: string; phaseMessage?: string; videoUrl?: string;
  onPickImage: () => void; onRemoveImage: () => void; onPreset: () => void; onPrompt: (text: string) => void; onEditPrompt: () => void;
  onGenerate: () => Promise<string | undefined>; onOpenJob: (id: string) => void;
};
const steps = ['Point de départ', 'Réglages', 'Description', 'Rendu et MP4'];
const examples: Record<Mode, string> = {
  text: 'Plan large fixe. Sur une jetée dans la brume, Nori avance lentement vers la droite. Nori porte un ciré jaune et des bottes rouges, et tient une lanterne bleue allumée.',
  image: 'Caméra fixe. Nori lève lentement sa lanterne bleue. Sa lumière chaude éclaire légèrement la brume. Garde le ciré jaune, les bottes rouges et le décor du dessin.',
};

export function WanGuide(props: GuideProps) {
  const [step, setStep] = useState(0);
  const [mode, setMode] = useState<Mode>('text');
  const [job, setJob] = useState('');
  const [working, setWorking] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const current = job !== '' && job === props.activeJob;
  const actualImage = Boolean(props.imageName);
  const matchesMode = mode === 'image' ? actualImage : !actualImage;
  const ready = current && props.phase === 'ready' && props.videoUrl;

  function go(next: number) {
    setStep(next);
    requestAnimationFrame(() => title.current?.focus());
  }

  async function render() {
    if (working || !props.canRun || !matchesMode || !props.presetReady) return;
    setWorking(true);
    try {
      const id = await props.onGenerate();
      if (id) { setJob(id); go(3); }
    } finally { setWorking(false); }
  }

  return <section className="panel wan-guide" aria-labelledby="wan-guide-name">
    <div className="panel-head wan-guide-head">
      <div className="section-icon"><Icon name="spark" size={19}/></div>
      <div><h2 id="wan-guide-name">Création guidée · Wan 2.2 5B</h2><p>Ton premier plan, du dessin ou du texte jusqu’au MP4.</p></div>
      <button type="button" className={props.open ? 'quiet' : 'primary'} onClick={props.onToggle} aria-expanded={props.open} aria-controls="wan-tutorial">
        {props.open ? 'Fermer le tuto' : 'Ouvrir le tuto'}<Icon name={props.open ? 'close' : 'arrow'} size={15}/>
      </button>
    </div>
    <div id="wan-tutorial" hidden={!props.open}>
      <ol className="wan-steps" aria-label="Progression du tutoriel">
        {steps.map((label, index) => <li key={label} aria-current={index===step?'step':undefined}>
          <span>{index < step ? <Icon name="check" size={14}/> : index+1}</span><strong>{label}</strong>
        </li>)}
      </ol>
      <div className="wan-guide-body">
        <h3 ref={title} tabIndex={-1}>{steps[step]}</h3>
        {step === 0 && <>
          <p>Wan 2.2 5B peut inventer une scène à partir d’un texte ou animer une image que tu lui donnes.</p>
          <fieldset className="field wan-choice"><legend className="visually-hidden">Comment veux-tu commencer ?</legend><div className="segments">
            <label className="segment"><input type="radio" name="wan-mode" checked={mode==='text'} onChange={()=>setMode('text')}/><span><Icon name="video" size={16}/> À partir d’un texte</span></label>
            <label className="segment"><input type="radio" name="wan-mode" checked={mode==='image'} onChange={()=>setMode('image')}/><span><Icon name="image" size={16}/> Avec un dessin</span></label>
          </div></fieldset>
          <p className="wan-hint">Tu débutes ? Essaie d’abord le texte seul. Pour garder le même personnage, utilise ton dessin comme image de départ.</p>
        </>}
        {step === 1 && <>
          <p>Pour un essai, commence en <b>Rapide</b> sur environ <b>2 secondes</b>. Pour l’exemple de Nori, choisis Paysage si ton dessin est horizontal.</p>
          <div className="wan-inline">
            <button type="button" className="quiet" onClick={props.onPreset}><Icon name={props.presetReady?'check':'tune'} size={16}/>{props.presetReady?'Réglages Rapide appliqués':'Appliquer Rapide · 2 secondes'}</button>
            {mode==='image' && <button type="button" className="quiet" onClick={props.onPickImage}><Icon name="image" size={16}/>{props.imageName?'Changer le dessin':'Choisir mon dessin'}</button>}
            {mode==='text' && actualImage && <button type="button" className="quiet" onClick={props.onRemoveImage}><Icon name="close" size={15}/> Retirer l’image pour passer au texte seul</button>}
          </div>
          <p className="wan-hint">Format actuel : <b>{props.formatLabel}</b> · {props.resolution} px.{mode==='image' && (props.imageName ? ` Image : ${props.imageName}` : ' Ajoute un PNG, JPEG ou WebP de 10 Mo maximum.')}</p>
          {mode==='text' && actualImage && <p className="wan-warning">Ton dessin est encore chargé. Tu peux le retirer ou revenir à l’étape 1 et choisir Avec un dessin.</p>}
        </>}
        {step === 2 && <>
          <p>Décris <b>qui</b> est à l’écran et <b>ce qui bouge</b>. Un seul mouvement est plus facile à vérifier.</p>
          <div className="wan-example"><span>EXEMPLE · UNE LUMIÈRE DANS LA BRUME</span><p>{examples[mode]}</p></div>
          <div className="wan-inline">
            <button type="button" className="quiet" onClick={()=>props.onPrompt(examples[mode])}>{props.prompt===examples[mode]?'Exemple dans le formulaire':props.prompt.trim()?'Remplacer ma description par l’exemple':'Insérer l’exemple'}</button>
            <button type="button" className="quiet" onClick={props.onEditPrompt}>Écrire ma description</button>
          </div>
          {(!matchesMode || !props.presetReady) && <p className="wan-warning">Vérifie l’image de départ et les réglages Rapide · 2 secondes à l’étape précédente.</p>}
          {props.notice && <p className="wan-warning" role="status">{props.notice}</p>}
        </>}
        {step === 3 && <>
          {!current ? <><p>Sélectionne ton plan du tuto dans le moniteur pour reprendre le suivi.</p><button type="button" className="quiet" onClick={()=>props.onOpenJob(job)}>Ouvrir le plan du tuto</button></>
            : ready ? <><p><b>Ton MP4 est sauvegardé.</b> Regarde si le geste se comprend et si le personnage reste reconnaissable.</p>
              <a className="quiet download" href={props.videoUrl} download={`personal-video-ai-${job}.mp4`}><Icon name="download" size={16}/> Télécharger mon MP4</a>
              <p className="wan-hint">Tu peux retrouver le clip dans la bibliothèque, même après avoir fermé ComfyUI.</p></>
            : props.phase==='cancelled' ? <p role="status">Plan arrêté. Tu peux modifier tes réglages puis relancer.</p>
            : props.phase==='stopping' ? <p role="status">Arrêt demandé à ComfyUI.</p>
            : props.phase==='error' ? <><p className="wan-warning" role="status">{props.phaseMessage || 'Le plan n’a pas pu être calculé.'}</p><p>Vérifie que ComfyUI tourne et que les poids Wan sont installés, puis réessaie.</p></>
            : <p role="status">{props.phaseMessage || (props.phase==='running' ? 'ComfyUI calcule ton plan. Garde sa fenêtre ouverte.' : 'Le plan est dans la file d’attente. Le bouton MP4 apparaîtra après la sauvegarde.')}</p>}
        </>}
      </div>
      <div className="wan-guide-actions">
        {step>0 ? <button className="quiet" type="button" disabled={working} onClick={()=>go(step-1)}>Retour</button> : <span/>}
        {step<2 && <button className="primary" type="button" disabled={step===1 && (!props.presetReady || !matchesMode)} onClick={()=>go(step+1)}>Continuer <Icon name="arrow" size={15}/></button>}
        {step===2 && <button className="primary" type="button" disabled={working || props.sending || !props.canRun || !props.presetReady || !matchesMode} onClick={()=>void render()}>{working?'Envoi…':'Générer le plan du tuto'} <Icon name="spark" size={16}/></button>}
        {step===3 && !!ready && <button className="quiet" type="button" onClick={()=>go(0)}>Créer un autre plan</button>}
      </div>
    </div>
  </section>;
}
