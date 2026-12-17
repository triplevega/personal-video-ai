import { formats, radians } from './stage-model';
import type { Camera, Point, Prop, Shot } from './stage-model';

type Face = { points: Point[]; fill: string };
type Projected = { x: number; y: number };
const vec = (x: number,y: number,z: number): Point=>({x,y,z});
const sub = (a:Point,b:Point) => vec(a.x-b.x,a.y-b.y,a.z-b.z);
const dot = (a:Point,b:Point) => a.x*b.x+a.y*b.y+a.z*b.z;
const cross = (a:Point,b:Point) => vec(a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x);
const len = (p:Point) => Math.hypot(p.x,p.y,p.z);
const unit = (p:Point) => {const a=len(p)||1;return vec(p.x/a,p.y/a,p.z/a);};
const near = .16;
const light = unit(vec(.35,.8,.55));
const rgb = (color:string,amount:number) => {
  const n=Number.parseInt(color.slice(1),16);
  return 'rgb('+[n>>16,(n>>8)&255,n&255].map(channel=>Math.min(255,Math.round(channel*amount))).join(',')+')';
};
export function limitsFor(canvas:HTMLCanvasElement) {
  return canvas.getContext('2d');
}
function volume(object: Prop, center:Point, width:number,height:number,depth:number,fill:string): Face[] {
  const x=width/2,y=height/2,z=depth/2;
  const theta=radians(object.angle), c=Math.cos(theta), s=Math.sin(theta);
  const corners=[vec(-x,-y,-z),vec(x,-y,-z),vec(x,y,-z),vec(-x,y,-z),vec(-x,-y,z),vec(x,-y,z),vec(x,y,z),vec(-x,y,z)].map(p=>{
    const a=p.x+center.x,b=p.z+center.z;
    return vec(object.x+a*c+b*s,p.y+center.y,object.z-a*s+b*c);
  });
  const faces=[[3,2,1,0],[4,5,6,7],[0,1,5,4],[7,6,2,3],[1,2,6,5],[4,7,3,0]];
  return faces.map(indices=>{
    const points=indices.map(i=>corners[i]);
    const normal=unit(cross(sub(points[1],points[0]),sub(points[2],points[0])));
    return {points,fill:rgb(fill,.75+.33*Math.max(0,dot(normal,light)))};
  });
}
function mesh(object:Prop,index:number) {
  const v=(x:number,y:number,z:number,w:number,h:number,d:number,c:string)=>volume(object,vec(x,y,z),w,h,d,c);
  if(object.kind==='wall') return v(0,1.35,0,4.2,2.7,.26,'#405864');
  if(object.kind==='box') return v(0,.44,0,1.1,.88,.92,'#677f85');
  const cloth=['#65b9a2','#bd925b','#799ac8','#aa88af'][index%4];
  return [
    ...v(-.12,.36,0,.19,.68,.22,'#425463'),...v(.12,.36,0,.19,.68,.22,'#425463'),
    ...v(-.12,.07,.07,.21,.14,.34,'#273946'),...v(.12,.07,.07,.21,.14,.34,'#273946'),
    ...v(0,1.02,0,.42,.67,.26,cloth),
    ...v(-.285,.98,0,.125,.54,.16,cloth),...v(.285,.98,0,.125,.54,.16,cloth),
    ...v(-.285,.68,0,.12,.13,.14,'#c79b78'),...v(.285,.68,0,.12,.13,.14,'#c79b78'),
    ...v(0,1.39,0,.13,.14,.13,'#c79b78'),...v(0,1.59,0,.255,.32,.231,'#c79b78'),
    ...v(0,1.73,-.012,.27,.11,.235,'#41352f'),
    ...v(0,1.58,.116,.044,.055,.05,'#b58663'),
    ...v(-.055,1.62,.12,.036,.023,.016,'#41352f'),...v(.055,1.62,.12,.036,.023,.016,'#41352f'),
  ];
}
function basis(camera:Camera) {
  const gap=sub(camera.target,camera.position);
  const forward=len(gap)>.02?unit(gap):vec(0,0,-1);
  const reference=Math.abs(forward.y)>.999?vec(0,0,1):vec(0,1,0);
  const right=unit(cross(forward,reference));
  return {forward,right,up:cross(right,forward)};
}
function clipped(points:Point[]) {
  const result:Point[]=[];
  for(let i=0;i<points.length;i++){
    const a=points[i],b=points[(i+1)%points.length];
    if(a.z>=near) result.push(a);
    if((a.z>=near)!==(b.z>=near)){
      const t=(near-a.z)/(b.z-a.z);
      result.push(vec(a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t,near));
    }
  }
  return result;
}
function polygon(ctx:CanvasRenderingContext2D,points:Projected[]) {
  ctx.beginPath(); points.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y)); ctx.closePath();
}
export function renderCamera(canvas:HTMLCanvasElement, shot:Shot, full=false) {
  const size=formats[shot.format], ratio=full?1:Math.min(1,768/Math.max(size.width,size.height));
  const w=Math.round(size.width*ratio),h=Math.round(size.height*ratio);
  if(canvas.width!==w) canvas.width=w;
  if(canvas.height!==h) canvas.height=h;
  const ctx=limitsFor(canvas);
  if(!ctx)return false;
  const {forward,right,up}=basis(shot.camera);
  const transform=(p:Point)=>{
    const at=sub(p,shot.camera.position);
    return vec(dot(at,right),dot(at,up),dot(at,forward));
  };
  const zoom=(h/2)/Math.tan(radians(shot.camera.fov/2));
  const project=(p:Point)=>({x:w/2+p.x*zoom/p.z,y:h/2-p.y*zoom/p.z});
  const sky=ctx.createLinearGradient(0,0,0,h);
  sky.addColorStop(0,'#1b2b39');sky.addColorStop(1,'#394d59');
  ctx.fillStyle=sky;ctx.fillRect(0,0,w,h);
  const scene=clipped([vec(-23,0,-23),vec(23,0,-23),vec(23,0,23),vec(-23,0,23)].map(transform));
  if(scene.length>=3) {
    polygon(ctx,scene.map(project));
    ctx.fillStyle='#283c43';ctx.fill();
  }
  for(const object of shot.objects){
    if(object.kind==='wall')continue;
    const spread=object.kind==='box'?.71:.43;
    const shadow=clipped(Array.from({length:16},(_,i)=>{
      const theta=i*Math.PI/8;
      return transform(vec(object.x+Math.cos(theta)*spread+.11,.004,object.z+Math.sin(theta)*spread*.72+.05));
    }));
    if(shadow.length>=3) {polygon(ctx,shadow.map(project));ctx.fillStyle='#13242d75';ctx.fill();}
  }
  const faces=shot.objects.flatMap(mesh).flatMap(face=>{
    const p0=face.points[0];
    const normal=cross(sub(face.points[1],p0),sub(face.points[2],p0));
    if(dot(normal,sub(shot.camera.position,p0))<=0)return [];
    const points=clipped(face.points.map(transform));
    return points.length>=3?[{fill:face.fill,points,depth:points.reduce((sum,p)=>sum+p.z,0)/points.length}]:[];
  });
  faces.sort((a,b)=>b.depth-a.depth);
  ctx.strokeStyle='#101e2b45';
  ctx.lineWidth=Math.max(.65,w/1000);
  for(const face of faces) {polygon(ctx,face.points.map(project));ctx.fillStyle=face.fill;ctx.fill();ctx.stroke();}
  return true;
}

