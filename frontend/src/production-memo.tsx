import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons';
import { stages } from './production-stages';
import './production-memo.css';

const storageKey = 'v-studio:production-memo:1';
const titleLimit = 100;
const noteLimit = 3000;
const maxFilms = 50;
type Film = { id: string; title: string; checked: string[]; skipped: string[]; notes: Record<string, string> };
type Notebook = { films: Film[]; active: string };
const emptyFilm = (id: string, title: string): Film => ({ id, title, checked: [], skipped: [], notes: {} });
const taskKey = (stage: string, task: string) => stage + ':' + task;
const taskKeys = new Set(stages.flatMap(stage => stage.tasks.map(([id]) => taskKey(stage.id, id))));
const optionalStages = new Set(stages.filter(stage => stage.optional).map(stage => stage.id));
const asRecord = (value: unknown) => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const cleanList = (value: unknown, valid: Set<string>) => Array.isArray(value)
  ? [...new Set(value.filter((id): id is string => typeof id === 'string' && valid.has(id)))]
  : [];
const defaultNotebook = (): Notebook => ({ films: [emptyFilm('first-film', 'Mon premier court métrage')], active: 'first-film' });

function readNotebook(): { value: Notebook; error: string } {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return { value: defaultNotebook(), error: '' };
    const saved = asRecord(JSON.parse(raw));
    if (!Array.isArray(saved.films)) throw new Error('Carnet invalide');
    const seen = new Set<string>();
    const films = saved.films.slice(0, maxFilms).flatMap((entry: unknown) => {
      const film = asRecord(entry);
      if (typeof film.id !== 'string' || seen.has(film.id) || typeof film.title !== 'string') return [];
      seen.add(film.id);
      const notes = asRecord(film.notes);
      return [{
        id: film.id, title: film.title.slice(0, titleLimit), checked: cleanList(film.checked, taskKeys),
        skipped: cleanList(film.skipped, optionalStages),
        notes: Object.fromEntries(stages.flatMap(({ id }) => {
          const note = notes[id];
          return typeof note === 'string' ? [[id, note.slice(0, noteLimit)]] : [];
        })),
      }];
    });
    if (!films.length) throw new Error('Aucun film lisible');
    return { value: { films, active: films.find(film => film.id === saved.active)?.id ?? films[0].id }, error: '' };
  } catch {
    return { value: defaultNotebook(), error: 'Le carnet sauvegardé ne peut pas être lu. Les changements de cette session ne remplaceront pas la copie existante.' };
  }
}

function nextStage(film: Film) {
  return stages.find(stage => !film.skipped.includes(stage.id)
    && stage.tasks.some(([id]) => !film.checked.includes(taskKey(stage.id, id))));
}
const titleOf = (film: Film) => film.title.trim() || 'Film sans titre';

