export type Format = 'landscape' | 'square' | 'portrait';
export type Kind = 'actor' | 'box' | 'wall';
export type Point = { x: number; y: number; z: number };
export type Camera = { position: Point; target: Point; fov: number };
export type Prop = { id: string; kind: Kind; name: string; x: number; z: number; angle: number };
export type Shot = { id: string; name: string; format: Format; objects: Prop[]; camera: Camera };
export type Stage = { active: string; shots: Shot[] };
export const stageKey = 'v-studio:3d-stage:1';
export const formats: Record<Format, { label: string; width: number; height: number }> = {
  landscape: {label:'Paysage · 16:9',width:1280,height:720},
  square: {label:'Carré · 1:1',width:768,height:768},
  portrait: {label:'Portrait · 9:16',width:720,height:1280},
};
export const kinds: Record<Kind, string> = {actor:'Personnage',box:'Bloc de décor',wall:'Mur'};
export const maxObjects = 18;
export const maxShots = 24;
export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
export const coord = (n: number) => Math.round(clamp(n,-7,7)*10)/10;
export const radians = (n: number) => n * Math.PI / 180;
const id = () => crypto.randomUUID();

export function newObject(kind: Kind, count: number): Prop {
  return {id:id(),kind,name:kinds[kind]+' '+(count+1),x:coord(count%5*.8-1.6),z:coord(1-Math.floor(count/5)),angle:0};
}

export function exampleShot(name = 'Plan 01'): Shot {
  const subject = {...newObject('actor',0),name:'Personnage A',x:0,z:0};
  const obj = {...newObject('box',1),name:'Bloc de décor',x:1.75,z:-.85};
  const wall = {...newObject('wall',2),name:'Mur du fond',x:0,z:-2.8};
  return {id:id(), name, format:'landscape', objects:[subject,obj,wall], camera:{
    position:{x:2.1,y:1.55,z:4.7}, target:{x:0,y:1.01,z:0}, fov:37,
  }};
}
export function duplicateShot(shot: Shot, name: string): Shot {
  return {...shot,id:id(),name,objects:shot.objects.map(item=>({...item,id:id()}))};
}
export function preset(shot: Shot, selected: Prop | undefined, type: 'wide' | 'medium' | 'close'): Camera {
  const focus = selected?.kind === 'actor' ? selected : shot.objects.find(item=>item.kind==='actor');
  const angle = radians((focus?.angle??0) + (type==='wide'?23:12));
  const dist = type==='wide'?4.8:type==='medium'?2.65:1.4;
  const height = type==='wide'?1:type==='medium'?1.29:1.65;
  const x = focus?.x??0, z = focus?.z??0;
  let px = coord(x + Math.sin(angle)*dist), pz = coord(z + Math.cos(angle)*dist);
  // If the actor is at an edge, use the other side when a camera preset would be too close.
  if (Math.hypot(px-x,pz-z)<dist*.65) {
    px=coord(x-Math.sin(angle)*dist); pz=coord(z-Math.cos(angle)*dist);
  }
  return {position:{x:px,y:height+.10,z:pz}, target:{x,y:height,z}, fov:type==='wide'?40:34};
}

function record(value: unknown): Record<string, unknown> {
  if (value && typeof value==='object' && !Array.isArray(value)) return value as Record<string, unknown>;
  return {};
}
const own = (values: object, key: unknown): key is string => typeof key === 'string' && Object.hasOwn(values,key);
const number = (value: unknown, fallback: number, min: number, max: number) =>
  typeof value==='number' && Number.isFinite(value) ? clamp(value,min,max) : fallback;
function point(value: unknown, fallback: Point, minY: number): Point {
  const p=record(value);
  return {x:number(p.x,fallback.x,-7,7),y:number(p.y,fallback.y,minY,6),z:number(p.z,fallback.z,-7,7)};
}
function readShot(value: unknown): Shot | undefined {
  const data=record(value);
  if (typeof data.id!=='string' || typeof data.name!=='string' || !Array.isArray(data.objects)) return;
  const camera=record(data.camera);
  const position=point(camera.position,{x:2,y:2,z:5},.15), target=point(camera.target,{x:0,y:1,z:0},0);
  const objects: Prop[]=[];
  for(const entry of data.objects.slice(0,maxObjects)) {
    const item=record(entry);
    if(typeof item.id!=='string'||typeof item.name!=='string'||!own(kinds,item.kind)||objects.some(o=>o.id===item.id)) continue;
    objects.push({id:item.id,name:item.name.slice(0,48),kind:item.kind as Kind,x:number(item.x,0,-7,7),z:number(item.z,0,-7,7),angle:number(item.angle,0,-180,180)});
  }
  return {id:data.id,name:data.name.slice(0,72), format:own(formats,data.format)?data.format as Format:'landscape',
    objects,camera:{position,target,fov:number(camera.fov,38,18,85)}};
}
export function readStage(): {stage: Stage; locked: boolean} {
  const original=exampleShot();
  const fallback={active:original.id,shots:[original]};
  try {
    const raw=localStorage.getItem(stageKey);
    if(!raw) return {stage:fallback,locked:false};
    const parsed=record(JSON.parse(raw));
    if(!Array.isArray(parsed.shots)) throw Error('Invalid stage');
    const shots=parsed.shots.slice(0,maxShots).flatMap(entry=>{const shot=readShot(entry);return shot?[shot]:[];})
      .filter((shot,index,list)=>list.findIndex(item=>item.id===shot.id)===index);
    if(!shots.length) throw Error('Empty stage');
    return {stage:{shots,active:shots.find(s=>s.id===parsed.active)?.id??shots[0].id},locked:false};
  } catch { return {stage:fallback,locked:true}; }
}
