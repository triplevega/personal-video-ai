import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
async function mod(path){const r=await build({entryPoints:[fileURLToPath(new URL(path,import.meta.url))],bundle:true,format:'esm',write:false});return import('data:text/javascript;base64,'+Buffer.from(r.outputFiles[0].contents).toString('base64'));}
const a=await mod('../src/adsr-model.ts'),g=await mod('../src/groove-model.ts');
test('ADSR amplitude follows each of the four stages and ends at zero',()=>{
 const e={enabled:true,attack:.2,decay:.3,sustain:.5,hold:.4,release:.6};
 assert.equal(a.envelopeDuration(e),1.5);
 assert.equal(a.envelopeValue(e,0),0);
 assert(Math.abs(a.envelopeValue(e,.1)-.5)<1e-8);
 assert(Math.abs(a.envelopeValue(e,.2)-1)<1e-8);
 assert(Math.abs(a.envelopeValue(e,.35)-.75)<1e-8);
 assert(Math.abs(a.envelopeValue(e,.7)-.5)<1e-8);
 assert(Math.abs(a.envelopeValue(e,1.2)-.25)<1e-8);
 assert(a.envelopeValue(e,1.6)===0);
 assert.equal(a.normalizeAdsr({enabled:true,attack:Infinity,release:99,sustain:-1},'pad').release,3);
});
test('legacy groove is byte-identical with ADSR disabled',async()=>{
 const p=g.groovePreset('rituel');p.bars=1;
 const old=Buffer.from(await g.renderGroove(p).arrayBuffer());
 p.voices.forEach(v=>v.adsr=a.envelopeDefaults(v.kind));
 const disabled=Buffer.from(await g.renderGroove(p).arrayBuffer());
 assert.deepEqual(old,disabled);
});
test('ADSR changes the rendered WAV amplitude and keeps tails aligned across stems',async()=>{
 const p=g.groovePreset('empty');p.bpm=120;p.bars=1;p.voices[0].notes[0]=0;p.voices[0].index=0;p.voices[0].level=.4;
 p.voices[0].adsr={enabled:true,attack:.2,decay:.3,sustain:.5,hold:.4,release:.6};
 const bytes=Buffer.from(await g.renderGroove(p,0).arrayBuffer());
 const rms=(from,to)=>{let sum=0,n=0;for(let i=Math.round(from*48000);i<Math.round(to*48000);i++){const x=bytes.readInt16LE(44+4*i);sum+=x*x;n++}return Math.sqrt(sum/n)};
 assert(rms(.02,.04)<rms(.17,.19)*.3);
 assert(rms(.6,.7)<rms(.19,.21)*.65&&rms(.6,.7)>rms(.19,.21)*.35);
 assert(rms(1.38,1.4)<rms(.6,.7)*.3);
 assert(rms(1.52,1.6)===0);
 p.voices[0].notes[15]=0;p.keepTail=true;
 const b=Buffer.from(await g.renderGroove(p,0).arrayBuffer());
 const quiet=Buffer.from(await g.renderGroove(p,1).arrayBuffer());
 assert.equal(b.length,quiet.length);
 assert.equal((b.length-44)/192000,3.375);
 assert(b.subarray(44+2*192000).some(x=>x!==0));
 p.keepTail=false;assert.equal((await g.renderGroove(p)).size,44+2*192000);
});