export function ProductionMemo({ active }: { active: boolean }) {
  const [initial] = useState(readNotebook);
  const [notebook, setNotebook] = useState(initial.value);
  const [saveError, setSaveError] = useState(false);
  const [open, setOpen] = useState(() => nextStage(initial.value.films.find(film => film.id === initial.value.active)!)?.id ?? stages[0].id);
  const titleRef = useRef<HTMLInputElement>(null);
  const film = notebook.films.find(item => item.id === notebook.active)!;
  const next = nextStage(film);
  const counted = stages.filter(stage => !film.skipped.includes(stage.id)).flatMap(stage => stage.tasks.map(([id]) => taskKey(stage.id, id)));
  const done = counted.filter(id => film.checked.includes(id)).length;

  useEffect(() => {
    if (initial.error || notebook === initial.value) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(notebook));
      setSaveError(false);
    } catch { setSaveError(true); }
  }, [initial, notebook]);

  function updateFilm(change: (film: Film) => Film) {
    setNotebook(prev => ({ ...prev, films: prev.films.map(item => item.id === film.id ? change(item) : item) }));
  }
  function selectFilm(id: string) {
    const selected = notebook.films.find(item => item.id === id);
    if (!selected) return;
    setNotebook(prev => ({ ...prev, active: selected.id }));
    setOpen(nextStage(selected)?.id ?? stages[0].id);
  }
  function createFilm() {
    if (notebook.films.length >= maxFilms) return;
    const created = emptyFilm(crypto.randomUUID(), '');
    setNotebook(prev => ({ films: [...prev.films, created], active: created.id }));
    setOpen(stages[0].id);
    titleRef.current?.focus();
  }
  function openNext() {
    if (!next) return;
    setOpen(next.id);
    document.getElementById('memo-stage-' + next.id)?.focus();
  }

  return <main className="studio production-memo" hidden={!active} id="memo-studio" tabIndex={-1}>
    <div className="workspace-title">
      <div><p className="eyebrow"><span /> DE L’IDÉE AU FILM</p><h1>Carnet de production</h1>
        <p className="subtitle">Coche les tâches à mesure que tu avances et garde une note pour la prochaine session.</p></div>
    </div>

    <div className="memo-layout">
      <aside className="panel memo-sidebar" aria-labelledby="memo-film-title">
        <div className="panel-head"><div className="section-icon"><Icon name="notebook"/></div>
          <div><h2 id="memo-film-title">Ton film</h2><p>Un carnet par court métrage</p></div>
        </div>
        <div className="memo-side-body">
          <label htmlFor="memo-film-select">Film en cours</label>
          <select id="memo-film-select" value={film.id} onChange={event => selectFilm(event.target.value)}>
            {notebook.films.map(item => <option key={item.id} value={item.id}>{titleOf(item)}</option>)}
          </select>
          <label htmlFor="memo-film-name">Titre du film</label>
          <input id="memo-film-name" ref={titleRef} value={film.title} maxLength={titleLimit} placeholder="Donne un titre au film"
            onChange={event => { const title = event.target.value; updateFilm(item => ({ ...item, title })); }}/>
          <button type="button" className="quiet" disabled={notebook.films.length >= maxFilms} onClick={createFilm}>+ Nouveau film</button>
          {notebook.films.length >= maxFilms && <p className="memo-help">Limite de 50 films atteinte.</p>}

          <div className="memo-progress">
            <label htmlFor="memo-progress">Avancement du film</label>
            <progress id="memo-progress" max={counted.length} value={done}/>
            <p aria-live="polite">{done} / {counted.length} tâches cochées{film.skipped.length > 0 ? ' · LoRA passé' : ''}</p>
          </div>
          {next ? <button className="primary" type="button" onClick={openNext}>Reprendre : {next.title}<Icon name="arrow" size={16}/></button>
            : <p className="memo-complete"><Icon name="check" size={16}/> Toutes les tâches sont cochées.</p>}
          {initial.error || saveError ? <p className="memo-help memo-save-error" role="status">{initial.error || 'Sauvegarde impossible. Garde cette page ouverte et copie tes notes avant de fermer.'}</p>
            : <p className="memo-help"><Icon name="drive" size={15}/> Cases et notes sauvegardées dans ce navigateur, hors ligne.</p>}
        </div>
      </aside>

      <section className="memo-stages" aria-label="Étapes de production">
        {stages.map((stage, index) => {
          const expanded = stage.id === open;
          const skipped = film.skipped.includes(stage.id);
          const completed = stage.tasks.filter(([id]) => film.checked.includes(taskKey(stage.id, id))).length;
          return <section className="panel memo-stage" key={stage.id} data-complete={!skipped && completed === stage.tasks.length}>
            <h2><button className="memo-stage-toggle" type="button" id={'memo-stage-' + stage.id}
              aria-expanded={expanded} aria-controls={'memo-content-' + stage.id} onClick={() => setOpen(expanded ? '' : stage.id)}>
              <span className="memo-stage-number">{String(index + 1).padStart(2, '0')}</span>
              <span className="memo-stage-text"><strong>{stage.title}</strong><span>{stage.summary}</span></span>
              <span className="memo-stage-count">{skipped ? 'Passée' : completed + ' / ' + stage.tasks.length}</span>
              <Icon name="chevron" size={16}/>
            </button></h2>
            <div className="memo-stage-body" id={'memo-content-' + stage.id} hidden={!expanded}>
              {stage.optional && <label className="memo-skip"><input type="checkbox" checked={skipped}
                onChange={event => { const skip = event.target.checked; updateFilm(item => ({ ...item, skipped: skip ? [...item.skipped, stage.id] : item.skipped.filter(id => id !== stage.id) })); }}/>
                Passer cette étape facultative</label>}
              {!skipped && <fieldset className="memo-checklist">
                <legend className="visually-hidden">Tâches : {stage.title}</legend>
                {stage.tasks.map(([id, label]) => {
                  const key = taskKey(stage.id, id);
                  return <label key={id}><input type="checkbox" checked={film.checked.includes(key)}
                    onChange={event => { const checked = event.target.checked; updateFilm(item => ({ ...item, checked: checked ? [...item.checked, key] : item.checked.filter(value => value !== key) })); }}/>
                    <span>{label}</span></label>;
                })}
              </fieldset>}
              <p className="memo-tip">{stage.tip}</p>
              <label className="memo-note" htmlFor={'memo-note-' + stage.id}>Notes de l’étape
                <textarea id={'memo-note-' + stage.id} placeholder="Décision, plan à refaire, chose à ne pas oublier…" maxLength={noteLimit} value={film.notes[stage.id] ?? ''}
                  onChange={event => { const note = event.target.value; updateFilm(item => ({ ...item, notes: { ...item.notes, [stage.id]: note } })); }}/>
              </label>
              {stage.link && <a className="quiet memo-link" href={stage.link[0]}>{stage.link[1]}<Icon name="arrow" size={15}/></a>}
            </div>
          </section>;
        })}
      </section>
    </div>
  </main>;
}
