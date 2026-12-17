import { clamp, formats, newObject, radians } from './stage-model';
import type { Camera, Format, Kind, Point, Prop } from './stage-model';

export type Pin = { x:number; y:number }; // normalized coordinates in the cropped frame
export type Line = [Pin, Pin];
export type EdgeKind = Extract<Kind,'wall'|'door'|'window'|'box'>;
export type Edge = { line:Line; kind:EdgeKind; height:number };
export type PhotoDraft = {
  source:string; format:Format; depth:Line[]; width:Line[]; measure:Line|null;
  metres:number; fov:number; height:number; kind:EdgeKind; edges:Edge[];
};
export const edgeKinds:Record<EdgeKind,string>={wall:'Mur',door:'Passage',window:'Fenêtre',box:'Bloc de mobilier'};
export const maxEdges=20;
export const blankPhoto=(source:string,format:Format):PhotoDraft=>({
  source,format,depth:[],width:[],measure:null,metres:1,fov:46,height:2.6,kind:'wall',edges:[],
});
type V = Point;
const v=(x:number,y:number,z:number):V=>({x,y,z});
const dot=(a:V,b:V)=>a.x*b.x+a.y*b.y+a.z*b.z;
const cross=(a:V,b:V)=>v(a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x);
const mul=(a:V,t:number)=>v(a.x*t,a.y*t,a.z*t);
const add=(a:V,b:V)=>v(a.x+b.x,a.y+b.y,a.z+b.z);
const sub=(a:V,b:V)=>add(a,mul(b,-1));
const norm=(a:V)=>Math.hypot(a.x,a.y,a.z);
const unit=(a:V)=>mul(a,1/(norm(a)||1));
const degrees=(a:number)=>a*180/Math.PI;
const worldUp=v(0,1,0);

export function cameraBasis(camera:Camera) {
  const gap=sub(camera.target,camera.position);
  const forward=norm(gap)>.02?unit(gap):v(0,0,-1);
  const reference=Math.abs(forward.y)>.999?v(0,0,1):worldUp;
  const r=unit(cross(forward,reference)),u=cross(r,forward);
  const roll=radians(camera.roll??0),c=Math.cos(roll),s=Math.sin(roll);
  return {forward,right:add(mul(r,c),mul(u,s)),up:sub(mul(u,c),mul(r,s))};
}
const aspect=(format:Format)=>formats[format].width/formats[format].height;
const homogeneous=(p:Pin,a:number)=>v((p.x-.5)*a,.5-p.y,1);
const meet=(lines:Line[],a:number)=>unit(cross(...lines.map(line=>unit(cross(homogeneous(line[0],a),homogeneous(line[1],a)))) as [V,V]));
function fail(message:string):never {throw new Error(message);}

export function projectPin(p:Point,camera:Camera,format:Format):Pin {
  const {forward,right,up}=cameraBasis(camera),r=sub(p,camera.position),z=dot(r,forward);
  const f=.5/Math.tan(radians(camera.fov/2));
  return {x:.5+f*dot(r,right)/z/aspect(format),y:.5-f*dot(r,up)/z};
}

