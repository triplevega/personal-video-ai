import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const buildSource=await build({entryPoints:[fileURLToPath(new URL('../src/lora-captions.ts',import.meta.url))],bundle:true,format:'esm',write:false});
const {completeCastingCaptions,readCaptionFiles}=await import('data:text/javascript;base64,'+Buffer.from(buildSource.outputFiles[0].contents).toString('base64'));
const ref=(id,name,caption='')=>({id,file:new File(['pic'],name,{type:'image/png'}),caption});
const txt=(name,text)=>new File([text],name,{type:'text/plain'});
test('recover only empty known casting views',()=>{
  const cast='cast-27fa9301';
  const empty=ref('00112233-0000-4444-8888-0123456789ab',cast+'-profileRight-00112233.png');
  const set=ref('00112234-0000-4444-8888-0123456789ab',cast+'-master-00112234.png','légende retouchée');
  const foreign=ref('00112235-0000-4444-8888-0123456789ab','un-portrait.png');
  const old=ref('00112236-0000-4444-8888-0123456789ab','cast-27fa930a-profile-00112236.png');
  const wrongJob=ref('00112237-0000-4444-8888-0123456789ab',cast+'-profile-00112236.png');
  const filled=completeCastingCaptions([empty,set,foreign,old,wrongJob],cast);
  assert.match(filled[0].caption,/droite/);
  assert.equal(filled[0].captionSource,'casting');
  assert.equal(filled[1],set);
  assert.equal(filled[2],foreign); assert.equal(filled[3],old); assert.equal(filled[4],wrongJob);
  assert.equal(completeCastingCaptions(filled,cast),filled);
});
test('pair text and image basenames without overwriting existing captions',async()=>{
  const refs=[ref('a','mara_01.png'),ref('b','mara_02.png','texte sauvegardé'),ref('c','Profil_É.jpg'),ref('d','angle_12.webp')];
  const files=[txt('MARA_01.TXT','\ufeffmrvale27, face\r\n'),txt('mara_02.txt','autre'),txt('profil_E\u0301.txt','de côté'),txt('orphan.txt','autre'),txt('angle_12.txt',new Uint8Array([0xff]))];
  const result=await readCaptionFiles(refs,files);
  assert.deepEqual([...result.patches],[['a','mrvale27, face'],['c','de côté']]);
  assert.equal(result.ignored,3);
});
test('ignore ambiguous filenames and duplicate text files',async()=>{
  const refs=[ref('a','same.png'),ref('b','same.webp'),ref('c','duplicate.png')];
  const result=await readCaptionFiles(refs,[txt('same.txt','one'),txt('duplicate.txt','one'),txt('Duplicate.txt','two')]);
  assert.equal(result.patches.size,0); assert.equal(result.ignored,3);
});
