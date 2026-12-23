import { allowedSeconds, compilePrompt } from './project';
import type { Film, Scene, Shot, Take } from './project';

export async function json<T>(url:string,options?:RequestInit):Promise<T> {
  const r=await fetch(url,options), j=await r.json().catch(()=>({}));
  if(!r.ok) throw new Error(typeof j.detail==='string'?j.detail:'Le service local ne répond pas ou refuse ces réglages.');
  return j as T;
}

export async function renderShot(film:Film,scene:Scene,shot:Shot) {
  if(shot.engine==='runway') throw new Error('Confirme le rendu payant avant d’envoyer quoi que ce soit.');
  if(!shot.action.trim()) throw new Error('Décris l’action du plan avant de le lancer.');
  const prompt=compilePrompt(film,scene,shot);
  if(prompt.length>4000) throw new Error('Le texte de réalisation dépasse 4 000 caractères. Raccourcis la description ou les éléments liés.');
  if(!allowedSeconds(shot.engine,shot.quality).includes(shot.seconds)) throw new Error('La durée n’est pas disponible avec cette qualité.');
  if(shot.end && !shot.start) throw new Error('Ajoute d’abord une image de départ.');
  if(shot.end && shot.engine==='kandinsky') throw new Error('Ce workflow Kandinsky ne prend pas d’image de fin. Choisis Wan ou retire-la.');
  const rapid=shot.engine==='wan_rapid', wangp=shot.engine==='wangp';
  if(rapid&&!shot.start)throw new Error('Wan Rapid a besoin d’une image de départ.');
  if(rapid&&shot.end)throw new Error('Wan Rapid ne prend pas d’image de fin. Retire-la dans Images clés.');
  const rawSeed=(shot.engine==='kandinsky'?shot.kandinskySeed:rapid?shot.rapidSeed:wangp?shot.wangpSeed:undefined)?.trim();
  const seed=rawSeed?Number(rawSeed):undefined;
  if(seed!==undefined&&(!Number.isInteger(seed)||seed<0||seed>4294967295))throw new Error('Choisis une graine entière de 0 à 4 294 967 295.');
  const variant=shot.rapidVariant??'q3';
  if(rapid){
    const status=await json<{ready:boolean;missing:string[]}>('/api/wan-rapid/status?variant='+variant);
    if(!status.ready)throw new Error('À installer dans ComfyUI : '+status.missing.join(', '));
  }
  async function upload(id:string|undefined){
    if(!id) return undefined;
    const file=film.assets.find(asset=>asset.id===id)?.image;
    if(!file) throw new Error('Cette image n’est plus dans le projet.');
    const provider=shot.engine==='kandinsky'?'kandinsky':'director';
    return (await json<{name:string}>(wangp?'/api/wangp/images':'/api/images?provider='+provider,{method:'POST',headers:{'Content-Type':file.type},body:file})).name;
  }
  const start_image=await upload(shot.start), end_image=await upload(shot.end);
  const body={prompt, start_image, video_format:shot.format, duration_seconds:shot.seconds, quality:shot.quality,
    ...(wangp?{end_image,seed}:shot.engine==='wan'?{end_image}:rapid?{variant,seed}:{with_audio:shot.withAudio,seed,...(shot.kandinskyVariant==='base'?{variant:'base'}:{}),...(shot.kandinskyLora?{lora_id:shot.kandinskyLora,lora_strength:shot.kandinskyLoraStrength??0.8}:{})})};
  const {prompt_id}=await json<{prompt_id:string}>(wangp?'/api/wangp/generate':shot.engine==='wan'?'/api/director/wan':rapid?'/api/wan-rapid/generate':'/api/kandinsky/generate',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
  });
  if(!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(prompt_id)) throw new Error('Le moteur n’a pas donné de numéro de rendu valide.');
  return {id:prompt_id,phase:'queued',created:Date.now(),engine:shot.engine,prompt,...(wangp?{modelLabel:'WanGP · LTX-2.5 22B Distilled'}:{}),...(rapid?{modelLabel:'Wan Rapid I2V · '+(variant==='q4'?'Q4_K':'Q3_K')}:{}),...(shot.engine==='kandinsky'&&shot.kandinskyLora?{modelLabel:'Kandinsky · LoRA '+shot.kandinskyLora.split('--')[1]?.replace('.safetensors','').replaceAll('-',' ')+' · '+(shot.kandinskyLoraStrength??0.8)}:{})} satisfies Take;
}
