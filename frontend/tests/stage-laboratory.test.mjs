import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';

const bundled=await build({entryPoints:[fileURLToPath(new URL('../src/stage-laboratory.ts',import.meta.url))],bundle:true,format:'esm',write:false});
const {laboratoryShots}=await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].contents).toString('base64'));

test('laboratory offers two independent views on the same initial set',()=>{
  const [start,end]=laboratoryShots();
  assert.notEqual(start.id,end.id);
  assert.notDeepEqual(start.camera.position,end.camera.position);
  assert.ok(end.camera.position.z<start.camera.position.z);
  assert.deepEqual(start.objects.map(({id,...obj})=>obj),end.objects.map(({id,...obj})=>obj));
  assert.notEqual(start.objects[0].id,end.objects[0].id);
  end.objects[0].width+=1;
  assert.notEqual(start.objects[0].width,end.objects[0].width);
});

test('generated objects stay in the stage and Blender bridge bounds',()=>{
  const [start]=laboratoryShots();
  assert.ok(start.objects.length<=28);
  assert.equal(start.objects.filter(x=>x.kind==='specimen').length,1);
  assert.equal(start.objects.filter(x=>x.kind==='window').length,2);
  for(const x of start.objects){
    assert.ok(x.width>=.2&&x.width<=9,x.name);
    assert.ok(x.height>=.3&&x.height<=5,x.name);
    assert.ok(x.depth>=.1&&x.depth<=4,x.name);
  }
  assert.equal(start.objects.find(x=>x.kind==='specimen').elevation,start.objects.find(x=>x.kind==='table').height);
});
