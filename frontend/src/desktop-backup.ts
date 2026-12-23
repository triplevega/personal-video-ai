// A file-based, lossless transfer for this studio's browser-owned storage.
// Binary images stay binary. No other website storage, API keys, or network calls.
const magic = new TextEncoder().encode('VSTUDIO-BACKUP-1\n');
const maxManifest = 64 * 1024 * 1024;
const stores = [
  {db:'v-studio-references',store:'boards',keyPath:'id'},
  {db:'v-studio-plateau-photo',store:'plans'},
  {db:'pva-lora-studio',store:'projects'},
  {db:'v-studio-director',store:'studio'},
  {db:'v-studio-passages',store:'inbox'},
] as const;
type Store = typeof stores[number];
type Row = {key:string,value:unknown};
type Database = {db:string, rows:Row[]};
type StorageRow = {key:string,value:string};
type Snapshot = {local:StorageRow[],databases:Database[]};
type Archive = {schema:1,created:string,local:StorageRow[],databases:Database[],sizes:number[]};
type Encoded = null | boolean | number | string | unknown[];

const keys = new Set([
  'v-studio:scenario:1','v-studio:series:1','v-studio:chat:1','v-studio:voice-library:1','v-studio:voice-reading:1','v-studio:production-memo:1',
  'v-studio:story-casting:v1','v-studio:3d-stage:1','v-studio:intro:v1',
  'v-studio:last-still-v1','v-studio:last-still-v1-horreur',
  'v-studio:last-still-v1-model','v-studio:last-still-v1-horreur-model','lastJobId','pva-montage-v1','pva-montage-pro-v1','v-studio:sound-projects:1','v-studio:groovebox:1','v-studio:groove-template-previous:1','v-studio:sound-mix:1'
]);
export function allowedKey(key:string){
  return keys.has(key) || /^pva-montage(?:-pro)?-v1:[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(key);
}
function connect(def:Store):Promise<IDBDatabase>{
  return new Promise((ok,fail)=>{
    const req=indexedDB.open(def.db,1);
    req.onupgradeneeded=()=>req.result.createObjectStore(def.store,'keyPath' in def?{keyPath:def.keyPath}:undefined);
    req.onsuccess=()=>ok(req.result);
    req.onerror=()=>fail(req.error);
    req.onblocked=()=>fail(Error('Ferme les autres fenêtres v studio, puis recommence.'));
  });
}
async function readStore(def:Store):Promise<Row[]>{
  const db=await connect(def);
  try{
    return await new Promise((ok,fail)=>{
      const tx=db.transaction(def.store,'readonly');
      const rows:Row[]=[];
      const req=tx.objectStore(def.store).openCursor();
      req.onsuccess=()=>{
        const cursor=req.result;
        if(!cursor)return;
        if(typeof cursor.primaryKey!=='string'){tx.abort();return;}
        rows.push({key:cursor.primaryKey,value:cursor.value});cursor.continue();
      };
      tx.oncomplete=()=>ok(rows);
      tx.onabort=tx.onerror=()=>fail(tx.error??Error('Lecture du dossier local impossible.'));
    });
  }finally{db.close();}
}
export async function snapshot():Promise<Snapshot>{
  const local:StorageRow[]=[];
  for(let i=0;i<localStorage.length;i++){
    const key=localStorage.key(i);
    if(key&&allowedKey(key)){const value=localStorage.getItem(key);if(value!==null)local.push({key,value});}
  }
  const databases:Database[]=[];
  for(const def of stores)databases.push({db:def.db,rows:await readStore(def)});
  return {local,databases};
}
function encode(value:unknown,parts:Blob[],depth=0):Encoded{
  if(depth>100)throw Error('Dossier trop imbriqué.');
  if(value===null||typeof value==='string'||typeof value==='boolean')return value;
  if(typeof value==='number'){if(!Number.isFinite(value))throw Error('Nombre non valide dans le dossier.');return value;}
  if(value===undefined)return ['u'];
  if(value instanceof Blob){
    const idx=parts.push(value)-1;
    return value instanceof File?['f',idx,value.type,value.name,value.lastModified]:['b',idx,value.type];
  }
  if(value instanceof Date)return ['d',value.toISOString()];
  if(Array.isArray(value))return ['a',value.map(v=>encode(v,parts,depth+1))];
  if(typeof value==='object'&&Object.getPrototypeOf(value)===Object.prototype){
    return ['o',Object.entries(value).map(([k,v])=>[k,encode(v,parts,depth+1)])];
  }
  throw Error('Un document utilise un type de données non pris en charge. Aucun fichier incomplet n’a été créé.');
}
export function archiveOf(data:Snapshot):Blob{
  const parts:Blob[]=[];
  const manifest:Archive={schema:1,created:new Date().toISOString(),local:data.local,databases:data.databases.map(db=>({
    db:db.db,rows:db.rows.map(row=>({key:row.key,value:encode(row.value,parts)}))
  })),sizes:parts.map(p=>p.size)};
  const text=new TextEncoder().encode(JSON.stringify(manifest));
  if(text.byteLength>maxManifest)throw Error('Le catalogue du dossier dépasse 64 Mo.');
  const size=new ArrayBuffer(4);new DataView(size).setUint32(0,text.byteLength,true);
  return new Blob([magic,size,text,...parts],{type:'application/octet-stream'});
}
function valid(value:unknown):never{throw Error('Fichier de transfert invalide ou incompatible. Aucun import effectué.');}
function decode(value:unknown,blobs:Blob[],depth=0):unknown{
  if(depth>100)valid(value);
  if(value===null||typeof value==='string'||typeof value==='boolean'||(typeof value==='number'&&Number.isFinite(value)))return value;
  if(!Array.isArray(value))return valid(value);
  const [tag,a,b,c,d]=value;
  if(tag==='u'&&value.length===1)return undefined;
  if(tag==='d'&&typeof a==='string'&&value.length===2&&!Number.isNaN(Date.parse(a)))return new Date(a);
  if(tag==='a'&&value.length===2&&Array.isArray(a))return a.map(v=>decode(v,blobs,depth+1));
  if(tag==='o'&&value.length===2&&Array.isArray(a)){
    const out:Record<string,unknown>={};
    for(const entry of a){
      if(!Array.isArray(entry)||entry.length!==2||typeof entry[0]!=='string'||['__proto__','constructor','prototype'].includes(entry[0])||Object.hasOwn(out,entry[0]))return valid(value);
      out[entry[0]]=decode(entry[1],blobs,depth+1);
    }return out;
  }
  if((tag==='b'||tag==='f')&&Number.isInteger(a)&&a>=0&&a<blobs.length&&typeof b==='string'&&b.length<200){
    if(tag==='b'&&value.length===3)return blobs[a].slice(0,blobs[a].size,b);
    if(tag==='f'&&value.length===5&&typeof c==='string'&&c.length<=1000&&Number.isFinite(d))return new File([blobs[a]],c,{type:b,lastModified:d});
  }
  return valid(value);
}
export async function parseArchive(file:Blob):Promise<Snapshot>{
  const h=new Uint8Array(await file.slice(0,magic.length+4).arrayBuffer());
  if(h.length!==magic.length+4||!magic.every((b,i)=>h[i]===b))valid(h);
  const length=new DataView(h.buffer).getUint32(magic.length,true);
  let pos=magic.length+4+length;
  if(length<2||length>maxManifest||pos>file.size)valid(length);
  const data=JSON.parse(await file.slice(magic.length+4,pos).text()) as Archive;
  if(!data||data.schema!==1||!Array.isArray(data.local)||!Array.isArray(data.databases)||!Array.isArray(data.sizes))valid(data);
  const blobs:Blob[]=[];
  for(const size of data.sizes){
    if(!Number.isSafeInteger(size)||size<0||pos+size>file.size)valid(size);
    blobs.push(file.slice(pos,pos+size));pos+=size;
  }
  if(pos!==file.size)valid(pos);
  const seen=new Set<string>();
  for(const r of data.local){
    if(!r||typeof r.key!=='string'||!allowedKey(r.key)||typeof r.value!=='string'||seen.has(r.key))valid(r);
    seen.add(r.key);
  }
  const dbSeen=new Set<string>();
  const databases:Database[]=[];
  for(const item of data.databases){
    const def=stores.find(s=>s.db===item?.db);
    if(!def||dbSeen.has(item.db)||!Array.isArray(item.rows))valid(item);
    dbSeen.add(item.db);const rowSeen=new Set<string>();
    const rows:Row[]=item.rows.map(row=>{
      if(!row||typeof row.key!=='string'||row.key.length>1000||rowSeen.has(row.key))valid(row);
      rowSeen.add(row.key);
      const value=decode(row.value,blobs);
      if('keyPath' in def&&(!value||typeof value!=='object'||(value as {id?:unknown}).id!==row.key))valid(row);
      return {key:row.key,value};
    });
    databases.push({db:item.db,rows});
  }
  return {local:data.local,databases};
}
export function stats(data:Snapshot){
  return {settings:data.local.length,records:data.databases.reduce((n,db)=>n+db.rows.length,0)};
}
export function countConflicts(source:Snapshot,current:Snapshot){
  const local=new Set(current.local.map(r=>r.key));
  let n=source.local.filter(r=>local.has(r.key)).length;
  for(const db of source.databases){
    const existing=new Set(current.databases.find(x=>x.db===db.db)?.rows.map(x=>x.key));
    n+=db.rows.filter(r=>existing.has(r.key)).length;
  }
  return n;
}
type Change={key:string,value:unknown,remove?:boolean};
async function writeStore(def:Store,changes:Change[]){
  if(!changes.length)return;
  const db=await connect(def);
  try{
    await new Promise<void>((ok,fail)=>{
      const tx=db.transaction(def.store,'readwrite'), store=tx.objectStore(def.store);
      tx.oncomplete=()=>ok();tx.onerror=tx.onabort=()=>fail(tx.error??Error('Écriture locale impossible.'));
      try{
        for(const row of changes){
          if(row.remove)store.delete(row.key);
          else if('keyPath' in def)store.put(row.value);
          else store.put(row.value,row.key);
        }
      }catch(error){tx.abort();fail(error);}
    });
  }finally{db.close();}
}
export async function restore(source:Snapshot,overwrite:boolean){
  // Read just before writing. Never delete unrelated entries; journal touched values
  // so a quota error can be rolled back across the independent IndexedDB databases.
  const current=await snapshot();
  const undo:Array<()=>Promise<void>>=[];let imported=0,skipped=0;
  try{
    for(const db of source.databases){
      const def=stores.find(x=>x.db===db.db)!;
      const before=new Map(current.databases.find(x=>x.db===db.db)?.rows.map(x=>[x.key,x.value]));
      const changes=db.rows.filter(row=>overwrite||!before.has(row.key));
      skipped+=db.rows.length-changes.length;
      await writeStore(def,changes);imported+=changes.length;
      undo.push(()=>writeStore(def,changes.map(row=>before.has(row.key)?{key:row.key,value:before.get(row.key)}:{key:row.key,value:null,remove:true})));
    }
    for(const row of source.local){
      const before=localStorage.getItem(row.key);
      if(before!==null&&!overwrite){skipped++;continue;}
      localStorage.setItem(row.key,row.value);imported++;
      undo.push(async()=>{if(before===null)localStorage.removeItem(row.key);else localStorage.setItem(row.key,before);});
    }
    return {imported,skipped};
  }catch(error){
    let rollbackFailed=false;
    for(const revert of undo.reverse())try{await revert();}catch{rollbackFailed=true;}
    throw Error(rollbackFailed?'Import interrompu : la restauration automatique est incomplète. Conserve le fichier de sauvegarde et ne ferme pas la source.':'Import interrompu : les données de destination ont été restaurées. Vérifie l’espace libre puis réessaie.');
  }
}
