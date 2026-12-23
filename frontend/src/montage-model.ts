export type Clip = { id: string; title: string };
export type MontageDelivery = Clip & { origin: string; filmId: string; animaticSlot?: number };
export type Transition = "cut"|"dissolve"|"black"|"white"|"wipe";
export type Piece = { transition?:Transition; overlap?:number; level?:number; placeholder?:number; origin?: string; id: string; clip: Clip; duration: number; inPoint: number; outPoint: number };
export type Slice = Piece & { start: number; end: number };
export const minSpan = .08;
export const maxPieces = 80;
const key = 'pva-montage-v1';
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function clipUrl(id: string) { return `/api/montage/clips/${encodeURIComponent(id)}/video`; }
export function validClip(value: unknown): value is Clip {
  if (!value || typeof value !== 'object') return false;
  const item = value as Clip;
  return typeof item.id === 'string' && uuid.test(item.id) && typeof item.title === 'string';
}
const sequenceKey=(scope?:string)=>scope&&uuid.test(scope)?key+':'+scope:key;
export function readSequence(scope?:string): Piece[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(sequenceKey(scope)) ?? '[]');
    if (!Array.isArray(saved)) return [];
    return saved.filter((value): value is Piece =>
      value && typeof value.id === 'string' && validClip(value.clip) && Number.isFinite(value.duration)
      && Number.isFinite(value.inPoint) && Number.isFinite(value.outPoint)
      && value.inPoint >= 0 && value.outPoint >= value.inPoint + minSpan - 1e-6 && value.outPoint <= value.duration
    ).slice(0, maxPieces);
  } catch { return []; }
}
export function storeSequence(pieces: Piece[],scope?:string) { localStorage.setItem(sequenceKey(scope), JSON.stringify(pieces)); }

export function slicesFor(pieces: Piece[]): Slice[] {
  let total = 0;
  return pieces.map(piece => {
    const start = total;
    total += piece.outPoint - piece.inPoint;
    return { ...piece, start, end: total };
  });
}
export function locate(time: number, slices: Slice[]) {
  const part = slices.find(piece => time < piece.end) ?? slices.at(-1);
  if (!part) return null;
  return { part, offset: Math.max(0, Math.min(time - part.start, part.end - part.start)) };
}
export function clock(value: number) {
  const tenths = Math.floor(Math.max(0,value)*10 + 1e-7);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(Math.floor(tenths/600))}:${two(Math.floor(tenths/10)%60)},${tenths%10}`;
}
export function mediaDuration(clip: Clip) {
  return new Promise<number>((resolve,reject) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    function finish() { clearTimeout(timer); video.onloadedmetadata = video.onerror = null; video.removeAttribute('src'); video.load(); }
    const timer = setTimeout(() => { finish(); reject(new Error('Le MP4 met trop de temps à s’ouvrir.')); }, 12_000);
    video.onloadedmetadata = () => {
      const duration = video.duration;
      finish();
      if (Number.isFinite(duration) && duration >= minSpan) resolve(duration);
      else reject(new Error('Impossible de lire la durée du MP4.'));
    };
    video.onerror = () => { finish(); reject(new Error('Ce MP4 n’est pas lisible. Vérifie qu’il existe encore dans tes archives.')); };
    video.src = clipUrl(clip.id);
  });
}

export function frameTimeline(pieces:Piece[]) {
  let total=0;
  return pieces.map((piece,i)=>{
    const frames=Math.round((piece.outPoint-piece.inPoint)*24);
    const previous=i?Math.round((pieces[i-1].outPoint-pieces[i-1].inPoint)*24):0;
    const overlap=i&&piece.transition&&piece.transition!=='cut'?Math.min(Math.round((piece.overlap??.5)*24),Math.floor(frames/2),Math.floor(previous/2)):0;
    const start=(total-overlap)/24;
    total+=frames-overlap;
    return {piece,start,end:total/24,overlap:overlap/24};
  });
}
