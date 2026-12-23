import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
async function bundle(name){
 const result=await build({entryPoints:[fileURLToPath(new URL('../src/director/'+name+'.ts',import.meta.url))],bundle:true,format:'esm',write:false});
 return import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'));
}
const { allowedSeconds, compilePrompt, example, moveShot, withSettings }=await bundle('project');
const { renderShot }=await bundle('engine');
test('show only valid durations and preserve an unaffected plan',()=>{
 const film=example().films[0], scene=film.scenes[0], shot=scene.shots[0];
 assert.deepEqual(allowedSeconds('wan','fast'),[2,3]);
 assert.equal(withSettings({...shot,engine:'kandinsky',seconds:5},{engine:'wan'}).seconds,2);
 assert.equal(moveShot(scene,shot.id,-1),scene);
 assert.equal(moveShot(scene,shot.id,1).shots[1],shot);
});
test('pass chosen look and prompt elements without attaching demo pictures',async t=>{
 const film=example().films[0], scene=film.scenes[0], shot=scene.shots[0];
 const calls=[];
 t.mock.method(globalThis,'fetch',async (route,input)=>{
  calls.push([route,JSON.parse(input.body)]);
  return Response.json({prompt_id:'0bf0f8e9-e234-4dc4-9b51-88c63c02a437'});
 });
 assert.match(compilePrompt(film,scene,shot),/35 mm.*\nLumière/);
 assert.match(compilePrompt(film,scene,shot),/Mara Vale/);
 assert.doesNotMatch(compilePrompt(film,scene,{...shot,uses:[]}),/Personnage : Mara Vale/);
 const task=await renderShot(film,scene,shot);
 assert.equal(task.phase,'queued');
 assert.equal(calls.length,1);
 assert.equal(calls[0][0],'/api/wangp/generate');
 assert.equal(task.engine,'wangp');
 assert.equal(calls[0][1].duration_seconds,3);
 assert.equal(calls[0][1].start_image,undefined);
});
test('block unsupported Kandinsky end frame before uploads',async t=>{
 const film=example().films[0], scene=film.scenes[0], shot=scene.shots[0];
 const mock=t.mock.method(globalThis,'fetch',async()=>{throw new Error('should not call');});
 await assert.rejects(renderShot(film,scene,{...shot,engine:'kandinsky',start:'a',end:'b'}),/ne prend pas d’image de fin/);
 assert.equal(mock.mock.callCount(),0);
});

test('Kandinsky LoRA, trigger and comparison seed stay on local Kandinsky renders',async t=>{
 const film=example().films[0], scene=film.scenes[0];
 const loraId='ed1eb68813474b08b425459a--mara-k6.safetensors';
 const shot=withSettings(scene.shots[0],{engine:'kandinsky',kandinskyLora:loraId,kandinskyLoraStrength:0.65,kandinskyLoraToken:'mara_k6',kandinskySeed:'0'});
 const calls=[];
 t.mock.method(globalThis,'fetch',async (route,input)=>{
  calls.push([route,JSON.parse(input.body)]);
  return Response.json({prompt_id:'0bf0f8e9-e234-4dc4-9b51-88c63c02a437'});
 });
 await renderShot(film,scene,shot);
 await renderShot(film,scene,withSettings(shot,{engine:'wan'}));
 assert.equal(calls[0][0],'/api/kandinsky/generate');
 assert.equal(calls[0][1].lora_id,loraId);
 assert.equal(calls[0][1].lora_strength,0.65);
 assert.equal(calls[0][1].seed,0);
 assert.match(calls[0][1].prompt,/mara_k6/);
 assert.equal(calls[1][0],'/api/director/wan');
 assert.equal(calls[1][1].lora_id,undefined);
 assert.equal(calls[1][1].seed,undefined);
 assert.doesNotMatch(calls[1][1].prompt,/mara_k6/);
});

test('only the explicitly approved, completed take is transferable',async()=>{
 const {approvedMontageClip,makeShot}=await bundle('project');
 const film=example().films[0], scene=film.scenes[0];
 const shot={...makeShot('Mara écoute'),selectedTake:'first',takes:[
  {id:'first',phase:'completed',created:2,engine:'runway'},
  {id:'second',phase:'completed',created:1,engine:'kandinsky'},
  {id:'pending',phase:'running',created:0,engine:'wan'}
 ]};
 assert.equal(approvedMontageClip(film,scene,shot),undefined);
 assert.equal(approvedMontageClip(film,scene,{...shot,approvedTake:'pending'}),undefined);
 const delivery=approvedMontageClip(film,scene,{...shot,approvedTake:'second'});
 assert.equal(delivery.id,'second');
 assert.match(delivery.title,/Mara écoute · Prise 2$/);
 assert.equal(delivery.origin,[film.id,scene.id,shot.id,'second'].join('/'));
 assert.doesNotMatch(delivery.title,/first/);
});

