import { formats, limits } from './lora-project';
import type { Reference } from './lora-project';

export const views = {
  front:{label:'Face',caption:'front view, upper body'},
  'three-quarter':{label:'Trois-quarts',caption:'three-quarter view, upper body'},
  left:{label:'Profil gauche',caption:'left profile, upper body'},
  right:{label:'Profil droit',caption:'right profile, upper body'},
  rear:{label:'Dos',caption:'rear view, full body'},
  full:{label:'En pied',caption:'full-body three-quarter view'},
} as const;
export type View = keyof typeof views;
export const viewKeys = Object.keys(views) as View[];
export const moods = {neutral:'Neutre',window:'Lumière de fenêtre',office:'Éclairage de bureau'} as const;
export type Mood = keyof typeof moods;
export const proposals = ['Fidèle au dessin','Textures réalistes','Usure légère'] as const;
export type Input = {name:string;png:Blob};
export type Result = {id:string;png:Blob;mood:Mood};
export type Slot = {latest?:Result;kept?:Result;guide?:Input;mood?:Mood};
export type DesignDraft = {
  id:string;source?:Input;extra?:Input;notes:string;
  proposals:(Result|null)[];master?:Result;views:Partial<Record<View,Slot>>;selected:string[];
};
export const newDesign = ():DesignDraft => ({id:crypto.randomUUID(),notes:'',proposals:[null,null,null],views:{},selected:[]});
export const MAX_NOTES=600;
const srcSize = 640;

export async function prepImage(blob:Blob,name:string):Promise<Input> {
  if(!formats[blob.type]||!blob.size||blob.size>limits.file)throw Error('Choisis un PNG, JPEG ou WebP de 10 Mo maximum. Depuis Krita ou Photoshop, exporte d’abord un PNG.');
  const bitmap=await createImageBitmap(blob).catch(()=>{throw Error('Ce fichier ne peut pas être ouvert comme image.');});
  try {
    const canvas=document.createElement('canvas');
    const scale=Math.min(1,srcSize/Math.max(bitmap.width,bitmap.height));
    const w=Math.max(1,Math.round(bitmap.width*scale)),h=Math.max(1,Math.round(bitmap.height*scale));
    canvas.width=Math.max(32,Math.ceil(w/16)*16);canvas.height=Math.max(32,Math.ceil(h/16)*16);
    const ctx=canvas.getContext('2d',{alpha:false});
    if(!ctx)throw Error('Impossible de préparer la référence.');
    ctx.fillStyle='#FFFFFF';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(bitmap,(canvas.width-w)/2,(canvas.height-h)/2,w,h);
    const png=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(data=>data?resolve(data):reject(Error('Impossible de préparer le PNG.')),'image/png'));
    return {name,png};
  } finally {bitmap.close();}
}
const pendingUploads=new WeakMap<Blob,string>();

async function json(response:Response, fallback:string) {
  const payload=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(typeof payload.detail==='string'?payload.detail:fallback);
  return payload;
}
async function upload(item:Input, signal:AbortSignal) {
  const stored=pendingUploads.get(item.png);
  if(stored)return stored;
  const response=await fetch('/api/design/references',{method:'POST',headers:{'Content-Type':'image/png'},body:item.png,signal});
  const result=await json(response,'Le studio ne peut pas envoyer cette référence à ComfyUI.');
  if(typeof result.name!=='string'||!/^ref-[0-9a-f]{64}\.png$/.test(result.name))throw Error('ComfyUI n’a pas confirmé la référence.');
  pendingUploads.set(item.png,result.name);
  return result.name;
}
async function wait(ms:number,signal:AbortSignal) {
  return new Promise<void>((ok,reject)=>{
    if(signal.aborted){reject(signal.reason);return;}
    const cancel=()=>{clearTimeout(timer);reject(signal.reason);};
    const timer=window.setTimeout(()=>{signal.removeEventListener('abort',cancel);ok();},ms);
    signal.addEventListener('abort',cancel,{once:true});
  });
}
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export async function renderDesign(draft:DesignDraft,signal:AbortSignal,options:{proposal:number}|{view:View}):Promise<Result> {
  if(!draft.source)throw Error('Importe ton dessin avant de lancer un rendu.');
  const view='view' in options?options.view:null;
  if(view&&!draft.master)throw Error('Valide une référence maître avant de créer les vues.');
  const slot=view?draft.views[view]:undefined;
  const mood=slot?.mood??'neutral';
  const source=await upload(draft.source,signal);
  let master:string|undefined;
  if(view&&draft.master){
    master=await upload({name:'reference-maitre.png',png:draft.master.png},signal);
  }
  const guide=slot?.guide ? await upload(slot.guide,signal) : undefined;
  const extra=!guide&&draft.extra?await upload(draft.extra,signal):undefined;
  if(guide&&(guide===source||guide===master))throw Error('Choisis un croquis différent pour guider cet angle.');
  return queueDesign({source,master,extra,angle_guide:guide,angle:view,notes:draft.notes,
    mood,proposal:'proposal' in options?options.proposal:0},mood,signal);
}

