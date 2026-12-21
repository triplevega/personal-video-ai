import { normalizeVoxels } from './stage-voxels';
import type { VoxelMap } from './stage-voxels';
export type Format = 'landscape' | 'square' | 'portrait';
export type Point = { x: number; y: number; z: number };
export type Camera = { position: Point; target: Point; fov: number; roll?:number };
export const materials = {
  concrete:{label:'Béton',color:'#717981',roughness:.92},
  plaster:{label:'Plâtre peint',color:'#b9b8ad',roughness:.83},
  oak:{label:'Bois',color:'#947451',roughness:.78},
  steel:{label:'Acier',color:'#728894',roughness:.26},
  tile:{label:'Carrelage',color:'#789192',roughness:.39},
  slate:{label:'Ardoise',color:'#3f535a',roughness:.88},
} as const;
export type Material = keyof typeof materials;
export const kinds = {
  actor:'Personnage',box:'Bloc de décor',wall:'Mur',door:'Passage',window:'Fenêtre',column:'Pilier',table:'Table',specimen:'Silhouette couchée',
} as const;
export type Kind = keyof typeof kinds;
export type Sizes = {width:number;height:number;depth:number};
export const defaults: Record<Kind, Sizes & {material:Material}> = {
  actor:{width:.68,height:1.75,depth:.46,material:'concrete'},
  box:{width:1.1,height:.88,depth:.92,material:'steel'},
  wall:{width:4.2,height:2.7,depth:.26,material:'slate'},
  door:{width:3.1,height:2.75,depth:.22,material:'concrete'},
  window:{width:3.7,height:2.75,depth:.23,material:'plaster'},
  column:{width:.65,height:2.85,depth:.65,material:'concrete'},
  table:{width:1.75,height:.82,depth:.85,material:'oak'},
  specimen:{width:2.18,height:.66,depth:1.03,material:'oak'},
};
export type Prop = Sizes & { id:string; kind:Kind; name:string; x:number; z:number; angle:number; elevation:number; material:Material };
export type Lighting = { key:Point; color:string; fillColor:string; strength:number; fill:number; fog:number };
export type Shot = { id:string; name:string; format:Format; objects:Prop[]; camera:Camera; lighting:Lighting; floor:Material; voxels:VoxelMap };
export type Stage = { active: string; shots: Shot[] };
export const stageKey = 'v-studio:3d-stage:1';
export const formats: Record<Format, {label:string;width:number;height:number}> = {
  landscape:{label:'Paysage · 16:9',width:1280,height:720},
  square:{label:'Carré · 1:1',width:768,height:768},
  portrait:{label:'Portrait · 9:16',width:720,height:1280},
};
export const maxObjects = 28;
export const maxShots = 24;
export const clamp = (n:number,min:number,max:number)=>Math.min(max,Math.max(min,n));
export const coord = (n:number)=>Math.round(clamp(n,-7,7)*10)/10;
export const radians = (n:number)=>n*Math.PI/180;
const id = ()=>crypto.randomUUID();

export function newObject(kind:Kind,count:number):Prop {
  return {...defaults[kind],id:id(),kind,name:kinds[kind]+' '+(count+1),x:coord(count%5*.8-1.6),z:coord(1-Math.floor(count/5)),angle:0,elevation:0};
}
export function defaultLighting():Lighting {
  return {key:{x:-2.3,y:3.4,z:3.2},color:'#fff1df',fillColor:'#96aebc',strength:1.2,fill:.55,fog:.08};
}
export function exampleShot(name='Plan 01'):Shot {
  const subject={...newObject('actor',0),name:'Personnage A',x:0,z:0};
  const obj={...newObject('box',1),name:'Bloc de décor',x:1.75,z:-.85};
  const wall={...newObject('wall',2),name:'Mur du fond',x:0,z:-2.8};
  return {id:id(),name,format:'landscape',objects:[subject,obj,wall],floor:'slate',voxels:{},lighting:defaultLighting(),camera:{
    position:{x:2.1,y:1.55,z:4.7},target:{x:0,y:1.01,z:0},fov:37,
  }};
}
export function duplicateShot(shot:Shot,name:string):Shot {
  return {...shot,id:id(),name,lighting:{...shot.lighting,key:{...shot.lighting.key}},voxels:{...shot.voxels},objects:shot.objects.map(item=>({...item,id:id()}))};
}
export function preset(shot:Shot,selected:Prop|undefined,type:'wide'|'medium'|'close'):Camera {
  const focus=selected?.kind==='actor'?selected:shot.objects.find(item=>item.kind==='actor');
  const angle=radians((focus?.angle??0)+(type==='wide'?23:12));
  const dist=type==='wide'?4.8:type==='medium'?2.65:1.4;
  const height=Math.min(5.8,(focus?.elevation??0)+(type==='wide'?1:type==='medium'?1.29:1.65));
  const x=focus?.x??0,z=focus?.z??0;
  let px=coord(x+Math.sin(angle)*dist),pz=coord(z+Math.cos(angle)*dist);
  if(Math.hypot(px-x,pz-z)<dist*.65){px=coord(x-Math.sin(angle)*dist);pz=coord(z-Math.cos(angle)*dist);}
  return {position:{x:px,y:height+.10,z:pz},target:{x,y:height,z},fov:type==='wide'?40:34};
}