test('Wan Rapid preflight and its own endpoint do not fall back to Wan 5B',async t=>{
 const film=example().films[0], scene=film.scenes[0];
 const shot={...scene.shots[0],engine:'wan_rapid',start:film.assets[0].id,rapidVariant:'q3',rapidSeed:'123'};
 film.assets[0].image=new File([new Uint8Array([0])],'test.png',{type:'image/png'});
 const calls=[];
 t.mock.method(globalThis,'fetch',async (route,options)=>{
   calls.push([route,options?.body]);
   if(route.startsWith('/api/wan-rapid/status'))return Response.json({ready:true,missing:[]});
   if(route.startsWith('/api/images'))return Response.json({name:'personal-video-ai-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png'});
   return Response.json({prompt_id:'0bf0f8e9-e234-4dc4-9b51-88c63c02a437'});
 });
 await assert.rejects(renderShot(film,scene,{...shot,start:undefined}),/image de départ/);
 await assert.rejects(renderShot(film,scene,{...shot,end:shot.start}),/image de fin/);
 assert.equal(calls.length,0);
 const take=await renderShot(film,scene,shot);
 assert.equal(take.engine,'wan_rapid');
 assert.deepEqual(calls.map(c=>c[0]),['/api/wan-rapid/status?variant=q3','/api/images?provider=director','/api/wan-rapid/generate']);
 assert.equal(JSON.parse(calls.at(-1)[1]).seed,123);
});

test('the first breath delivers a 90-second editable episode without submitting renders',async t=>{
 const {makeEpisode,episodeTemplate}=await bundle('episode');
 const calls=[];
 t.mock.method(globalThis,'fetch',async (route,options)=>{
   calls.push([route,options?.method]);
   return new Response(new Uint8Array([255,216,255,1]),{headers:{'Content-Type':'image/jpeg'}});
 });
 const episode=await makeEpisode();
 assert.equal(episode.template,episodeTemplate);
 assert.equal(episode.scenes.length,5);
 const shots=episode.scenes.flatMap(s=>s.shots);
 assert.equal(shots.length,15);
 assert.equal(shots.reduce((sum,s)=>sum+s.holdSeconds,0),90);
 assert.equal(shots.filter(s=>s.blackFrame).length,1);
 assert.ok(shots.slice(0,-1).every(s=>s.keyCue && s.soundCue && s.takes.length===0));
 assert.equal(shots.filter(s=>s.start).length,2);
 assert.equal(new Set(shots.map(s=>s.id)).size,15);
 assert.deepEqual(calls.map(c=>c[0]),['/projets/la-serrure/3.jpg','/projets/la-serrure/4.jpg']);
 assert.ok(calls.every(c=>!c[1]));
});

test('missing private concepts do not prevent creating the episode',async t=>{
 const {makeEpisode}=await bundle('episode');
 t.mock.method(globalThis,'fetch',async()=>new Response(null,{status:404}));
 const episode=await makeEpisode();
 assert.deepEqual(episode.assets,[]);
 assert.equal(episode.scenes.flatMap(s=>s.shots).length,15);
});

test('WanGP two keyframes use only its local bridge and preserve seed',async t=>{
 const film=example().films[0], scene=film.scenes[0];
 const a=new File(['a'],'a.png',{type:'image/png'}), b=new File(['b'],'b.png',{type:'image/png'});
 film.assets.push({id:'a',kind:'Image',name:'a',notes:'',image:a},{id:'b',kind:'Image',name:'b',notes:'',image:b});
 const calls=[];
 t.mock.method(globalThis,'fetch',async(route,input)=>{
  calls.push([route,input.body]);
  return Response.json(route==='/api/wangp/images'?{name:input.body.name}:{prompt_id:'0bf0f8e9-e234-4dc4-9b51-88c63c02a437'});
 });
 await renderShot(film,scene,{...scene.shots[0],engine:'wangp',start:'a',end:'b',seconds:5,wangpSeed:'12'});
 assert.deepEqual(calls.map(x=>x[0]),['/api/wangp/images','/api/wangp/images','/api/wangp/generate']);
 const body=JSON.parse(calls[2][1]);assert.equal(body.start_image,'a.png');assert.equal(body.end_image,'b.png');assert.equal(body.seed,12);assert.equal(body.duration_seconds,5);
});
