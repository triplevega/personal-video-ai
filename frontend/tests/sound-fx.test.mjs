import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
async function mod(path){const r=await build({entryPoints:[fileURLToPath(new URL(path,import.meta.url))],bundle:true,format:'esm',write:false});return import('data:text/javascript;base64,'+Buffer.from(r.outputFiles[0].contents).toString('base64'));}
const f=await mod('../src/sound-fx-model.ts'),s=await mod('../src/sound-model.ts');
test('FX validation, new rooms, bypass and exact delay tail are bounded',()=>{
 const a=f.normalizeFx({delay_mix:.8,delay_ms:500,feedback:.5,modulation:'chorus',mod_amount:.4,low_db:99,bits:3});
 assert.equal(a.low_db,12);assert.equal(a.bits,4);assert.equal(f.delayTaps(a).length,4);assert.equal(f.fxTail(a),2.08);
 a.enabled=false;assert.equal(f.fxTail(a),0);assert.equal(f.fxActive(a),false);
 assert.equal(Object.keys(s.reverbTimes).length,10);assert.equal(s.reverbTimes.cavern,7.2);
});
test('rack is independent per track and old fingerprints are preserved',()=>{
 const t=s.makeTrack({id:'s',title:'Son.wav',duration:2},1),p=s.makeProject();
 p.tracks=[t];assert.equal(s.mixPayload(p).tracks[0].fx,undefined);
 t.fx=f.normalizeFx({delay_mix:.5,feedback:0,delay_ms:500});t.room='plate';t.wet=.3;
 assert.equal(s.mixPayload(p).tracks[0].fx.delay_ms,500);
 assert.equal(s.naturalDuration(p),5.2);
 t.fx.enabled=false;assert.equal(s.naturalDuration(p),4.7);
 t.loop=true;assert.equal(s.naturalDuration(p),40);
});