function record(value:unknown):Record<string,unknown> {
  if(value&&typeof value==='object'&&!Array.isArray(value))return value as Record<string,unknown>;
  return {};
}
const own=(values:object,key:unknown):key is string=>typeof key==='string'&&Object.hasOwn(values,key);
const number=(value:unknown,fallback:number,min:number,max:number)=>
  typeof value==='number'&&Number.isFinite(value)?clamp(value,min,max):fallback;
const color=(value:unknown,fallback:string)=>typeof value==='string'&&/^#[a-f\d]{6}$/i.test(value)?value:fallback;
function point(value:unknown,fallback:Point,minY:number):Point {
  const p=record(value);
  return {x:number(p.x,fallback.x,-7,7),y:number(p.y,fallback.y,minY,6),z:number(p.z,fallback.z,-7,7)};
}
function readLight(value:unknown):Lighting {
  const d=defaultLighting(),l=record(value);
  return {key:point(l.key,d.key,.2),color:color(l.color,d.color),fillColor:color(l.fillColor,d.fillColor),
    strength:number(l.strength,d.strength,0,2.4),fill:number(l.fill,d.fill,0,1.2),fog:number(l.fog,d.fog,0,.8)};
}
function readShot(value:unknown):Shot|undefined {
  const data=record(value);
  if(typeof data.id!=='string'||typeof data.name!=='string'||!Array.isArray(data.objects))return;
  const camera=record(data.camera);
  const position=point(camera.position,{x:2,y:2,z:5},.15),target=point(camera.target,{x:0,y:1,z:0},0);
  const objects:Prop[]=[];
  for(const entry of data.objects.slice(0,maxObjects)){
    const item=record(entry);
    if(typeof item.id!=='string'||typeof item.name!=='string'||!own(kinds,item.kind)||objects.some(o=>o.id===item.id))continue;
    const kind=item.kind as Kind,d=defaults[kind];
    objects.push({id:item.id,name:item.name.slice(0,48),kind,x:number(item.x,0,-7,7),z:number(item.z,0,-7,7),
      angle:number(item.angle,0,-180,180),elevation:number(item.elevation,0,0,5),width:number(item.width,d.width,.2,9),height:number(item.height,d.height,.3,5),
      depth:number(item.depth,d.depth,.1,4),material:own(materials,item.material)?item.material as Material:d.material});
  }
  return {id:data.id,name:data.name.slice(0,72), format:own(formats,data.format)?data.format as Format:'landscape',
    objects,camera:{position,target,fov:number(camera.fov,38,18,85),roll:number(camera.roll,0,-180,180)},lighting:readLight(data.lighting),
    floor:own(materials,data.floor)?data.floor as Material:'slate',voxels:normalizeVoxels(data.voxels)};
}
export function readStage():{stage:Stage;locked:boolean} {
  const original=exampleShot();const fallback={active:original.id,shots:[original]};
  try {
    const raw=localStorage.getItem(stageKey);
    if(!raw)return {stage:fallback,locked:false};
    const parsed=record(JSON.parse(raw));
    if(!Array.isArray(parsed.shots))throw Error('Invalid stage');
    const shots=parsed.shots.slice(0,maxShots).flatMap(entry=>{const shot=readShot(entry);return shot?[shot]:[];})
      .filter((shot,index,list)=>list.findIndex(item=>item.id===shot.id)===index);
    if(!shots.length)throw Error('Empty stage');
    return {stage:{shots,active:shots.find(s=>s.id===parsed.active)?.id??shots[0].id},locked:false};
  }catch{return {stage:fallback,locked:true};}
}
