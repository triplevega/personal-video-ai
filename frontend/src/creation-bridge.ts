export const directorPath='/realisation.html';
export const uuidPattern=/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
export type Creation={
  id:string; kind:'image'|'clip'; title:string; source:'Images'|'Vidéo'|'Plateau 3D'|'LoRA'; file?:File;
  caption?:string; duration?:number; format?:'landscape'|'portrait'|'square';
};
const open=()=>new Promise<IDBDatabase>((ok,fail)=>{
  const request=indexedDB.open('v-studio-passages',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('inbox');
  request.onsuccess=()=>ok(request.result);request.onerror=()=>fail(request.error);
});
export async function readInbox():Promise<Creation|undefined>{
  const db=await open();
  try{return await new Promise((ok,fail)=>{
    const read=db.transaction('inbox').objectStore('inbox').get('item');
    read.onsuccess=()=>ok(read.result);read.onerror=()=>fail(read.error);
  });}finally{db.close();}
}
export async function clearInbox(id:string){
  const db=await open();
  try{await new Promise<void>((ok,fail)=>{
    const transaction=db.transaction('inbox','readwrite'), store=transaction.objectStore('inbox');
    const read=store.get('item');
    read.onsuccess=()=>{if(read.result?.id===id)store.delete('item');};
    transaction.oncomplete=()=>ok();transaction.onerror=transaction.onabort=()=>fail(transaction.error);
  });}finally{db.close();}
}
export async function sendFrame(file:File,title:string,source:'Plateau 3D'|'LoRA',caption?:string){
  if(!file.size||file.size>10_000_000||!['image/png','image/jpeg','image/webp'].includes(file.type))throw new Error('Choisis une image PNG, JPEG ou WebP de moins de 10 Mo.');
  const item:Creation={id:crypto.randomUUID(),kind:'image',title:title.trim().slice(0,100)||file.name,source,file,caption:caption?.slice(0,300)};
  const db=await open();
  try{await new Promise<void>((ok,fail)=>{
    const transaction=db.transaction('inbox','readwrite');transaction.objectStore('inbox').put(item,'item');
    transaction.oncomplete=()=>ok();transaction.onerror=transaction.onabort=()=>fail(transaction.error);
  });}finally{db.close();}
  location.assign(directorPath+'?reception=1');
}
export function archivedCreationLink(kind:'image'|'clip',id:string){
  return directorPath+'?'+new URLSearchParams({[kind]:id});
}

const lastKey='v-studio:last-atelier';
const panels=new Set(['studio','images','plateau','montage','lora','memo']);
export function rememberWorkshop(name:string){
  try{sessionStorage.setItem(lastKey,name==='video'?'studio':name);}catch{/* Navigation still works. */}
}
export function workshopReturn(){
  try{
    const panel=sessionStorage.getItem(lastKey)||'studio';
    if(panels.has(panel))return '/#'+panel;
  }catch{/* Default tab. */}
  return '/#studio';
}