export function solvePhoto(draft:PhotoDraft):{camera:Camera;objects:Prop[]} {
  if(draft.depth.length!==2) fail('Trace deux arêtes parallèles qui s’éloignent dans la scène.');
  if(draft.width.length===1) fail('Ajoute la seconde ligne de largeur, ou retire la première.');
  if(!draft.measure) return fail('Marque les deux extrémités d’une distance connue au sol.');
  if(!Number.isFinite(draft.metres)||draft.metres<.2||draft.metres>12) fail('Indique une distance entre 0,20 m et 12 m.');
  const a=aspect(draft.format),hz=meet(draft.depth,a);
  if(norm(hz)<.5 || Math.abs(hz.z)<.00001 || Math.abs(hz.x/hz.z)>4 || Math.abs(hz.y/hz.z)>3)
    fail('Les deux lignes de profondeur doivent converger. Choisis des arêtes longues et bien espacées.');
  if(draft.width.length!==2&&(!Number.isFinite(draft.fov)||draft.fov<18||draft.fov>85)) fail('Indique un angle vertical estimé entre 18° et 85°.');
  let f=.5/Math.tan(radians(draft.fov/2)), wx:V;
  if(draft.width.length===2){
    const hx=meet(draft.width,a);
    const f2=-(hx.x*hz.x+hx.y*hz.y)/(hx.z*hz.z);
    const angle=degrees(2*Math.atan(.5/Math.sqrt(f2)));
    if(!Number.isFinite(angle)||angle<18||angle>85)
      fail('Les lignes de largeur ne donnent pas un angle fiable. Vérifie qu’elles sont perpendiculaires aux lignes de profondeur dans la pièce, ou retire-les.');
    f=Math.sqrt(f2);
    wx=unit(v(hx.x,hx.y,f*hx.z));
  } else {
    const along=unit(v(hz.x,hz.y,f*hz.z));
    const up=unit(v(0,along.z,-along.y)); // a horizontal horizon: no x component in world-up
    wx=unit(cross(along,up));
  }
  let wz=unit(v(hz.x,hz.y,f*hz.z)); // use the depth direction away from the image plane as world −Z
  if (wz.z>0) wz=mul(wz,-1);
  wx=unit(sub(wx,mul(wz,dot(wx,wz))));
  if(wx.x<0) wx=mul(wx,-1);
  const wy=unit(cross(wx,wz));
  if(wy.y<.3) fail('Le sol ne peut pas être retrouvé avec ces repères. Essaie une photo plus droite.');
  const right=v(wx.x,wy.x,wz.x),up=v(wx.y,wy.y,wz.y),forward=v(wx.z,wy.z,wz.z);
  function ground(pin:Pin){
    const p=homogeneous(pin,a);
    const ray=add(forward,add(mul(right,p.x/f),mul(up,p.y/f)));
    if(ray.y>=-.008) fail('Place les repères de mesure et de décor au sol, sous l’horizon.');
    return mul(ray,-1/ray.y);
  }
  const [m1,m2]=draft.measure.map(ground);
  const height=draft.metres/norm(sub(m2,m1));
  if(!Number.isFinite(height)||height<.15||height>6) fail('L’échelle donne une hauteur de caméra hors du plateau. Vérifie les deux points et la distance.');
  const origin=mul(add(m1,m2),height*.5);
  const position=v(-origin.x,height,-origin.z);
  const fits=(p:Point)=>Math.abs(p.x)<=7&&Math.abs(p.z)<=7&&p.y>=0&&p.y<=6;
  if(!fits(position)) fail('La caméra sort du plateau de 14 m. Choisis une mesure au sol plus proche.');
  let target=add(position,mul(forward,2));
  for(let dist=1;!fits(target)&&dist>=.125;dist/=2)target=add(position,mul(forward,dist));
  if(!fits(target)) fail('La caméra est trop près du bord du plateau.');
  const camera:Camera={position,target,fov:clamp(degrees(2*Math.atan(.5/f)),18,85)};
  const normal=cameraBasis(camera);
  camera.roll=degrees(Math.atan2(dot(right,normal.up),dot(right,normal.right)));
  const objects=draft.edges.map(({line,kind,height:wallHeight},index)=>{
    if(!Number.isFinite(wallHeight)||wallHeight<.3||wallHeight>5) fail('Tracé '+(index+1)+' : indique une hauteur de 0,30 m à 5 m.');
    const [ll,rr]=line.map(pin=>sub(mul(ground(pin),height),origin));
    const dx=rr.x-ll.x,dz=rr.z-ll.z,length=Math.hypot(dx,dz);
    const x=(ll.x+rr.x)/2,z=(ll.z+rr.z)/2;
    if(length<.2||length>9||Math.abs(x)>7||Math.abs(z)>7)
      fail('Tracé '+(index+1)+' : vise un élément de 20 cm à 9 m, à l’intérieur du plateau.');
    const obj=newObject(kind,index);
    const angle=degrees(Math.atan2(-dz,dx));
    const depth=kind==='box'?.58:.12;
    // The traced edge is the visible front face, not the centre line of the volume.
    const facing=v(Math.sin(radians(angle)),0,Math.cos(radians(angle)));
    const outward=dot(facing,sub(position,v(x,0,z)))>=0?1:-1;
    const center=sub(v(x,0,z),mul(facing,outward*depth/2));
    return {...obj,x:clamp(center.x,-7,7),z:clamp(center.z,-7,7),angle,width:length,height:wallHeight,depth};
  });
  return {camera,objects};
}
