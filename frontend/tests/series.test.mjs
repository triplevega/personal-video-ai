import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const result=await build({entryPoints:[fileURLToPath(new URL('../src/series-model.ts',import.meta.url))],bundle:true,format:'esm',write:false});
const m=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'));
const series=()=>{const s=m.newSeries();s.episodes[0].id='e1';return s;};
const bulletin=(episode='S01E01')=>({schema:'v-studio:series-watch:1',cards:[{title:'A study',date:'2026',source:'Study',url:'https://example.com/paper',evidence:'Prépublication',result:'An observation',limit:'Not proof',proposal:'A new idea',episode}]});
test('series JSON is validated and preserves content',()=>{
 const s=series();s.episodes[0].synopsis='Original';assert.deepEqual(m.parseSeries(JSON.parse(JSON.stringify(s))),s);
 const broken=structuredClone(s);broken.episodes.push({...broken.episodes[0]});assert.throws(()=>m.parseSeries(broken));
 assert.throws(()=>m.parseSeries({...s,schema:2}));
});
test('bulletin import validates links and episode IDs, does not mark a card accepted',()=>{
 const s=series();const cards=m.readWatchBulletin(bulletin(),s);assert.equal(cards[0].episodeId,'e1');assert.equal(cards[0].status,'À étudier');
 assert.throws(()=>m.readWatchBulletin(bulletin('S09E42'),s));
 const invalid=bulletin();invalid.cards[0].url='javascript:alert(1)';assert.throws(()=>m.readWatchBulletin(invalid,s));
 assert.equal(m.mergeWatch(cards,m.readWatchBulletin(bulletin(),s)).added,0);
});
test('only retained prose with complete evidence adds a scene and makes a rollback version',()=>{
 const s=series(),e=s.episodes[0];e.scenes='Original scene';let [w]=m.readWatchBulletin(bulletin(),s);
 assert.equal(m.applyWatch(e,w),e);
 w={...w,status:'Retenue'};assert.equal(m.applyWatch(e,{...w,limit:''}),e);
 const updated=m.applyWatch(e,w);assert.match(updated.scenes,/Original scene/);assert.match(updated.scenes,/A new idea/);assert.equal(updated.versions[0].scenes,'Original scene');
 assert.equal(m.applyWatch(updated,w),updated);
 const restored=m.restoreSnapshot(updated,updated.versions[0]);assert.equal(restored.scenes,'Original scene');assert.equal(restored.integrated.length,0);assert.equal(restored.versions[0].scenes,updated.scenes);
});
test('continuity flags inverted narrative reveal, resolved thread without reveal, and incomplete retained sources',()=>{
 const s=series();const e2=m.newEpisode(1,2);e2.id='e2';s.episodes.push(e2);
 s.threads=[{...m.emptyThread('e2'),title:'Early reveal',reveal:'e1'},{...m.emptyThread('e1'),title:'Missing reveal',state:'Résolu'}];s.watch=[{...m.emptyWatch('e1'),title:'Incomplete',status:'Retenue'}];
 assert.equal(m.continuityChecks(s).length,3);
});
test('scenario transfer is stable, keeps episode text and contains relevant retained evidence',()=>{
 const s=series(),e=s.episodes[0];e.synopsis='Episode synopsis';e.scenes='Scene';e.dialogues='Dialogue';
 const [w]=m.readWatchBulletin(bulletin(),s);s.watch=[{...w,status:'Retenue'},{...w,id:'other',title:'Unaccepted',status:'À étudier'}];
 const t=m.buildTransfer(s,e);assert.equal(t.sourceId,s.id+':e1');assert.equal(t.synopsis,e.synopsis);assert.match(t.context,/Not proof/);assert.doesNotMatch(t.context,/Unaccepted/);assert.equal(t.scenes,e.scenes);
 assert.deepEqual(m.readScenarioRevision({projects:[{sourceEpisodeId:t.sourceId,texts:{scenario:'New scene',synopsis:'',dialogues:'New dialogue'}}]},t.sourceId),{scenes:'New scene',dialogues:'New dialogue'});
 assert.equal(m.readScenarioRevision({projects:[{sourceEpisodeId:'other',texts:{scene:'x'}}]},t.sourceId),null);
});
