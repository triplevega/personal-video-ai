import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const result=await build({entryPoints:[fileURLToPath(new URL('../src/voice-reading.ts',import.meta.url))],bundle:true,format:'esm',write:false});
const m=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'));
test('prepare only typographical repairs, preserve paragraph and lexical hyphens',()=>{
 const raw='Une con\u00ad\nscience  , ici.\nUne phrase.\n\nUn porte-\nmonnaie vaut 3,14 euros.';
 assert.equal(m.prepareReading(raw),'Une conscience, ici. Une phrase.\n\nUn porte-monnaie vaut 3,14 euros.');
});
test('natural segmentation preserves decimals, abbreviations, words and paragraph pause',()=>{
 const s=m.DEFAULT_READING;
 const parts=m.naturalParts('M. Dupont dit : « Bonjour, tout va bien. »\n\nIl mesure 3,14. Vraiment ?',s);
 assert.deepEqual(parts.map(p=>p.text),['M. Dupont dit :','« Bonjour,','tout va bien. »','Il mesure 3,14.','Vraiment ?']);
 assert.deepEqual(parts.map(p=>p.pauseMs),[200,200,900,500,500]);
 assert.equal(m.naturalParts('Bonjour, monsieur.',{...s,comma:0}).length,1);
});
test('settings clamp and default to old reader',()=>{
 assert.equal(m.parseReading({engine:'other',comma:9000,sentence:-5}).engine,'omnivoice');
 assert.equal(m.parseReading({}).natural,false);
 assert.equal(m.parseReading({comma:9000}).comma,2500);
});
test('join WAV includes exact silence samples without modifying audio data',()=>{
 const wav=m.joinPcm([{samples:new Float32Array([0.5,-0.5]),pauseMs:200},{samples:new Float32Array([1]),pauseMs:500}],1000);
 const d=new DataView(wav);assert.equal(d.getUint32(40,true),703*2);assert.equal(d.getInt16(44,true),16383);assert.equal(d.getInt16(46,true),-16384);
 for(let at=48;at<448;at+=2)assert.equal(d.getInt16(at,true),0);
 assert.equal(d.getInt16(448,true),32767);
});
test('batch lengths bounded and ordered',()=>{
 const parts=m.naturalParts('Une phrase. '.repeat(60),m.DEFAULT_READING);
 const groups=m.groupParts(parts);assert.equal(groups.flat().length,60);assert.ok(groups.every(g=>g.length<=10));assert.deepEqual(groups.flat(),parts);
});
test('punctuation chunks retain text and paragraphs, bounded at 2200 characters',()=>{
 const orig=('Le monde est vaste, voici une phrase. '.repeat(60)+'\n\n'+'Une autre idée. '.repeat(170)).trim();
 const parts=m.punctuationChunks(orig);
 assert.ok(parts.length>1);assert.ok(parts.every(x=>x.text.length<=2200));
 assert.equal(parts.map(x=>x.text+x.separator).join('').replace(/\s+/g,' '),orig.replace(/\s+/g,' '));
 assert.equal(m.parseReading({autoPunctuation:true}).autoPunctuation,true);
 assert.equal(m.parseReading({}).autoPunctuation,false);
});
test('buffer prepares two groups before playback and prepares next while listening',async()=>{
 const events=[];let release;
 const first=new Promise(ok=>release=ok);const ctrl=new AbortController();
 const task=m.readBuffered(async function*(signal){for(let i=1;i<=5;i++){if(signal.aborted)return;events.push('gen'+i);yield i;}},async i=>{events.push('play'+i);if(i===1)await first;},ctrl.signal,true);
 await new Promise(ok=>setTimeout(ok,20));
 assert.deepEqual(events.slice(0,2),['gen1','gen2']);assert.ok(events.includes('play1')&&events.includes('gen3'));
 assert.ok(!events.includes('gen4'));release();await task;
 assert.deepEqual(events.filter(x=>x.startsWith('play')),['play1','play2','play3','play4','play5']);
});
test('buffer cancels future synthesis when listening stops',async()=>{
 const ctrl=new AbortController();let closed=false;let played=0;
 await m.readBuffered(async function*(signal){try{for(let i=0;i<20;i++){if(signal.aborted)return;yield i;}}finally{closed=true;}},async ()=>{played++;ctrl.abort();},ctrl.signal,true);
 assert.equal(played,1);assert.equal(closed,true);
});
