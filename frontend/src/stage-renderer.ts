import specimenSource from '../../backend/app/stage_specimen.json?raw';
import { clamp, formats, materials, radians } from './stage-model';
import type { Lighting, Point, Prop, Shot } from './stage-model';
import { cameraBasis } from './stage-photo-model';
import { blockKey, blockList, blockStyles, maxCell, minCell } from './stage-voxels';
import type { BlockKind, Cell } from './stage-voxels';

type Face = { points:Point[]; color:string; roughness:number; glow?:number };
type Projected = {x:number;y:number};
type RGB = [number,number,number];
const vec=(x:number,y:number,z:number):Point=>({x,y,z});
const sub=(a:Point,b:Point)=>vec(a.x-b.x,a.y-b.y,a.z-b.z);
const dot=(a:Point,b:Point)=>a.x*b.x+a.y*b.y+a.z*b.z;
const cross=(a:Point,b:Point)=>vec(a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x);
const len=(p:Point)=>Math.hypot(p.x,p.y,p.z);
const unit=(p:Point)=>{const a=len(p)||1;return vec(p.x/a,p.y/a,p.z/a);};
const near=.16;
const rgb=(c:string):RGB=>{const n=parseInt(c.slice(1),16);return [n>>16,(n>>8)&255,n&255];};
const css=(n:number[])=>'rgb('+n.map(c=>Math.round(clamp(c,0,255))).join(',')+')';
const blend=(a:RGB,b:RGB,t:number):RGB=>a.map((v,i)=>v*(1-t)+b[i]*t) as RGB;
function lit(color:string,normal:Point,at:Point,view:Point,light:Lighting,roughness:number,glow=0) {
  const offset=sub(light.key,at),d=len(offset), direction=unit(offset);
  const direct=Math.max(0,dot(normal,direction))*light.strength/(1+d*d*.048);
  const half=unit(vec(direction.x+view.x,direction.y+view.y,direction.z+view.z));
  const shine=Math.pow(Math.max(0,dot(normal,half)),7+24*roughness)*direct*(1-roughness)*.32;
  const bounce=light.fill*(.68+.19*Math.max(0,normal.y));
  const warm=rgb(light.color),cool=rgb(light.fillColor),base=rgb(color);
  return base.map((value,i)=>value*(.14+bounce*(.31+.69*cool[i]/255)+direct*(.13+.87*warm[i]/255)+glow*.42)+warm[i]*shine) as RGB;
}

