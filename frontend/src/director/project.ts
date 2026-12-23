export const framings=['Plan d’ensemble','Plan moyen','Plan rapproché','Gros plan','Très gros plan'] as const;
export const moves=['Caméra fixe','Travelling avant lent','Travelling arrière lent','Travelling latéral','Panoramique lent','Épaule légère'] as const;
export const angles=['À hauteur des yeux','Plongée','Contre-plongée','Profil strict à 90°'] as const;
export const lights=['Néons froids diffus','Fenêtre douce latérale','Contre-jour ambré','Clair-obscur','Ciel couvert'] as const;
export const palettes=['Teal désaturé / ambre','Gris froid / vert néon','Argent / noir','Tons terre / miel','Couleurs naturelles'] as const;
export const lenses=[24,35,50,85,105] as const;
export type Quality='fast'|'detailed'|'maximum';
export type Engine='wan'|'kandinsky'|'runway'|'wan_rapid'|'wangp';
export type RunwayModel='gen4.5'|'seedance2_6';
export type RunwayResolution='720p'|'1080p';
export type Format='landscape'|'portrait'|'square';
export type Asset={id:string; kind:'Personnage'|'Décor'|'Accessoire'|'Image'; name:string; notes:string; image?:File; sourceKey?:string};
export type Take={id:string; phase:'queued'|'running'|'stopping'|'completed'|'failed'|'cancelled'; note?:string; created:number; engine:Engine|'archive'; prompt?:string; modelLabel?:string};
export type Shot={wangpSeed?:string;keyCue?:string;rapidVariant?:'q3'|'q4';rapidSeed?:string;animaticSlot?:number;holdSeconds?:number;soundCue?:string;blackFrame?:boolean;kandinskyVariant?:'distill'|'base'; kandinskyLora?:string; kandinskyLoraStrength?:number; kandinskyLoraToken?:string; kandinskySeed?:string; id:string; title:string; action:string; framing:string; angle:string; move:string; lens:number; aperture:string; light:string;
  format:Format; engine:Engine; quality:Quality; seconds:2|3|4|5|8|10; withAudio:boolean; runwayModel?:RunwayModel; runwayResolution?:RunwayResolution; uses:string[]; start?:string; end?:string; sample?:number; selectedTake?:string; approvedTake?:string; takes:Take[]};
export type Scene={id:string; title:string; intent:string; shots:Shot[]};
export type Film={id:string;template?:string; title:string; palette:string; style:string; assets:Asset[]; scenes:Scene[]};
export type Workspace={films:Film[]; filmId:string; sceneId:string; shotId:string};
export const uid=()=>crypto.randomUUID();
export function makeShot(title='Nouveau plan'):Shot {
  return {id:uid(),title,action:'',framing:framings[1],angle:angles[0],move:moves[0],lens:50,aperture:'f/4',light:lights[0],
    format:'landscape',engine:'wangp',quality:'fast',seconds:3,withAudio:false,uses:[],takes:[]};
}
export function makeFilm(title='Sans titre'):Film {
  return {id:uid(),title,palette:palettes[0],style:'Science-fiction réaliste, textures naturelles, tension discrète.',
    assets:[],scenes:[{id:uid(),title:'Scène 01',intent:'',shots:[makeShot()]}]};
}
export function example():Workspace {
  const film=makeFilm('La porte du fond');
  const character:Asset={id:uid(),kind:'Personnage',name:'Mara Vale',notes:'Technicienne de nuit, veste de travail sombre, attitude contenue.'};
  const location:Asset={id:uid(),kind:'Décor',name:'Couloir B',notes:'Couloir administratif désert, moquette grise, néons froids et porte entrouverte au fond.'};
  film.assets=[character,location];
  const scene=film.scenes[0];
  scene.title='L’appel de nuit';
  scene.intent='Rendre inquiétant un couloir banal, sans révéler ce qui se trouve derrière la porte.';
  scene.shots=[
    {...makeShot('Le couloir'),sample:1,action:'Mara s’immobilise face à la porte éclairée. La caméra s’avance doucement, sans coupe.',framing:framings[0],move:moves[1],lens:35,uses:[character.id,location.id]},
    {...makeShot('Mara écoute'),sample:2,action:'Mara tourne lentement la tête. Une voix derrière la porte prononce son prénom.',framing:framings[3],lens:85,light:lights[1],uses:[character.id,location.id]},
    {...makeShot('Sous la porte'),sample:3,action:'Un filet de lumière s’éteint sous la porte. La caméra reste immobile.',framing:framings[4],lens:105,light:lights[2],uses:[location.id]},
  ];
  return {films:[film],filmId:film.id,sceneId:scene.id,shotId:scene.shots[0].id};
}

