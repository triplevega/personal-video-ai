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
