import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const bundled=await build({entryPoints:[fileURLToPath(new URL('../src/casting-profile.ts',import.meta.url))],bundle:true,format:'esm',write:false});
const {readCast,differentCast,castingPrompt,photoSeries}=await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].contents).toString('base64'));

test('a casting code keeps a recognizable, repeatable morphology',()=>{
  const cast=readCast('cast-27fa9301');
  assert.equal(cast.face.length,6);
  assert.deepEqual(cast,readCast('CAST-27FA9301'));
  assert.ok(cast.face.every(detail=>castingPrompt(cast,'master').includes(detail)));
  assert.equal(readCast('sci-27fa9301').face.length,6);
});
test('reroll prefers visibly different morphologies, not just another seed',t=>{
  let value=0x5ca1ab1e;
  t.mock.method(globalThis.crypto,'getRandomValues',array=>{
    value=(Math.imul(value,1664525)+1013904223)>>>0;
    array[0]=value;return array;
  });
  let original=readCast('cast-27fa9301');
  for(let i=0;i<32;i++) {
    const next=differentCast(original);
    assert.notEqual(next.code,original.code);
    assert.ok(next.face.filter((feature,index)=>feature!==original.face[index]).length>=5);
    original=next;
  }
});
test('profile requests start with a strict angle and the correct direction',()=>{
  const cast=readCast('cast-27fa9301');
  assert.match(castingPrompt(cast,'profile'),/^True 90-degree.*left.*Only one eye/);
  assert.match(castingPrompt(cast,'profileRight'),/^True 90-degree.*right.*Only one eye/);
  assert.match(castingPrompt(cast,'profile',true),/^Move the camera.*left.*far eye and cheek/);
  assert.doesNotMatch(castingPrompt(cast,'threeQuarter'),/^True 90-degree/);
  assert.equal(photoSeries.length,12);
});
