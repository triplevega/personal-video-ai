import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons';
import { CharacterGenerator } from './character-generator';
import { RealisticCasting } from './realistic-casting';
import { CharacterFromPhotos } from './character-from-photos';
import { DesignFromDrawing } from './design-from-drawing';
import { readCharacter } from './character-concept';
import { readDraft, saveDraft } from './lora-draft';
import { formats, launchCommand, limits, makeTrainingZip, newDraft, profiles, projectError, projectSlug, templates } from './lora-project';
import type { Draft, Profile, Reference, Template } from './lora-project';
import './lora.css';

const steps = [
  { title: 'Modèle', description: 'Choisis ce que le LoRA doit apprendre.' },
  { title: 'Images', description: 'Ajoute les références visuelles.' },
  { title: 'Légendes', description: 'Décris chaque référence.' },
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

export function LoRAWizard({ active }: { active: boolean }) {
  const [step, setStep] = useState(1);
  const [castingSession,setCastingSession]=useState(0);
  const [photoLaunch,setPhotoLaunch]=useState<{code:string}|null>(null);
  const [draft, setDraft] = useState<Draft>(newDraft);
  const [hydrated, setHydrated] = useState(false);
  const [savingError, setSavingError] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [resetPending, setResetPending] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const saveQueue = useRef(Promise.resolve());
  const template = templates[draft.template];
  const profile = profiles[draft.profile];

  useEffect(() => {
    if (!active || hydrated) return;
    let cancelled = false;
    void readDraft().then(saved => {
      if (!cancelled && saved) { setDraft(saved.draft); setStep(Math.min(4, Math.max(1, saved.step))); }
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
    setPhotoLaunch(null); setStep(next); setError(''); setMessage('');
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
    let total = draft.refs.reduce((size, ref) => size + ref.file.size, 0);
    const rejected: string[] = [];
    const key = (file: File) => JSON.stringify([file.name, file.size, file.lastModified]);
    const known = new Set(draft.refs.map(ref => key(ref.file)));
    try {
      for (const file of Array.from(files)) {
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
      if (additions.length) setDraft(current => ({ ...current, refs: [...current.refs, ...additions] }));
      if (rejected.length) setError(`${rejected.length} fichier(s) ignoré(s) : ${[...new Set(rejected)].join(', ')}.`);
      if (additions.length) setMessage(`${additions.length} image(s) ajoutée(s).`);
    } finally { setImporting(false); }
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
              <RealisticCasting key={castingSession} launch={photoLaunch} acceptedNames={draft.refs.map(ref=>ref.file.name)} savedCode={draft.castingCode} savedMaster={draft.castingMaster} locked={draft.refs.length>0}
                existing={new Set(draft.refs.map(ref=>ref.id))}
                onAdd={(cast, portrait, file, caption) => {
                  if (draft.refs.some(ref=>ref.id===portrait.id) || draft.refs.length>=limits.count || file.size>limits.file
                      || draft.refs.reduce((size,ref)=>size+ref.file.size,file.size)>limits.total
                      || (draft.refs.length && (draft.castingCode!==cast.code || draft.castingMaster!==portrait.master))) return false;
                  update({ name:draft.name || cast.name, token:draft.token || cast.token, castingCode:cast.code, castingMaster:portrait.master,
                    conceptCode:undefined, refs:[...draft.refs,{id:portrait.id,file,caption}] });
                  return true;
                }}/>
              <CharacterGenerator selectedCode={draft.conceptCode} canApply={!draft.refs.length}
                hasIdentity={Boolean(draft.name || draft.token)}
                onPhotograph={character=>setPhotoLaunch({code:character.code})}
                canPhotograph={code=>!draft.refs.length || draft.castingCode===code}
                onApply={character => update({ name: character.name, token: character.token, conceptCode: character.code,
                  castingCode:undefined, castingMaster:undefined, designBatch:undefined })}/>
            </>}

          </>}
          {step === 2 && <>
            <p className="lora-tip">{template.tip} Utilise des images que tu as le droit d’utiliser. Vise au moins une dizaine d’images variées pour un vrai projet ; trois suffisent à préparer un essai.</p>
            {draft.template === 'character' && draft.conceptCode && <p className="field-note">Fiche liée : <strong>{readCharacter(draft.conceptCode)?.name ?? draft.conceptCode}</strong>. Importe des images de ce personnage, pas la planche complète.</p>}

            <input id="lora-images" className="visually-hidden lora-files" type="file" accept="image/png,image/jpeg,image/webp" multiple disabled={importing} onChange={event => { void addFiles(event.target.files); event.currentTarget.value = ''; }} />
            <label htmlFor="lora-images" className="lora-upload"><Icon name="image" size={24}/><span><strong>{importing ? 'Vérification des fichiers…' : 'Ajouter des images'}</strong><small>PNG, JPEG ou WebP · 10 Mo max. par image · 40 images max.</small></span></label>
            <p className="field-note">{draft.refs.length} image(s) · {(bytes / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} / 96 Mo</p>
            {!!draft.refs.length && <ul className="ref-grid">{draft.refs.map((reference, index) => <li key={reference.id}><ReferencePreview reference={reference} /><div><strong title={reference.file.name}>{reference.file.name}</strong><button className="icon-btn" type="button" disabled={importing} onClick={() => update({ refs: draft.refs.filter(ref => ref.id !== reference.id) })} aria-label={`Retirer l’image ${index + 1}`}><Icon name="close" size={15}/></button></div></li>)}</ul>}
          </>}
          {step === 3 && <>
            <p className="lora-tip">Décris ce qui est visible : cadrage, pose, décor ou lumière. Nous ajoutons <code>{draft.token.trim()}</code> au début de chaque légende, sans le doubler si tu l’as déjà écrit.</p>
            <p className="field-note">{captioned} sur {draft.refs.length} légende(s) renseignée(s).</p>
            <ul className="caption-list">{draft.refs.map((reference, index) => <li key={reference.id}><ReferencePreview reference={reference} /><div className="lora-field"><label htmlFor={`caption-${reference.id}`}>Légende {index + 1}<span title={reference.file.name}>{reference.file.name}</span></label>
              <textarea rows={2} id={`caption-${reference.id}`} maxLength={700} value={reference.caption} placeholder={`Ex. : ${template.caption}`} onChange={event => update({ refs: draft.refs.map(ref => ref.id === reference.id ? { ...ref, caption: event.target.value } : ref) })} /></div></li>)}</ul>
          </>}
          {step === 4 && <>
            <dl className="lora-summary"><div><dt>Projet</dt><dd>{draft.name}</dd></div><div><dt>Modèle</dt><dd>{template.label}</dd></div><div><dt>Références</dt><dd>{draft.refs.length} images</dd></div><div><dt>Déclencheur</dt><dd><code>{draft.token.trim()}</code></dd></div></dl>
            <fieldset className="lora-field"><legend>Profil d’entraînement</legend><div className="lora-templates">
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
          {step < 4 ? <button className="primary" type="button" disabled={importing} onClick={next}>Continuer <Icon name="arrow" size={16}/></button>
            : <button className="primary" type="button" disabled={exporting} onClick={() => void download()}><Icon name="download" size={16}/>{exporting ? 'Préparation du kit…' : 'Télécharger le kit ZIP'}</button>}
        </div>
      </section>
    </div>}
  </main>;
}
