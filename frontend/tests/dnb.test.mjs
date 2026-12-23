import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
async function mod(path){const r=await build({entryPoints:[fileURLToPath(new URL(path,import.meta.url))],bundle:true,format:'esm',write:false});return import('data:text/javascript;base64,'+Buffer.from(r.outputFiles[0].contents).toString('base64'));}
const d=await mod('../src/dnb-model.ts'),g=await mod('../src/groove-model.ts');
const rms=(arr)=>Math.sqrt(arr.reduce((s,x)=>s+x*x,0)/arr.length);
test('timbre engines are finite, audibly nonzero and distinct, filter changes harmonics',()=>{
 const samples=(mode,patch)=>{const s=d.textureSampler(d.normalizeTimbre({...d.timbreDefaults[mode],...patch}),65.406,48000,1.5,2.4);return Array.from({length:24000},(_,i)=>s(i/24000))};
 const a=samples('reese',{cutoff:10000,sub:0,motion:0}),b=samples('reese',{cutoff:120,sub:0,motion:0});
 assert(a.every(Number.isFinite)&&b.every(Number.isFinite));
 assert(rms(a)>.05&&rms(b)>.02);
 const high=x=>rms(x.slice(1).map((v,i)=>v-x[i]));
 assert(high(a)>high(b)*2);
 for(const mode of ['sub','analog','metal']){const c=samples(mode,{});assert(rms(c)>.02);assert.notDeepEqual(c.slice(0,200),a.slice(0,200));}
 assert.equal(d.normalizeTimbre({mode:'x',cutoff:Infinity}).mode,'fm');
});
test('break kit layers hats and ghost notes, swing only shifts alternate steps',()=>{
 const k=d.normalizeKit({style:'break',hats:true,ghosts:true,hatLevel:.3});
 assert.equal(d.breakHits(0,0,k).length,2);assert.equal(d.breakHits(-1,3,k)[0].note,1);
 assert.equal(d.breakHits(-1,2,k)[0].note,2);assert.deepEqual(d.breakHits(-1,3,d.normalizeKit({})),[]);
 assert.equal(d.swingTime(.1,2,.2),.2);assert(Math.abs(d.swingTime(.1,1,.2)-.12)<1e-8);
});
test('techstep and atmospheric presets produce four synchronized, non-silent stereo stems and valid WAV',async()=>{
 for(const key of ['techstep','liquid']){
  const p=g.groovePreset(key);p.bars=1;
  const mix=Buffer.from(await g.renderGroove(p).arrayBuffer());
  assert.equal(mix.readUInt16LE(22),2);
  assert.equal((mix.length-44)/192000,Math.round(4*60/p.bpm*48000)/48000);
  for(let i=0;i<4;i++){const stem=Buffer.from(await g.renderGroove(p,i).arrayBuffer());assert.equal(stem.length,mix.length);assert(stem.subarray(44).some(n=>n!==0));}
  let peak=0;for(let i=44;i<mix.length;i+=2)peak=Math.max(peak,Math.abs(mix.readInt16LE(i)));
  assert(peak>1000&&peak<=Math.ceil(.85*32767));
 }
});
test('automatic hats play even on empty drum grid, and old FM is unchanged when defaults are loaded',async()=>{
 const p=g.groovePreset('empty');p.bars=1;p.voices[3].kit=d.normalizeKit({style:'break',hats:true,hatLevel:.5});
 const b=Buffer.from(await g.renderGroove(p,3).arrayBuffer());assert(b.subarray(44).some(n=>n!==0));
 const old=g.groovePreset('rituel');old.bars=1;
 const a=Buffer.from(await g.renderGroove(old).arrayBuffer());
 old.voices.forEach(v=>{v.timbre=d.normalizeTimbre(undefined);v.kit=d.normalizeKit(undefined)});old.swing=0;
 const newer=Buffer.from(await g.renderGroove(old).arrayBuffer());assert.deepEqual(a,newer);
});