export async function renderPhotoView(sourcePhoto:Input,photos:Input[],view:View,mood:Mood,notes:string,signal:AbortSignal) {
  const source=await upload(sourcePhoto,signal);
  const identity_refs:string[]=[];
  for(const photo of photos){
    const ref=await upload(photo,signal);
    if(ref!==source&&!identity_refs.includes(ref))identity_refs.push(ref);
  }
  return queueDesign({mode:'photo',source,identity_refs,angle:view,notes,mood},mood,signal);
}

async function queueDesign(params:Record<string,unknown>,mood:Mood,signal:AbortSignal):Promise<Result> {
  const reply=await json(await fetch('/api/design/generate',{
    method:'POST',headers:{'Content-Type':'application/json'},signal,body:JSON.stringify({
      ...params,seed:crypto.getRandomValues(new Uint32Array(1))[0],
    }),
  }),'Impossible de demander la génération à ComfyUI.');
  if(typeof reply.job_id!=='string'||!uuid.test(reply.job_id))throw Error('Identifiant de rendu invalide.');
  const url='/api/design/jobs/'+reply.job_id;
  const deadline=Date.now()+10*60*1000;
  let delay=0,transient=0;
  while(Date.now()<deadline){
    await wait(delay,signal);delay=1300;
    const response=await fetch(url,{signal});
    if(response.status===502&&++transient<4)continue;
    const state=await json(response,'Impossible de suivre le rendu ComfyUI.');
    transient=0;
    if(state.status==='failed')throw Error(typeof state.detail==='string'?state.detail:'Le rendu a échoué.');
    if(state.status!=='ready')continue;
    const image=await fetch(url+'/image',{signal});
    if(!image.ok)await json(image,'Image générée indisponible.');
    const png=await image.blob();
    if(png.type!=='image/png'||!png.size||png.size>limits.file)throw Error('La vue générée ne correspond pas à un PNG utilisable.');
    try{const bitmap=await createImageBitmap(png);bitmap.close();}
    catch{throw Error('Le PNG généré ne peut pas être ouvert.');}
    return {png,id:reply.job_id,mood};
  }
  throw Error('Le rendu prend plus de dix minutes. Vérifie la file d’attente dans ComfyUI avant de relancer.');
}

function caption(view:View|'master',mood:Mood) {
  const lightning={neutral:'neutral background, soft light',window:'window light, light indoor background',office:'overhead lighting, dark indoor background'};
  return 'photorealistic character photograph, '+(view==='master'?'three-quarter portrait':views[view].caption)+', '+lightning[mood];
}
export function readyReferences(draft:DesignDraft) {
  const result:{image:Result;view:View|'master';label:string}[]=[];
  if(draft.master)result.push({image:draft.master,view:'master',label:'Référence maître'});
  for(const view of viewKeys){
    const image=draft.views[view]?.kept;
    if(image)result.push({image,view,label:views[view].label});
  }
  return result;
}
export function designRefs(draft:DesignDraft,existing:Set<string>):Reference[] {
  return readyReferences(draft).filter(({image})=>draft.selected.includes(image.id)&&!existing.has(image.id))
    .map(({image,view})=>({
      id:image.id,file:new File([image.png],`design-${view}-${image.id.slice(0,8)}.png`,{type:'image/png'}),
      caption:caption(view,image.mood),
    }));
}
