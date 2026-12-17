import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const bundled=await build({entryPoints:[fileURLToPath(new URL('../src/stage-photo-model.ts',import.meta.url))],bundle:true,format:'esm',write:false});
const {blankPhoto,projectPin,solvePhoto}=await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].contents).toString('base64'));
const coord=(x,y,z)=>({x,y,z});
const cam=(roll)=>({position:coord(-.7,1.55,5.7),target:coord(1.1,1.28,-2.2),fov:48,roll});
function fixture(roll=0,format='landscape'){
  const camera=cam(roll),p=(x,y,z)=>projectPin(coord(x,y,z),camera,format);
  const a=-1.42,b=1.42,n=2.65,f=-4.15,h=2.6;
  return {camera,d:{...blankPhoto('local-ref',format),fov:48,
    depth:[[p(a,0,n),p(a,0,f)],[p(b,0,n),p(b,0,f)]],
    width:[[p(a,0,f),p(b,0,f)],[p(a,h,f),p(b,h,f)]],
    measure:[p(a,0,0),p(b,0,0)],metres:b-a,
    edges:[{kind:'wall',height:h,line:[p(a,0,n),p(a,0,f)]},{kind:'door',height:h,line:[p(a,0,f),p(b,0,f)]}]}};
}
const close=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,`${a} vs ${b}`);
for(const format of ['landscape','square','portrait'])test('recovers position, field of view, roll and object sizes in '+format,()=>{
  const {camera,d}=fixture(-7,format),r=solvePhoto(d);
  for(const k of ['x','y','z'])close(r.camera.position[k],camera.position[k]);
  close(r.camera.fov,48);close(r.camera.roll,-7);
  close(r.objects[0].width,6.8);close(r.objects[1].width,2.84);
  const point=coord(.5,1.7,-2),[one,two]=[projectPin(point,camera,format),projectPin(point,r.camera,format)];
  close(one.x,two.x);close(one.y,two.y);
});
test('one-depth-vanishing-point mode with a known angle',()=>{
  const {camera,d}=fixture();const r=solvePhoto({...d,width:[]});
  close(r.camera.roll,0);close(r.camera.position.y,camera.position.y);close(r.camera.fov,48);
});
test('uses the given measurement to determine scale',()=>{
  const {d}=fixture(),r=solvePhoto({...d,metres:d.metres*.5});
  close(r.camera.position.y,.775);close(r.objects[0].width,3.4);
});
test('rejects unusable marks without emitting a scene',()=>{
  const {d}=fixture();
  assert.throws(()=>solvePhoto({...d,measure:null}),/distance connue/);
  assert.throws(()=>solvePhoto({...d,depth:[d.depth[0],d.depth[0]]}),/converger/);
  assert.throws(()=>solvePhoto({...d,width:[d.width[0]]}),/seconde/);
  assert.throws(()=>solvePhoto({...d,width:[],fov:0}),/angle vertical/);
  assert.throws(()=>solvePhoto({...d,edges:[{...d.edges[0],height:0}]}),/hauteur/);
  assert.throws(()=>solvePhoto({...d,measure:[{x:.3,y:.1},{x:.7,y:.1}]}),/sous l’horizon/);
});
