import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const result=await build({entryPoints:[fileURLToPath(new URL('../src/montage-model.ts',import.meta.url))],bundle:true,format:'esm',write:false});
const m=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'));
test('montage chronology matches frame based overlaps and reserves half of each clip',()=>{
 const p=(n,transition='cut',overlap=.5)=>({id:String(n),clip:{id:'x',title:'x'},duration:n,inPoint:0,outPoint:n,transition,overlap});
 const timeline=m.frameTimeline([p(2),p(2,'dissolve'),p(1,'black',3),p(1)]);
 assert.deepEqual(timeline.map(({start,end,overlap})=>[start,end,overlap]),[[0,2,0],[1.5,3.5,.5],[3,4,.5],[4,5,0]]);
 assert.equal(m.slicesFor([p(2),p(2,'dissolve')]).at(-1).end,4);
});
