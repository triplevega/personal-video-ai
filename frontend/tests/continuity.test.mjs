import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const result = await build({entryPoints:[fileURLToPath(new URL('../src/director/continuity.tsx',import.meta.url))], bundle:true, format:'esm',write:false});
const {continuityCandidates,defaultComparison,comparisonTake,comparisonTime} = await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'));
const done=(id)=>({id,phase:'completed'});
const shot=(id,takes,extra={})=>({id,title:id,takes,...extra});
test('continuity ignores black and unfinished plans and follows film order',()=>{
 const a=shot('a',[done('1')]), b=shot('b',[done('2')]), c=shot('c',[done('3')]);
 const film={scenes:[{shots:[a,shot('pending',[{id:'4',phase:'queued'}]),b]},{shots:[shot('black',[done('5')],{blackFrame:true}),c]}]};
 const plans=continuityCandidates(film);
 assert.deepEqual(plans.map(x=>x.shot.id),['a','b','c']);
 assert.match(plans[2].label,/S2 · P2/);
 assert.deepEqual(defaultComparison(plans,'a'),['a','b']);
 assert.deepEqual(defaultComparison(plans,'c'),['b','c']);
 assert.deepEqual(defaultComparison(plans,'missing'),['a','b']);
 assert.deepEqual(defaultComparison([],''),['','']);
});
test('comparison favors explicit completed take, then approved, never a running take',()=>{
 const p=shot('a',[done('new'),done('approved'),{id:'running',phase:'running'}],{approvedTake:'approved'});
 assert.equal(comparisonTake(p).id,'approved');
 assert.equal(comparisonTake(p,'running').id,'approved');
 assert.equal(comparisonTake(p,'new').id,'new');
});
test('cut comparison stops just before EOF and handles very short clips',()=>{
 assert.equal(comparisonTime(2,'start'),0);
 assert.equal(comparisonTime(2,'end'),1.95);
 assert.equal(comparisonTime(2,'middle'),1);
 assert.equal(comparisonTime(.02,'end'),0);
 assert.equal(comparisonTime(Infinity,'end'),0);
});