function volume(object:Prop,center:Point,width:number,height:number,depth:number,color:string,roughness:number,glow=0):Face[] {
  const x=width/2,y=height/2,z=depth/2;
  const theta=radians(object.angle),c=Math.cos(theta),s=Math.sin(theta);
  const corners=[vec(-x,-y,-z),vec(x,-y,-z),vec(x,y,-z),vec(-x,y,-z),vec(-x,-y,z),vec(x,-y,z),vec(x,y,z),vec(-x,y,z)].map(p=>{
    const a=p.x+center.x,b=p.z+center.z;
    return vec(object.x+a*c+b*s,p.y+center.y+object.elevation,object.z-a*s+b*c);
  });
  const faces=[[3,2,1,0],[4,5,6,7],[0,1,5,4],[7,6,2,3],[1,2,6,5],[4,7,3,0]];
  return faces.map(indices=>({points:indices.map(i=>corners[i]),color,roughness,glow}));
}
type OrganicPart=[label:string,x:number,y:number,z:number,width:number,height:number,depth:number,color:string];
const specimenParts=JSON.parse(specimenSource) as OrganicPart[];
function facetedEllipsoid(object:Prop,part:OrganicPart):Face[] {
  const [,x,y,z,w,h,d,color]=part;
  const theta=radians(object.angle),c=Math.cos(theta),s=Math.sin(theta);
  const transform=(u:number,v:number,t:number)=>{
    const a=object.width*(x+u*w*.5),b=object.depth*(z+t*d*.5);
    return vec(object.x+a*c+b*s,object.elevation+object.height*(y+v*h*.5),object.z-a*s+b*c);
  };
  const n=8,faces:Face[]=[];
  const bottom=transform(0,-1,0),top=transform(0,1,0);
  const rings=[-Math.PI/4,0,Math.PI/4].map(phi=>Array.from({length:n},(_,i)=>{
    const a=2*Math.PI*i/n;
    return transform(Math.cos(a)*Math.cos(phi),Math.sin(phi),Math.sin(a)*Math.cos(phi));
  }));
  const surface=(points:Point[])=>faces.push({points,color,roughness:.88});
  for(let i=0;i<n;i++){
    const j=(i+1)%n;
    surface([bottom,rings[0][i],rings[0][j]]);
    for(let k=0;k<2;k++)surface([rings[k][i],rings[k+1][i],rings[k+1][j],rings[k][j]]);
    surface([rings[2][i],top,rings[2][j]]);
  }
  return faces;
}
function mesh(object:Prop,index:number) {
  if(object.kind==='specimen')return specimenParts.flatMap(part=>facetedEllipsoid(object,part));
  const material=materials[object.material];
  const v=(x:number,y:number,z:number,w:number,h:number,d:number,c=material.color as string,glow=0)=>
    volume(object,vec(x,y,z),w,h,d,c,material.roughness,glow);
  const {width:w,height:h,depth:d}=object;
  if(object.kind==='wall'){
    const faces=v(0,h/2,0,w,h,d);
    if(w>1&&h>.8)faces.push(...v(0,.085,d/2+.011,w,.17,.025,'#384b54'),...v(0,.085,-d/2-.011,w,.17,.025,'#384b54'));
    return faces;
  }
  if(object.kind==='column'){
    const foot=Math.min(h*.14,.16);
    return [...v(0,h/2,0,w,h,d),...v(0,foot/2,0,w*1.12,foot,d*1.12),
      ...v(0,h-foot*.5,0,w*1.08,foot,d*1.08)];
  }
  if(object.kind==='box')return v(0,h/2,0,w,h,d);
  if(object.kind==='table'){
    const top=Math.max(.035,h*.13),leg=h-top,foot=Math.min(w,d)*.11;
    return [...v(0,h-top/2,0,w,top,d),
      ...[-1,1].flatMap(a=>[-1,1].flatMap(b=>v(a*w*.41,leg/2,b*d*.39,foot,leg,foot,'#475660')))];
  }
  if(object.kind==='door'||object.kind==='window'){
    const window=object.kind==='window';
    const openingWidth=w*(window?.69:.64), bottom=window?h*.30:0, top=h*(window?.83:.79);
    const side=(w-openingWidth)/2,trim=Math.min(w*.035,h*.06,.095), frameDepth=d+.035;
    const frame='#485a63';
    const parts=[...v(-w/2+side/2,h/2,0,side,h,d),...v(w/2-side/2,h/2,0,side,h,d),
      ...v(0,(h+top)/2,0,openingWidth,h-top,d),
      ...v(-openingWidth/2+trim/2,(bottom+top)/2,0,trim,top-bottom,frameDepth,frame),
      ...v(openingWidth/2-trim/2,(bottom+top)/2,0,trim,top-bottom,frameDepth,frame),
      ...v(0,top-trim/2,0,openingWidth,trim,frameDepth,frame)];
    if(window){
      parts.push(...v(0,bottom/2,0,openingWidth,bottom,d),...v(0,bottom+trim/2,0,openingWidth,trim,frameDepth,frame),
        ...v(0,(bottom+top)/2,-d*.05,openingWidth-trim,top-bottom-trim,.016,'#81abb3',.83),
        ...v(0,(top+bottom)/2,0,trim,top-bottom,frameDepth,frame));
    }
    return parts;
  }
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
const cubeFaces=[
  {normal:[0,0,-1],corners:[3,2,1,0]},
  {normal:[0,0,1],corners:[4,5,6,7]},
  {normal:[0,-1,0],corners:[0,1,5,4]},
  {normal:[0,1,0],corners:[7,6,2,3]},
  {normal:[1,0,0],corners:[1,2,6,5]},
  {normal:[-1,0,0],corners:[4,7,3,0]},
] as const;
function voxelFaces(shot:Shot):Face[] {
  return blockList(shot.voxels).flatMap(({x,y,z,kind})=>{
    const corners=[
      vec(x-.5,y,z-.5),vec(x+.5,y,z-.5),vec(x+.5,y+1,z-.5),vec(x-.5,y+1,z-.5),
      vec(x-.5,y,z+.5),vec(x+.5,y,z+.5),vec(x+.5,y+1,z+.5),vec(x-.5,y+1,z+.5),
    ];
    const mat=blockStyles[kind];
    const faces:Face[]=[];
    for(const {normal:[dx,dy,dz],corners:indices} of cubeFaces){
      if((dy<0&&y===0)||shot.voxels[blockKey(x+dx,y+dy,z+dz)])continue;
      faces.push({points:indices.map(i=>corners[i]),color:dy===1?mat.top:mat.color,roughness:mat.rough});
    }
    return faces;
  });
}
function cut(a:Point,b:Point) {
  const t=(near-a.z)/(b.z-a.z);
  return vec(a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t,near);
}
function clipped(points:Point[]) {
  const result:Point[]=[];
  for(let i=0;i<points.length;i++){
    const a=points[i],b=points[(i+1)%points.length];
    if(a.z>=near)result.push(a);
    if((a.z>=near)!==(b.z>=near))result.push(cut(a,b));
  }
  return result;
}
function polygon(ctx:CanvasRenderingContext2D,points:Projected[]) {
  ctx.beginPath();points.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();
}
export function renderCamera(canvas:HTMLCanvasElement,shot:Shot,full=false) {
  const size=formats[shot.format],ratio=full?1:Math.min(1,768/Math.max(size.width,size.height));
  const w=Math.round(size.width*ratio),h=Math.round(size.height*ratio);
  if(canvas.width!==w)canvas.width=w;if(canvas.height!==h)canvas.height=h;
  const ctx=canvas.getContext('2d');if(!ctx)return false;
  const camera=shot.camera.position;
  const {forward,right,up}=cameraBasis(shot.camera);
  const transform=(p:Point)=>{const at=sub(p,camera);return vec(dot(at,right),dot(at,up),dot(at,forward));};
  const zoom=(h/2)/Math.tan(radians(shot.camera.fov/2));
  const project=(p:Point)=>({x:w/2+p.x*zoom/p.z,y:h/2-p.y*zoom/p.z});
  const light=shot.lighting;
  const haze=blend([26,38,47],rgb(light.fillColor),.22+light.fill*.15+light.fog*.29);
  const sky=ctx.createLinearGradient(0,0,0,h);
  sky.addColorStop(0,css(blend([10,17,26],haze,.52)));sky.addColorStop(1,css(haze));
  ctx.fillStyle=sky;ctx.fillRect(0,0,w,h);

  const floorLine=(a:Point,b:Point)=>{
    const x=transform(a),y=transform(b);
    if(x.z<near&&y.z<near)return;
    const p=project(x.z<near?cut(x,y):x),q=project(y.z<near?cut(x,y):y);
    ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(q.x,q.y);ctx.stroke();
  }
  const floor=clipped([vec(-23,0,-23),vec(23,0,-23),vec(23,0,23),vec(-23,0,23)].map(transform));
  if(floor.length>=3){
    const material=materials[shot.floor];
    const center=transform(vec(light.key.x,0,light.key.z));
    const dim=lit(material.color,vec(0,1,0),vec(light.key.x+10,0,light.key.z+9),vec(0,1,0),light,material.roughness);
    const bright=lit(material.color,vec(0,1,0),vec(light.key.x,0,light.key.z),vec(0,1,0),light,material.roughness);
    polygon(ctx,floor.map(project));ctx.save();ctx.clip();
    if(center.z>near){
      const hotspot=project(center),rad=clamp(zoom*(2+light.key.y*.6)/center.z,w*.17,w*1.3);
      const pool=ctx.createRadialGradient(hotspot.x,hotspot.y,0,hotspot.x,hotspot.y,rad);
      pool.addColorStop(0,css(bright));pool.addColorStop(1,css(dim));ctx.fillStyle=pool;
    }else ctx.fillStyle=css(dim);
    ctx.fillRect(0,0,w,h);
    if(shot.floor==='tile'||shot.floor==='oak'){
      ctx.lineWidth=Math.max(.55,w*.0008);ctx.strokeStyle='#10171c55';
      const spacing=shot.floor==='tile'?1:.45;
      for(let i=-16;i<=16;i++)floorLine(vec(i*spacing,.005,-15),vec(i*spacing,.005,15));
      if(shot.floor==='tile')for(let i=-16;i<=16;i++)floorLine(vec(-16,.005,i),vec(16,.005,i));
      else for(let i=-13;i<13;i++)for(let j=-4;j<=4;j++)floorLine(vec(i*spacing,.005,j*2.7+(i%2)*1.35),vec((i+1)*spacing,.005,j*2.7+(i%2)*1.35));
    }
    ctx.restore();
  }

  if(light.strength>.06)for(const object of shot.objects){
    if(['wall','window','door'].includes(object.kind))continue;
    const height=object.height;
    const xAway=clamp((object.x-light.key.x)*height/(light.key.y+.7)*.38,-2.5,2.5);
    const zAway=clamp((object.z-light.key.z)*height/(light.key.y+.7)*.38,-2.5,2.5);
    const spreadX=Math.max(.3,object.width*.55)+Math.abs(xAway)*.33;
    const spreadZ=Math.max(.26,object.depth*.59)+Math.abs(zAway)*.33;
    const shadow=clipped(Array.from({length:18},(_,i)=>{
      const theta=i*Math.PI/9;
      return transform(vec(object.x+xAway*.65+Math.cos(theta)*spreadX,.007,object.z+zAway*.65+Math.sin(theta)*spreadZ));
    }));
    if(shadow.length>=3){polygon(ctx,shadow.map(project));ctx.fillStyle='rgba(8,15,20,'+clamp(.17+light.strength*.145-light.fill*.10,.06,.47)+')';ctx.fill();}
  }
  const faces=[...shot.objects.flatMap(mesh),...voxelFaces(shot)].flatMap(face=>{
    const p0=face.points[0];
    const normal=unit(cross(sub(face.points[1],p0),sub(face.points[2],p0)));
    if(dot(normal,sub(camera,p0))<=0)return [];
    const points=clipped(face.points.map(transform));
    if(points.length<3)return [];
    const center=face.points.reduce((sum,p)=>vec(sum.x+p.x/4,sum.y+p.y/4,sum.z+p.z/4),vec(0,0,0));
    const depth=points.reduce((sum,p)=>sum+p.z,0)/points.length;
    const shade=lit(face.color,normal,center,unit(sub(camera,center)),light,face.roughness,face.glow);
    const fog=1-Math.exp(-depth*light.fog*.19);
    return [{fill:css(blend(shade,haze,fog)),points,depth}];
  });
  faces.sort((a,b)=>b.depth-a.depth);
  ctx.strokeStyle='#101e2b35';ctx.lineWidth=Math.max(.51,w*.00078);
  for(const face of faces){polygon(ctx,face.points.map(project));ctx.fillStyle=face.fill;ctx.fill();ctx.stroke();}
  return true;
}

export const mapSize=440;
const scale=26,mid=mapSize/2;
export const projectMap=(x:number,z:number)=>({x:mid+x*scale,y:mid+z*scale});
export const unprojectMap=(x:number,y:number)=>({x:(x-mid)/scale,z:(y-mid)/scale});
export type Handle = {id:string;kind:'object'|'position'|'target'|'light';x:number;z:number};
export function mapHandles(shot:Shot):Handle[] {
  return [...shot.objects.map(o=>({kind:'object' as const,id:o.id,x:o.x,z:o.z})),
    {id:'camera-target',kind:'target',...shot.camera.target},{id:'camera-position',kind:'position',...shot.camera.position},
    {id:'main-light',kind:'light',...shot.lighting.key}];
}
export function pickMap(shot:Shot,x:number,y:number) {
  const handles=mapHandles(shot),p=unprojectMap(x,y);
  const controls=handles.filter(item=>item.kind!=='object').map(h=>({h,d:Math.hypot(h.x-p.x,h.z-p.z)*scale}))
    .filter(({h,d})=>d<(h.kind==='target'?8:12)).sort((a,b)=>a.d-b.d);
  if(controls[0])return controls[0].h;
  const candidates=shot.objects.map((obj,i)=>{
    const a=radians(obj.angle),dx=p.x-obj.x,dz=p.z-obj.z;
    const localX=dx*Math.cos(a)-dz*Math.sin(a),localZ=dx*Math.sin(a)+dz*Math.cos(a);
    const inside=Math.abs(localX)<=obj.width/2+.16&&Math.abs(localZ)<=obj.depth/2+.16;
    return {i,d:Math.hypot(dx,dz),inside};
  }).filter(c=>c.inside).sort((a,b)=>a.d-b.d);
  return candidates[0]?handles[candidates[0].i]:undefined;
}
type BuildOverlay={layer:number;cursor:Cell|null;preview:Cell[];eraser:boolean};
export function renderMap(canvas:HTMLCanvasElement,shot:Shot,selection:string,build?:BuildOverlay) {
  const ctx=canvas.getContext('2d');if(!ctx)return;
  ctx.fillStyle='#101d27';ctx.fillRect(0,0,mapSize,mapSize);
  ctx.strokeStyle='#314753';ctx.lineWidth=1;
  for(let i=-8;i<=8;i++){
    const p=projectMap(i,i);
    ctx.beginPath();ctx.moveTo(p.x+.5,0);ctx.lineTo(p.x+.5,mapSize);ctx.moveTo(0,p.y+.5);ctx.lineTo(mapSize,p.y+.5);ctx.stroke();
  }
  const view=shot.camera;
  const relative=Math.atan2(view.target.x-view.position.x,view.target.z-view.position.z);
  const horizontal=Math.atan(Math.tan(radians(view.fov/2))*(formats[shot.format].width/formats[shot.format].height));
  const origin=projectMap(view.position.x,view.position.z);
  const ray=(angle:number)=>projectMap(view.position.x+Math.sin(relative+angle)*22,view.position.z+Math.cos(relative+angle)*22);
  polygon(ctx,[origin,ray(-horizontal),ray(horizontal)]);ctx.fillStyle='#aceed718';ctx.fill();ctx.strokeStyle='#aceed748';ctx.stroke();
  const visible=new Map<string,{x:number;z:number;y:number;kind:BlockKind}>();
  for(const block of blockList(shot.voxels)){
    if(build&&block.y>build.layer)continue;
    const key=block.x+','+block.z;
    const past=visible.get(key);
    if(!past||block.y>past.y)visible.set(key,block);
  }
  for(const block of visible.values()){
    const at=projectMap(block.x-.5,block.z-.5);
    ctx.save();ctx.globalAlpha=!build||block.y===build.layer ? .91 : .32;
    ctx.fillStyle=blockStyles[block.kind].top;ctx.fillRect(at.x+.65,at.y+.65,scale-1.3,scale-1.3);
    ctx.restore();
  }
  if(build){
    const from=projectMap(minCell-.5,minCell-.5),to=projectMap(maxCell+.5,maxCell+.5);
    ctx.strokeStyle='#9db9b266';ctx.lineWidth=1;ctx.beginPath();
    for(let i=0;i<=maxCell-minCell+1;i++){
      const n=i*scale;
      ctx.moveTo(from.x+n,from.y);ctx.lineTo(from.x+n,to.y);
      ctx.moveTo(from.x,from.y+n);ctx.lineTo(to.x,from.y+n);
    }
    ctx.stroke();
  }
  shot.objects.forEach(o=>{
    const at=projectMap(o.x,o.z),w=o.width*scale,d=o.depth*scale;
    ctx.save();if(build)ctx.globalAlpha=.54;ctx.translate(at.x,at.y);ctx.rotate(radians(-o.angle));
    ctx.fillStyle=o.kind==='actor'?'#65b9a2':materials[o.material].color;
    if(o.kind==='door'){
      ctx.fillRect(-w/2,-d/2,w*.18,d);ctx.fillRect(w*.32,-d/2,w*.18,d);
      ctx.strokeStyle='#b9ccce85';ctx.setLineDash([3,3]);ctx.beginPath();ctx.moveTo(-w*.32,0);ctx.lineTo(w*.32,0);ctx.stroke();ctx.setLineDash([]);
    }else ctx.fillRect(-w/2,-d/2,w,d);
    if(o.kind==='actor'){polygon(ctx,[{x:-3,y:4},{x:0,y:11},{x:3,y:4}]);ctx.fill();}
    if(selection===o.id){ctx.strokeStyle='#ffd59b';ctx.lineWidth=2;ctx.strokeRect(-w/2-2,-d/2-2,w+4,d+4);}
    ctx.restore();
  });
  if(build){
    ctx.fillStyle=build.eraser?'#ff8b7670':'#b8f4dd68';
    for(const cell of build.preview){
      const p=projectMap(cell.x-.5,cell.z-.5);
      ctx.fillRect(p.x+1,p.y+1,scale-2,scale-2);
    }
    if(build.cursor){
      const p=projectMap(build.cursor.x-.5,build.cursor.z-.5);
      ctx.strokeStyle=build.eraser?'#ffac91':'#ffffff';ctx.lineWidth=2;
      ctx.strokeRect(p.x+1.5,p.y+1.5,scale-3,scale-3);
    }
  }
  for(const item of mapHandles(shot).filter(h=>h.kind!=='object')){
    const p=projectMap(item.x,item.z);ctx.fillStyle=item.kind==='target'?'#ffd59b':item.kind==='light'?'#daabff':'#aceed7';
    if(item.kind==='light'){
      polygon(ctx,[{x:p.x,y:p.y-9},{x:p.x+9,y:p.y},{x:p.x,y:p.y+9},{x:p.x-9,y:p.y}]);
    }else{ctx.beginPath();ctx.arc(p.x,p.y,item.kind==='target'?5:8,0,2*Math.PI);}
    ctx.fill();ctx.strokeStyle='#14232f';ctx.lineWidth=2;ctx.stroke();
  }
}