export const allowedSeconds=(engine:Engine,quality:Quality):Shot['seconds'][]=>engine==='wangp'?[2,3,5,8,10]:engine==='runway'?[4,5,8,10]:engine==='kandinsky'?[2,3,5]:engine==='wan_rapid'?[2,3]:quality==='fast'?[2,3]:[2];
export function withSettings(shot:Shot,patch:Partial<Shot>):Shot {
  const next={...shot,...patch};
  if(next.engine==='wan_rapid'&&next.quality==='maximum')next.quality='fast';
  if(!allowedSeconds(next.engine,next.quality).includes(next.seconds)) next.seconds=next.engine==='runway'?4:2;
  if(next.runwayModel==='gen4.5'&&next.runwayResolution==='1080p')next.runwayResolution='720p';
  return next;
}
export function compilePrompt(film:Film,scene:Scene,shot:Shot) {
  const elements=film.assets.filter(a=>shot.uses.includes(a.id)&&a.kind!=='Image');
  return [
    shot.action.trim(),
    shot.engine==='kandinsky'&&shot.kandinskyLora&&shot.kandinskyLoraToken?.trim(),
    scene.intent.trim()&&'Intention : '+scene.intent.trim(),
    'Caméra : '+[shot.framing,shot.angle,shot.move,shot.lens+' mm',shot.aperture].join(', ')+'.',
    'Lumière : '+shot.light+'. Palette : '+film.palette+'.',
    film.style.trim()&&'Direction artistique : '+film.style.trim(),
    ...elements.map(e=>e.kind+' : '+e.name+(e.notes.trim()?' · '+e.notes.trim():'')),
  ].filter(Boolean).join('\n');
}
export function moveShot(scene:Scene,id:string,delta:-1|1):Scene {
  const shots=[...scene.shots], i=shots.findIndex(shot=>shot.id===id), j=i+delta;
  if(i<0||j<0||j>=shots.length) return scene;
  [shots[i],shots[j]]=[shots[j],shots[i]];
  return {...scene,shots};
}
export function takeLabel(shot:Shot,id:string) {
  return 'Prise '+(shot.takes.length-shot.takes.findIndex(t=>t.id===id));
}
export function approvedMontageClip(film:Film,scene:Scene,shot:Shot) {
  const match=shot.takes.find(t=>t.id===shot.approvedTake&&t.phase==='completed');
  return match?{id:match.id,filmId:film.id,animaticSlot:shot.animaticSlot,title:[film.title,scene.title,shot.title,takeLabel(shot,match.id)].filter(Boolean).join(' · '),
    origin:film.id+'/'+scene.id+'/'+shot.id+'/'+match.id}:undefined;
}
export function archiveUrl(id:string) {return '/api/montage/clips/'+encodeURIComponent(id)+'/video';}
const open=()=>new Promise<IDBDatabase>((resolve,reject)=>{
  const r=indexedDB.open('v-studio-director',1);
  r.onupgradeneeded=()=>r.result.createObjectStore('studio');
  r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
});
export async function readWorkspace(){
  const db=await open();
  try{return await new Promise<Workspace|undefined>((resolve,reject)=>{
    const r=db.transaction('studio').objectStore('studio').get('workspace');
    r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
  });}finally{db.close();}
}
export async function saveWorkspace(workspace:Workspace){
  const db=await open();
  try{await new Promise<void>((resolve,reject)=>{
    const t=db.transaction('studio','readwrite');t.objectStore('studio').put(workspace,'workspace');
    t.oncomplete=()=>resolve();t.onerror=t.onabort=()=>reject(t.error);
  });}finally{db.close();}
}
