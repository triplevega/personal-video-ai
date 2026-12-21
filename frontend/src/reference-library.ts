export type ReferenceCard = {id:string; title:string; image:Blob | null; source:string; credit:string; note:string; webPreview?:string};
export type ReferenceBoard = {id:string; title:string; brief:string; entries:ReferenceCard[]};

export const referenceTypes = ['image/jpeg','image/png','image/webp','image/avif','image/gif'];
export const referenceSize = 12 * 1024 * 1024;
export const referenceLimit = 100;
export const safeSource = (value:string) => {
  try {
    const url = new URL(value.trim());
    return (url.protocol==='https:' || url.protocol==='http:') && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
};

async function db():Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open('v-studio-references',1);
    req.onupgradeneeded=()=>{req.result.createObjectStore('boards',{keyPath:'id'});};
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
}

async function transaction<T>(mode:IDBTransactionMode,run:(store:IDBObjectStore)=>IDBRequest<T>):Promise<T> {
  const connection=await db();
  try {
    return await new Promise((resolve,reject)=>{
      const tx=connection.transaction('boards',mode);
      const req=run(tx.objectStore('boards'));
      tx.oncomplete=()=>resolve(req.result);
      tx.onabort=()=>reject(tx.error || req.error || new Error('Stockage local indisponible.'));
    });
  } finally { connection.close(); }
}

export const loadReferenceBoards=()=>transaction<ReferenceBoard[]>('readonly',store=>store.getAll());
export const saveReferenceBoard=(board:ReferenceBoard)=>transaction('readwrite',store=>store.put(board));
export const removeReferenceBoard=(id:string)=>transaction('readwrite',store=>store.delete(id));

export async function makeReference(file:File):Promise<ReferenceCard | null> {
  if(!referenceTypes.includes(file.type) || !file.size || file.size>referenceSize) return null;
  const url=URL.createObjectURL(file);
  try {
    const image=new Image();
    image.src=url;
    await image.decode();
    return {id:crypto.randomUUID(),title:file.name.replace(/\.[^.]+$/,'').slice(0,120),image:file,source:'',credit:'',note:''};
  } catch {return null;}
  finally {URL.revokeObjectURL(url);}
}

const toData=(blob:Blob)=>new Promise<string>((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(String(reader.result));
  reader.onerror=()=>reject(reader.error);
  reader.readAsDataURL(blob);
});
const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]!);

export async function exportReferenceBoard(board:ReferenceBoard):Promise<string> {
  const cards:string[]=[];
  // Keep the memory footprint bounded by reading one original at a time.
  for(const entry of board.entries) {
    const source=safeSource(entry.source);
    const image=entry.image && referenceTypes.includes(entry.image.type) ? await toData(entry.image) : '';
    cards.push('<article>'+(image?'<img src="'+escape(image)+'" alt="">':'')+
      '<h2>'+escape(entry.title)+'</h2>'+(entry.note?'<p>'+escape(entry.note)+'</p>':'')+
      (entry.credit?'<small>'+escape(entry.credit)+'</small>':'')+
      (source?'<a href="'+escape(source)+'" rel="noreferrer">Source originale</a>':'')+'</article>');
  }
  return '<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+
    '<title>'+escape(board.title)+' · Références v studio</title><style>'+
    'body{font:16px system-ui;background:#111b23;color:#edf6f6;margin:clamp(16px,5vw,60px)}small,header{color:#abd9d1}h1{font-size:clamp(28px,5vw,56px);margin:.15em 0}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:16px;margin-top:24px}article{min-width:0;background:#172a34;border:1px solid #45616c;border-radius:12px;padding:12px;break-inside:avoid}img{width:100%;height:220px;object-fit:contain;background:#0b141a;border-radius:8px}h2{font-size:1.04em}p{white-space:pre-wrap;overflow-wrap:anywhere}a{display:block;color:#9ce3ce;margin-top:8px}@media print{body,article{background:white;color:black}header,small,a{color:#234}body{margin:0}img{height:150px}}'+
    '</style></head><body><header>V STUDIO · PLANCHE DE RÉFÉRENCES</header><h1>'+escape(board.title)+'</h1>'+
    (board.brief?'<p>'+escape(board.brief)+'</p>':'')+'<main>'+cards.join('')+'</main></body></html>';
}
