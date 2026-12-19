import { useEffect, useRef, useState } from 'react';
import { sendFrame } from './creation-bridge';
import { Icon } from './icons';
import { KandinskyTraining } from './kandinsky-training';
import type { TrainedKandinsky } from './kandinsky-training';
import { StoryCasting } from './story-casting-panel';
import './character.css';
import { RealisticCasting } from './realistic-casting';
import { CharacterFromPhotos } from './character-from-photos';
import { DesignFromDrawing } from './design-from-drawing';
import { readCharacter } from './character-concept';
import { readDraft, saveDraft } from './lora-draft';
import { completeCastingCaptions, readCaptionFiles, MAX_CAPTION_LENGTH } from './lora-captions';
import { formats, launchCommand, limits, makeTrainingZip, newDraft, profiles, projectError, projectSlug, templates } from './lora-project';
import type { Draft, Profile, Reference, Template } from './lora-project';
import './lora.css';

const steps = [
  { title: 'Modèle', description: 'Choisis ce que le LoRA doit apprendre.' },
  { title: 'Images', description: 'Ajoute les références visuelles.' },
  { title: 'Légendes', description: 'Vérifie les légendes proposées.' },
  { title: 'Entraînement', description: 'Choisis un profil et exporte le kit.' },
];

function ReferencePreview({ reference }: { reference: Reference }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const objectUrl = URL.createObjectURL(reference.file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [reference.file]);
  return url ? <img src={url} alt="" /> : <span className="ref-placeholder"><Icon name="image" /></span>;
}

