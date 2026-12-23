import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';
async function mod(path){const r=await build({entryPoints:[fileURLToPath(new URL(path,import.meta.url))],bundle:true,format:'esm',write:false});return import('data:text/javascript;base64,'+Buffer.from(r.outputFiles[0].contents).toString('base64'));}
const t=await mod('../src/dnb-templates.ts'),g=await mod('../src/groove-model.ts');
test('50 original, unique, editable DnB templates, 10 in each family',()=>{
 assert.equal(t.dnbTemplates.length,50);assert.equal(new Set(t.dnbTemplates.map(x=>x.id)).size,50);assert.equal(new Set(t.dnbTemplates.map(x=>x.name)).size,50);
 for(const family of t.dnbFamilies)assert.equal(t.dnbTemplates.filter(x=>x.family===family).length,10);
 const signatures=new Set();
 for(const x of t.dnbTemplates){
   const p=t.templateGroove(x.id);assert(p.bpm>=160&&p.bpm<=180);
   assert.equal(p.voices.length,4);assert(p.voices.every(v=>v.notes.length===16&&v.notes.some(n=>n>=0)));
   assert(p.voices.every(v=>v.notes.every(n=>Number.isInteger(n)&&n>=-1&&n<=(v.kind==='drum'?2:11))));
   assert(g.parseGroove(JSON.stringify(p)));
   signatures.add(JSON.stringify([p.bpm,p.voices.map(v=>v.notes),p.voices[0].timbre]));
   const before=t.templateGroove(x.id);p.voices[0].notes[0]=-1;assert.deepEqual(t.templateGroove(x.id),before);
 }
 assert.equal(signatures.size,50);
 assert.throws(()=>t.templateGroove('bogus'));
});
test('all 50 templates synthesize distinct, bounded non-silent stereo WAV loops',async()=>{
 const hashes=new Set();
 for(const x of t.dnbTemplates){
   const p=t.templateGroove(x.id);p.bars=1;
   const wav=Buffer.from(await g.renderGroove(p).arrayBuffer());
   assert.equal(wav.toString('ascii',0,4),'RIFF');assert.equal(wav.readUInt16LE(22),2);
   assert.equal(wav.length,44+Math.round(4*60/p.bpm*48000)*4);
   let peak=0;for(let i=44;i<wav.length;i+=2)peak=Math.max(peak,Math.abs(wav.readInt16LE(i)));
   assert(peak>1000&&peak<=Math.ceil(.85*32767),x.name);
   hashes.add(createHash('sha256').update(wav).digest('hex'));
 }
 assert.equal(hashes.size,50);
});
