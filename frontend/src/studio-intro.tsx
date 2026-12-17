import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from './icons';
import './studio-intro.css';

const introKey = 'v-studio:intro:v1';
const reduceMotion = '(prefers-reduced-motion: reduce)';
const introDuration = 1450;

function showAtStart() {
  if (window.matchMedia(reduceMotion).matches) return false;
  try { return sessionStorage.getItem(introKey) !== 'seen'; }
  catch { return true; }
}

export function StudioIntroShell({ children }: { children: React.ReactNode }) {
  const [visible, setVisible] = useState(showAtStart);
  const studio = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const finish = useCallback((restoreFocus: boolean) => {
    try { sessionStorage.setItem(introKey, 'seen'); } catch { /* The intro can still be skipped when storage is disabled. */ }
    setVisible(false);
    if (restoreFocus) requestAnimationFrame(() => studio.current?.focus({ preventScroll: true }));
  }, []);

  useEffect(() => {
    if (!visible) return;
    dialog.current?.focus({ preventScroll: true });
    const timer = window.setTimeout(() => finish(Boolean(dialog.current?.contains(document.activeElement))), introDuration);
    const preferences = window.matchMedia(reduceMotion);
    const onPreference = (event: MediaQueryListEvent) => { if (event.matches) finish(false); };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); finish(true); } };
    preferences.addEventListener('change', onPreference);
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(timer);
      preferences.removeEventListener('change', onPreference);
      window.removeEventListener('keydown', onKey);
    };
  }, [visible, finish]);

  return <>
    <div className="studio-shell" ref={studio} tabIndex={-1} inert={visible || undefined}>{children}</div>
    {visible && <div className="studio-intro" ref={dialog} role="dialog" aria-modal="true" aria-label="Introduction v studio" tabIndex={-1}>
      <div className="intro-card">
        <div className="intro-cross intro-cross-tl" aria-hidden="true"/><div className="intro-cross intro-cross-br" aria-hidden="true"/>
        <img src="/v-studio-logo.svg" width={690} height={256} alt="v studio · atelier vidéo local"/>
        <div className="intro-trace" aria-hidden="true"><i/></div>
      </div>
      <button className="quiet intro-skip" type="button" onClick={()=>finish(true)}>Passer l’intro <Icon name="arrow" size={16}/></button>
    </div>}
  </>;
}
