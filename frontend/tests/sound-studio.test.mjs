import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
async function mod(path){const r=await build({entryPoints:[fileURLToPath(new URL(path,import.meta.url))],bundle:true,format:'esm',write:false});return import('data:text/javascript;base64,'+Buffer.from(r.outputFiles[0].contents).toString('base64'));}
const g=await mod('../src/groove-model.ts'),s=await mod('../src/sound-model.ts');
test('groove FM is deterministic, stereo, bounded, and follows step pattern',async()=>{
 const p=g.groovePreset('empty');p.bpm=120;p.bars=1;p.voices[0].notes[4]=0;
 const a=Buffer.from(await g.renderGroove(p).arrayBuffer()), b=Buffer.from(await g.renderGroove(p).arrayBuffer());
 assert.equal(a.toString('ascii',0,4),'RIFF');assert.equal(a.readUInt16LE(22),2);assert.equal(a.readUInt32LE(24),48000);assert.equal(a.length,44+48000*2*4);
 assert.deepEqual(a,b);
 assert(a.subarray(44,44+Math.round(.49*48000)*4).every(n=>n===0));
 assert(a.subarray(44+Math.round(.51*48000)*4,44+Math.round(.72*48000)*4).some(n=>n!==0));
 const stem=Buffer.from(await g.renderGroove(p,1).arrayBuffer());assert(stem.subarray(44).every(n=>n===0));
});
test('choir preserves dry source and uses three independent adjustable tracks',()=>{
 const t=s.makeTrack({id:'source',title:'Voix.wav',duration:3},5);const tracks=s.choir(t);
 assert.equal(tracks.length,3);assert.equal(new Set(tracks.map(x=>x.id)).size,3);
 assert(tracks.every(x=>x.audio_id==='source'&&x.room==='cathedral'));
 assert.equal(t.room,'none');assert.equal(tracks[1].pitch,-.5);assert.equal(tracks[2].start,5.055);
 const p=s.makeProject();p.tracks=tracks;assert(s.naturalDuration(p)>14);assert.equal(s.mixPayload(p).tracks[0].title,undefined);
});
test('loop occupies a single track, preserves project duration and old non-loop fingerprint',()=>{
 const t=s.makeTrack({id:'s',title:'Groove.wav',duration:5.333333},2);const p=s.makeProject();
 p.tracks=[t];p.duration=40;
 assert.equal(s.trackEnd(t,p.duration),7.333333);
 assert.equal(s.mixPayload(p).tracks[0].loop,undefined);
 t.loop=true;assert.equal(s.trackEnd(t,p.duration),40);assert.equal(s.naturalDuration(p),40);
 assert.equal(s.mixPayload(p).tracks.length,1);assert.equal(s.mixPayload(p).tracks[0].loop,true);
 p.duration=20;assert.equal(s.trackEnd(t,p.duration),20);t.loop=false;assert.equal(s.naturalDuration(p),7.34);
});
