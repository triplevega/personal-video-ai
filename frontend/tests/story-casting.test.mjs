import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { unzipSync,strFromU8 } from 'fflate';
async function bundle(name){
 const result=await build({entryPoints:[fileURLToPath(new URL('../src/'+name+'.ts',import.meta.url))],bundle:true,format:'esm',write:false});
 return import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'));
}
const { sampleSynopsis,castStory,castingImagePrompt,castingIdentity,castingBrief }=await bundle('story-casting');
const { makeTrainingZip,newDraft }=await bundle('lora-project');
test('the synopsis changes the casting, reasons, and film references',()=>{
 const mara=castStory(sampleSynopsis);
 const family=castStory('Une mère revient dans la maison de son enfance après un deuil. Son frère refuse que la famille change les habitudes du repas.');
 const crew=castStory('Un équipage isolé dans un vaisseau répond à un signal inconnu. Après une panne, la responsable doit choisir qui réveiller.');
 assert.equal(mara.theme,'Technologie et surveillance');
 assert.equal(mara.cards.length,3);
 assert.match(mara.cards[0].reference.title,/Blow Out/);
 assert.match(mara.cards[1].storyCue,/responsable/);
 assert.match(mara.cards[2].storyCue,/collègue/);
 assert.notEqual(family.theme,mara.theme);
 assert.notEqual(family.cards[0].look,mara.cards[0].look);
 assert.match(crew.cards[0].reference.title,/Alien/);
 assert.deepEqual(castStory(sampleSynopsis),mara);
});
test('short summaries are rejected and a manual angle is honored',()=>{
 assert.equal(castStory('Une inconnue.'),null);
 assert.equal(castStory(sampleSynopsis,'intime').theme,'Intimité, famille et routine');
 assert.equal(castStory('Sacha hésite à entrer, tourne deux fois en rond puis repart en suivant son ombre.').theme,'Présence et contraste');
});
test('the prompt uses the editable look, not movie titles or the whole synopsis',()=>{
 const prompt=castingImagePrompt('cheveux courts, veste de toile bleue');
 assert.match(prompt,/personnage adulte fictif original/);
 assert.match(prompt,/toile bleue/);
 assert.doesNotMatch(prompt,/Mara|Blow Out|caméras de surveillance/);
 const id=castingIdentity('Élise de la Porte du Fond');
 assert.match(id.token,/^cast_[a-z0-9_]{5,19}$/);
 assert.equal(id.name,'Élise de la Porte du Fond');
});
test('the linked brief is separate from captions in the LoRA export',async()=>{
 const cast=castStory(sampleSynopsis).cards[0];
 const storyBrief=castingBrief(cast,'Mara');
 const draft={...newDraft,...castingIdentity('Mara'),storyBrief,refs:[0,1,2].map(n=>({id:String(n),file:new File([new Uint8Array([137,80,78,71])],n+'.png',{type:'image/png'}),caption:'portrait de face'}))};
 const blob=await makeTrainingZip(draft);
 const archive=unzipSync(new Uint8Array(await blob.arrayBuffer()));
 assert.equal(strFromU8(archive['lora-projects/mara/FICHE-CASTING.txt']),storyBrief+'\n');
 assert.equal(strFromU8(archive['lora-projects/mara/dataset/ref-001.txt']),draft.token+', portrait de face\n');
});