export function LoRAWizard({ active, onStoryPortrait, onTrained }: { active: boolean; onStoryPortrait:(prompt:string)=>void; onTrained:(entry:TrainedKandinsky)=>void }) {
  const [step, setStep] = useState(1);
  const [castingSession,setCastingSession]=useState(0);
  const [draft, setDraft] = useState<Draft>(newDraft);
  const [hydrated, setHydrated] = useState(false);
  const [savingError, setSavingError] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [resetPending, setResetPending] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const captionFiles = useRef<HTMLInputElement>(null);
  const importingCaptions = useRef(false);
  const saveQueue = useRef(Promise.resolve());
  const template = templates[draft.template];
  const profile = profiles[draft.profile];

  useEffect(() => {
    if (!active || hydrated) return;
    let cancelled = false;
    void readDraft().then(saved => {
      if (!cancelled && saved) {
        const restored=saved.step===3?completeCastingCaptions(saved.draft.refs,saved.draft.castingCode):saved.draft.refs;
        setDraft({...saved.draft,refs:restored}); setStep(Math.min(4, Math.max(1, saved.step)));
      }
    }).catch(() => { if (!cancelled) setSavingError(true); })
      .finally(() => { if (!cancelled) setHydrated(true); });
    return () => { cancelled = true; };
  }, [active, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    const timer = window.setTimeout(() => {
      saveQueue.current = saveQueue.current.then(() => saveDraft({ draft, step }))
        .then(() => setSavingError(false), () => setSavingError(true));
    }, 260);
    return () => window.clearTimeout(timer);
  }, [draft, step, hydrated]);

  function update(patch: Partial<Draft>) {
    setError(''); setMessage('');
    setDraft(current => ({ ...current, ...patch }));
  }

  function go(next: number) {
    if(next===3) setDraft(current=>({...current, refs:completeCastingCaptions(current.refs,current.castingCode)}));
    setStep(next); setError(''); setMessage('');
    requestAnimationFrame(() => titleRef.current?.focus());
  }

  function appendDesign(batch: string, label: string, references: Reference[], origin:'drawing'|'photo'='drawing', joinManual=false) {
    if (draft.template !== 'character') return 'Choisis le modèle Personnage pour ajouter ces images.';
    const canJoin=origin==='photo'&&joinManual&&!draft.designBatch&&!draft.castingCode&&!draft.conceptCode;
    if (draft.refs.length && draft.designBatch !== batch&&!canJoin) {
      return origin==='photo'&&!draft.designBatch&&!draft.castingCode&&!draft.conceptCode
        ? 'Confirme que les photos déjà importées montrent le même personnage, ou crée un nouveau projet LoRA.'
        : 'Ce projet LoRA contient des images d’un autre jeu. Crée un nouveau projet LoRA avant de mélanger les références.';
    }
    const ids = new Set(draft.refs.map(ref => ref.id));
    const additions = references.filter(ref => !ids.has(ref.id));
    if (!additions.length) return 'Ces images sont déjà dans le LoRA.';
    const bytes = [...draft.refs, ...additions].reduce((size, ref) => size + ref.file.size, 0);
    if (draft.refs.length + additions.length > limits.count || bytes > limits.total ||
        additions.some(ref => !formats[ref.file.type] || ref.file.size > limits.file || !ref.file.size)) {
      return 'La sélection dépasse les limites du LoRA (40 images, 10 Mo par fichier, 96 Mo au total).';
    }
    const labelSlug = projectSlug(label);
    const validName = labelSlug && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(labelSlug);
    const updated: Draft = { ...draft, name: draft.name || (validName ? label.slice(0,70) : origin==='photo'?'Personnage depuis des photos':'Personnage depuis un dessin'),
      token: draft.token || (origin==='photo'?'photo_':'design_') + batch.replace(/-/g,'').slice(0,8),
      refs: [...draft.refs, ...additions], designBatch:batch, conceptCode:undefined, castingCode:undefined, castingMaster:undefined };
    setError('');setMessage('');setDraft(updated);
    saveQueue.current = saveQueue.current.then(() => saveDraft({draft: updated, step}))
      .then(() => setSavingError(false), () => setSavingError(true));
    return '';
  }

  function next() {
    const reason = projectError(draft, step);
    if (reason) { setError(reason); return; }
    if (step < 4) go(step + 1);
  }

  async function addFiles(files: FileList | null) {
    if (!files?.length || importing) return;
    setImporting(true); setError(''); setMessage('');
    const additions: Reference[] = [];
    const selected=Array.from(files);
    const texts=selected.filter(file=>/\.txt$/i.test(file.name));
    let total = draft.refs.reduce((size, ref) => size + ref.file.size, 0);
    const rejected: string[] = [];
    const key = (file: File) => JSON.stringify([file.name, file.size, file.lastModified]);
    const known = new Set(draft.refs.map(ref => key(ref.file)));
    try {
      for (const file of selected) {
        if (/\.txt$/i.test(file.name)) continue;
        if (known.has(key(file))) { rejected.push('doublon'); continue; }
        if (!formats[file.type] || !file.size || file.size > limits.file) { rejected.push('fichier non pris en charge ou trop lourd'); continue; }
        if (draft.refs.length + additions.length >= limits.count || total + file.size > limits.total) { rejected.push('limite du projet atteinte'); continue; }
        try {
          const image = await createImageBitmap(file);
          image.close();
          known.add(key(file));
          additions.push({ id: crypto.randomUUID(), file, caption: '' });
          total += file.size;
        } catch { rejected.push('image illisible'); }
      }
      const {patches,ignored}=await readCaptionFiles([...draft.refs,...additions],texts);
      if (additions.length || patches.size) setDraft(current => ({ ...current, refs: [...current.refs, ...additions].map(ref=>{
        const caption=patches.get(ref.id);
        return caption && !ref.caption.trim()?{...ref,caption,captionSource:'text'}:ref;
      }) }));
      if (rejected.length) setError(`${rejected.length} image(s) ignorée(s) : ${[...new Set(rejected)].join(', ')}.`);
      if (additions.length||texts.length) setMessage(`${additions.length} image(s) ajoutée(s).${texts.length?` ${patches.size} légende(s) associée(s), ${ignored} .txt ignoré(s).`:''}`);
    } finally { setImporting(false); }
  }

  async function importCaptionFiles(files: File[]) {
    if(!files.length || importing || importingCaptions.current) return;
    importingCaptions.current=true;
    setImporting(true);setError('');setMessage('');
    try {
      const {patches,ignored}=await readCaptionFiles(draft.refs,files);
      if(patches.size) {
        setDraft(current=>({...current,refs:current.refs.map(ref=>{
          const value=patches.get(ref.id);
          return value && !ref.caption.trim()?{...ref,caption:value,captionSource:'text'}:ref;
        })}));
      }
      setMessage(`${patches.size} légende(s) importée(s).${ignored?` ${ignored} fichier(s) ignoré(s) : pas d’image correspondante, doublon, fichier illisible ou légende déjà remplie.`:''}`);
    } finally {importingCaptions.current=false;setImporting(false);}
  }

  async function download() {
    if (exporting) return;
    setExporting(true); setError(''); setMessage('');
    try {
      const file = await makeTrainingZip(draft);
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${projectSlug(draft.name)}-kit-lora.zip`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setMessage('Kit préparé. Décompresse-le dans le dossier AI Toolkit, puis lance la commande ci-dessus.');
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Le ZIP n’a pas pu être préparé.'); }
    finally { setExporting(false); }
  }

  async function copyCommand() {
    try {
      await navigator.clipboard.writeText(launchCommand(draft.name));
      setMessage('Commande copiée.');
    } catch { setMessage('Tu peux sélectionner la commande et la copier manuellement.'); }
  }

  const bytes = draft.refs.reduce((size, ref) => size + ref.file.size, 0);
  const captioned = draft.refs.filter(ref => ref.caption.trim()).length;
  return <main className="studio lora-studio" id="lora-studio" tabIndex={-1} hidden={!active}>
    <div className="workspace-title lora-title"><div><p className="eyebrow"><span /> STUDIO LoRA</p><h1>Créer un LoRA</h1><p className="subtitle">Prépare un personnage récurrent ou une direction artistique pour Wan 2.2 5B.</p></div><span className="lora-local"><Icon name="drive" size={16}/> Préparation hors ligne</span></div>
    {!hydrated ? <p role="status">Ouverture du brouillon local…</p> : <div className="lora-workspace">
      <aside className="panel lora-rail" aria-label="Étapes du projet LoRA">
        <h2>Parcours guidé</h2>
        <ol>{steps.map((item, index) => <li key={item.title}>
          <button type="button" disabled={index + 1 >= step || importing || exporting} aria-current={index + 1 === step ? 'step' : undefined} onClick={() => go(index + 1)}>
            <span className="step-number">{index + 1 < step ? <Icon name="check" size={14} /> : `0${index + 1}`}</span><span><strong>{item.title}</strong><small>{item.description}</small></span>
          </button>
        </li>)}</ol>
        <p><Icon name="drive" size={15}/>{savingError ? 'Sauvegarde locale indisponible. Garde cet onglet ouvert.' : 'Le brouillon reste dans ce navigateur.'}</p>
        <div className="lora-new"><button className="quiet" type="button" disabled={importing || exporting || !(draft.name || draft.token || draft.refs.length)} onClick={() => setResetPending(true)}>Nouveau projet</button></div>
      </aside>
      <section className="panel lora-panel" aria-labelledby="lora-step-title">
        <div className="lora-panel-top"><span className="eyebrow">ÉTAPE 0{step} / 04</span><h2 id="lora-step-title" ref={titleRef} tabIndex={-1}>{steps[step - 1].title}</h2><p>{steps[step - 1].description}</p></div>
        <div className="lora-body">
          <CharacterFromPhotos visible={active && step === 1 && draft.template === 'character'}
            existing={new Set(draft.refs.map(ref=>ref.id))}
            canJoinManual={!!draft.refs.length&&!draft.designBatch&&!draft.castingCode&&!draft.conceptCode}
            onAdd={(batch,label,refs,join)=>appendDesign(batch,label,refs,'photo',join)} onShowImages={next}/>
          <DesignFromDrawing visible={active && step === 1 && draft.template === 'character'}
            existing={new Set(draft.refs.map(ref=>ref.id))} lockedDesign={draft.refs.length?draft.designBatch:undefined}
            onAdd={appendDesign} onShowImages={next}/>

          {resetPending && <div className="lora-reset" role="group" aria-label="Confirmer le nouveau projet">
            <p>Remplacer le brouillon actuel ? Les ZIP déjà téléchargés ne seront pas modifiés.</p>
            <div><button className="quiet" type="button" onClick={() => setResetPending(false)}>Annuler</button>
              <button className="quiet" type="button" onClick={() => { setDraft(newDraft); setCastingSession(value=>value+1); setResetPending(false); go(1); }}>Remplacer le brouillon</button></div>
          </div>}
          {step === 1 && <>
            <fieldset className="lora-field"><legend>Qu’est-ce que tu veux retrouver d’un plan à l’autre ?</legend><div className="lora-templates">
              {(Object.keys(templates) as Template[]).map((value, index) => <label className="lora-choice" key={value}>
                <input type="radio" name="lora-template" checked={draft.template === value} onChange={() => update({ template: value })} /><span><i><Icon name={index === 0 ? 'portrait' : 'spark'} size={22} /></i><strong>{templates[value].label}</strong><small>{templates[value].detail}</small></span>
              </label>)}
            </div></fieldset>
            <div className="lora-pair">
              <div className="lora-field"><label htmlFor="lora-name">Nom du projet</label><input id="lora-name" maxLength={70} value={draft.name} onChange={event => update({ name: event.target.value })} placeholder={template.name} /></div>
              <div className="lora-field"><label htmlFor="lora-token">Mot déclencheur</label><input id="lora-token" maxLength={24} value={draft.token} onChange={event => update({ token: event.target.value })} placeholder="ex. pilote_brume" autoCapitalize="off" spellCheck={false} aria-describedby="lora-token-help" /></div>
            </div>
            <p className="field-note" id="lora-token-help">Choisis un mot distinct, sans espace. Il sera ajouté à chaque légende et te servira à appeler le LoRA dans tes prompts.</p>
            {draft.template === 'character' && <>
              <StoryCasting canLink={hydrated&&!draft.refs.length&&!importing} hasIdentity={Boolean(draft.name||draft.token||draft.storyBrief)}
                onImagePrompt={onStoryPortrait}
                onLink={({name,token,brief})=>{
                  if(!hydrated||draft.refs.length||importing)return false;
                  setCastingSession(value=>value+1);
                  update({name,token,storyBrief:brief,conceptCode:undefined,designBatch:undefined,castingCode:undefined,castingMaster:undefined});
                  return true;
                }}/>
              {draft.storyBrief&&<details className="story-card"><summary>Fiche de casting liée au brouillon</summary><p className="field-note" style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{draft.storyBrief}</p></details>}
              <RealisticCasting key={castingSession} acceptedNames={draft.refs.map(ref=>ref.file.name)} savedCode={draft.castingCode} savedMaster={draft.castingMaster} locked={draft.refs.length>0}
                existing={new Set(draft.refs.map(ref=>ref.id))}
                onAdd={(cast, portrait, file, caption) => {
                  if (draft.refs.some(ref=>ref.id===portrait.id) || draft.refs.length>=limits.count || file.size>limits.file
                      || draft.refs.reduce((size,ref)=>size+ref.file.size,file.size)>limits.total
                      || (draft.refs.length && (draft.castingCode!==cast.code || draft.castingMaster!==portrait.master))) return false;
                  update({ name:draft.name || cast.name, token:draft.token || cast.token, castingCode:cast.code, castingMaster:portrait.master,
                    conceptCode:undefined, refs:[...draft.refs,{id:portrait.id,file,caption,captionSource:'casting'}] });
                  return true;
                }}/>
            </>}

          </>}
          {step === 2 && <>
            {draft.template==='character'&&draft.storyBrief&&<p className="field-note">Fiche de casting liée : <strong>{draft.name}</strong>. Le ZIP d’entraînement inclura la fiche ; ajoute des images du même personnage.</p>}
            <p className="lora-tip">{template.tip} Utilise des images que tu as le droit d’utiliser. Vise au moins une dizaine d’images variées pour un vrai projet ; trois suffisent à préparer un essai.</p>
            {draft.template === 'character' && draft.conceptCode && <p className="field-note">Fiche liée : <strong>{readCharacter(draft.conceptCode)?.name ?? draft.conceptCode}</strong>. Importe des images de ce personnage, pas la planche complète.</p>}

            <input id="lora-images" className="visually-hidden lora-files" type="file" accept="image/png,image/jpeg,image/webp,.txt,text/plain" multiple disabled={importing} onChange={event => { void addFiles(event.target.files); event.currentTarget.value = ''; }} />
            <label htmlFor="lora-images" className="lora-upload"><Icon name="image" size={24}/><span><strong>{importing ? 'Vérification des fichiers…' : 'Ajouter des images'}</strong><small>PNG, JPEG ou WebP + légendes .txt du même nom · 40 images max.</small></span></label>
            <p className="field-note">{draft.refs.length} image(s) · {(bytes / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} / 96 Mo</p>
            {!!draft.refs.length && <ul className="ref-grid">{draft.refs.map((reference, index) => <li key={reference.id}><ReferencePreview reference={reference} /><div>
              <strong title={reference.file.name}>{reference.file.name}</strong>
              <button className="icon-btn" type="button" disabled={importing} onClick={() => update({ refs: draft.refs.filter(ref => ref.id !== reference.id) })} aria-label={`Retirer l’image ${index + 1}`}><Icon name="close" size={16}/></button>
              </div><button className="quiet" type="button" disabled={importing} aria-label={`Image ${index+1} vers Réalisation`} onClick={()=>void sendFrame(reference.file,draft.name||reference.file.name,'LoRA',reference.caption).catch(()=>setError('Impossible de transmettre l’image à Réalisation. Vérifie le stockage local.'))}>Vers Réalisation</button></li>)}</ul>}
          </>}
          {step === 3 && <>
            <p className="lora-tip">Le casting prépare les légendes à partir des vues choisies. Relis-les d’un coup d’œil et corrige seulement ce qui ne correspond pas à la photo. Le ZIP ajoute <code>{draft.token.trim()}</code> devant chaque légende.</p>
            <div className="caption-toolbar">
              <strong>{captioned} sur {draft.refs.length} légende(s) renseignée(s).</strong>
              <input ref={captionFiles} className="visually-hidden" tabIndex={-1} aria-label="Fichiers texte des légendes" type="file" accept=".txt,text/plain" multiple disabled={importing} onChange={event=>{
                const files=Array.from(event.currentTarget.files??[]);event.currentTarget.value='';void importCaptionFiles(files);
              }}/>
              <button type="button" className="quiet" disabled={importing} onClick={()=>captionFiles.current?.click()}><Icon name="download" size={15}/> Importer des .txt</button>
              {draft.castingCode && captioned < draft.refs.length && <button type="button" className="quiet" disabled={importing} onClick={()=>{
                const refs=completeCastingCaptions(draft.refs,draft.castingCode);
                update({refs});setMessage(refs===draft.refs?'Aucune vue du casting à compléter.':`${refs.filter(r=>r.caption.trim()).length-captioned} légende(s) du casting complétée(s).`);
              }}>Compléter les vues du casting</button>}
            </div>
            <p className="field-note">Pour une photo importée, tu peux choisir un .txt du même nom (ex. mara_01.png et mara_01.txt). Une légende déjà renseignée n’est jamais remplacée par l’import.</p>
            <ul className="caption-list">{draft.refs.map((reference,index)=><li key={reference.id}><ReferencePreview reference={reference}/>
              <div className="caption-review">
                <div className="caption-meta"><strong>Légende {index+1}</strong><span>{reference.captionSource==='casting'?'Casting':reference.captionSource==='text'?'Fichier texte':reference.captionSource==='manual'?'Modifiée':''}</span></div>
                <p className={reference.caption.trim()?'caption-text':'caption-text caption-missing'}>{reference.caption.trim()||'À compléter'}</p>
                <details><summary>{reference.caption.trim()?'Modifier':'Écrire la légende'}</summary>
                  <textarea rows={2} aria-label={`Modifier la légende ${index+1}`} maxLength={MAX_CAPTION_LENGTH} disabled={importing} value={reference.caption} placeholder={`Ex. : ${template.caption}`} onChange={event=>{
                    const caption=event.target.value;
                    update({refs:draft.refs.map(ref=>ref.id===reference.id?{...ref,caption,captionSource:'manual'}:ref)});
                  }}/>
                </details>
              </div></li>)}</ul>
          </>}
          {step === 4 && <>
            <dl className="lora-summary"><div><dt>Projet</dt><dd>{draft.name}</dd></div><div><dt>Modèle</dt><dd>{template.label}</dd></div><div><dt>Références</dt><dd>{draft.refs.length} images</dd></div><div><dt>Déclencheur</dt><dd><code>{draft.token.trim()}</code></dd></div></dl>
            <KandinskyTraining draft={draft} onUse={onTrained}/>
            <fieldset className="lora-field"><legend>Profil d’export AI Toolkit · Wan</legend><div className="lora-templates">
              {(Object.keys(profiles) as Profile[]).map(value => <label className="lora-choice compact" key={value}><input type="radio" name="lora-profile" checked={draft.profile === value} onChange={() => update({ profile: value })} /><span>
                <strong>{profiles[value].label}</strong><small>{profiles[value].resolution} px · {profiles[value].steps} étapes · rang {profiles[value].rank}</small></span></label>)}
            </div></fieldset>
            <p className="field-note">L’Essai léger sert à vérifier si ton GPU peut entraîner le modèle. Le profil Standard utilise davantage de mémoire. Aucun profil n’est garanti sur une carte 12 Go.</p>
            <div className="lora-launch"><h3>Lancer sur ton ordinateur</h3><ol>
              <li>Prépare <a href="https://github.com/ostris/ai-toolkit#installation" target="_blank" rel="noreferrer">AI Toolkit</a> avec sa prise en charge de <a href="https://ostris.com/docs/ai-toolkit/models/wan22-5b" target="_blank" rel="noreferrer">Wan 2.2 TI2V 5B</a>.</li>
              <li>Décompresse le ZIP dans le dossier d’AI Toolkit qui contient <code>run.py</code>.</li>
              <li>Dans ce dossier, avec l’environnement Python d’AI Toolkit activé, lance :</li>
            </ol><div className="command"><code>{launchCommand(draft.name)}</code><button className="quiet" type="button" onClick={() => void copyCommand()}>Copier</button></div>
              <p>Les premiers chargements peuvent demander Internet. Le ZIP ne télécharge rien et ne lance pas l’entraînement. Pour un départ hors ligne, vérifie d’abord qu’une étape d’entraînement passe avec les poids en cache.</p>
            </div>
            <p className="field-note">Kit : images, légendes, configuration AI Toolkit et mode d’emploi. Profil sélectionné : {profile.label}.</p>
          </>}
          {error && <p className="form-error lora-feedback" role="alert"><Icon name="warning" size={16}/>{error}</p>}
          {message && <p className="lora-message" role="status"><Icon name="check" size={16}/>{message}</p>}
        </div>
        <div className="lora-actions">
          {step > 1 ? <button className="quiet" type="button" disabled={importing || exporting} onClick={() => go(step - 1)}>Retour</button> : <span/>}
          {step < 4 ? <button className="primary" type="button" disabled={importing} onClick={next}>{step===3?'Valider les légendes':'Continuer'} <Icon name="arrow" size={16}/></button>
            : <button className="primary" type="button" disabled={exporting} onClick={() => void download()}><Icon name="download" size={16}/>{exporting ? 'Préparation du kit…' : 'Télécharger le kit ZIP'}</button>}
        </div>
      </section>
    </div>}
  </main>;
}
