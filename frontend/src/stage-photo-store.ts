import { formats } from './stage-model';
import type { Format } from './stage-model';
import type { PhotoDraft } from './stage-photo-model';

function database():Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open('v-studio-plateau-photo',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('plans');
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
}
async function run<T>(mode:IDBTransactionMode, operation:(store:IDBObjectStore)=>IDBRequest<T>):Promise<T> {
  const db=await database();
  try {
    return await new Promise((resolve,reject)=>{
      const txn=db.transaction('plans',mode);
      const req=operation(txn.objectStore('plans'));
      txn.oncomplete=()=>resolve(req.result);
      txn.onabort=()=>reject(txn.error);
      txn.onerror=()=>reject(txn.error);
    });
  } finally {db.close();}
}
export const readPhoto=(id:string)=>run<PhotoDraft|undefined>('readonly',s=>s.get(id));
export const writePhoto=(id:string,draft:PhotoDraft)=>run('readwrite',s=>s.put(draft,id));
export const deletePhoto=(id:string)=>run('readwrite',s=>s.delete(id));

export async function cropPhoto(file:File,format:Format) {
  if(file.size===0 || file.size>20*1024*1024 || !/^image\/(png|jpeg|webp)$/.test(file.type))
    throw Error('Choisis une photo JPG, PNG ou WebP de 20 Mo maximum.');
  let img:ImageBitmap;
  try { img=await createImageBitmap(file); }
  catch{throw Error('Cette photo n’a pas pu être ouverte. Essaie un PNG ou JPG classique.');}
  try {
    const {width:w,height:h}=formats[format];
    if(img.width<64||img.height<64)throw Error('La photo doit faire au moins 64 × 64 pixels.');
    const ratio=w/h,cropW=Math.min(img.width,img.height*ratio),cropH=cropW/ratio;
    const c=document.createElement('canvas');
    c.width=w;c.height=h;
    const ctx=c.getContext('2d');
    if(!ctx)throw Error('Ce navigateur ne permet pas de préparer l’image.');
    ctx.fillStyle='#111b2a';ctx.fillRect(0,0,w,h);
    ctx.drawImage(img,(img.width-cropW)/2,(img.height-cropH)/2,cropW,cropH,0,0,w,h);
    return c.toDataURL('image/jpeg',.84);
  } finally {img.close();}
}