export const mapSize=440;
const scale=26, mid=mapSize/2;
export const projectMap=(x:number,z:number)=>({x:mid+x*scale,y:mid+z*scale});
export const unprojectMap=(x:number,y:number)=>({x:(x-mid)/scale,z:(y-mid)/scale});
export type Handle = {id:string; kind:'object'|'position'|'target'; x:number; z:number};
export function mapHandles(shot:Shot): Handle[] {
  return [...shot.objects.map(o=>({kind:'object' as const,id:o.id,x:o.x,z:o.z})),
    {id:'camera-target',kind:'target',...shot.camera.target},{id:'camera-position',kind:'position',...shot.camera.position}];
}
export function renderMap(canvas:HTMLCanvasElement,shot:Shot,selection:string) {
  const ctx=limitsFor(canvas);
  if(!ctx)return;
  ctx.fillStyle='#101d27';ctx.fillRect(0,0,mapSize,mapSize);
  ctx.strokeStyle='#314753';ctx.lineWidth=1;
  for(let i=-8;i<=8;i++){
    const p=projectMap(i,i);
    ctx.beginPath();ctx.moveTo(p.x+.5,0);ctx.lineTo(p.x+.5,mapSize);ctx.moveTo(0,p.y+.5);ctx.lineTo(mapSize,p.y+.5);ctx.stroke();
  }
  const view=shot.camera;
  const relative=Math.atan2(view.target.x-view.position.x,view.target.z-view.position.z);
  const horizontal = Math.atan(Math.tan(radians(view.fov/2)) * (formats[shot.format].width/formats[shot.format].height));
  const origin=projectMap(view.position.x,view.position.z);
  const ray=(angle:number)=>projectMap(view.position.x+Math.sin(relative+angle)*22,view.position.z+Math.cos(relative+angle)*22);
  polygon(ctx,[origin,ray(-horizontal),ray(horizontal)]);
  ctx.fillStyle='#aceed718';ctx.fill();ctx.strokeStyle='#aceed748';ctx.stroke();
  shot.objects.forEach((o)=>{
    const at=projectMap(o.x,o.z);
    ctx.save();ctx.translate(at.x,at.y);ctx.rotate(radians(-o.angle));
    const dims=o.kind==='wall'?[4.2,.26]:o.kind==='actor'?[.68,.46]:[1.1,.92];
    ctx.fillStyle=o.kind==='actor'?'#65b9a2':o.kind==='wall'?'#537481':'#778895';
    ctx.fillRect(-dims[0]*scale/2,-dims[1]*scale/2,dims[0]*scale,dims[1]*scale);
    if(o.kind==='actor'){
      polygon(ctx,[{x:-3,y:4},{x:0,y:11},{x:3,y:4}]);ctx.fill();
    }
    ctx.restore();
    if(selection===o.id){
      ctx.beginPath();ctx.arc(at.x,at.y,12,0,2*Math.PI);ctx.strokeStyle='#ffd59b';ctx.lineWidth=2;ctx.stroke();
    }
  });
  for(const item of mapHandles(shot).filter(h=>h.kind!=='object')){
    const p=projectMap(item.x,item.z);
    ctx.fillStyle=item.kind==='target'?'#ffd59b':'#aceed7';
    ctx.beginPath();ctx.arc(p.x,p.y,item.kind==='target'?5:8,0,2*Math.PI);ctx.fill();
    ctx.strokeStyle='#14232f';ctx.lineWidth=2;ctx.stroke();
  }
}
