import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const result=await build({entryPoints:[fileURLToPath(new URL('../src/desktop-backup.ts',import.meta.url))],bundle:true,format:'esm',write:false});
const m=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'));
const data=()=>({local:[{key:'v-studio:scenario:1',value:'Scénario'}],databases:[
 {db:'v-studio-references',rows:[{key:'one',value:{id:'one',entries:[{image:new File([new Uint8Array([0,2,255])],'photo.png',{type:'image/png',lastModified:17}),note:'Référence'}]}}]},
 {db:'pva-lora-studio',rows:[{key:'current',value:{missing:undefined,blob:new Blob(['ok'],{type:'image/png'})}}]}
]});
test('archive preserves text, exact binary content and File metadata',async()=>{
 const restored=await m.parseArchive(m.archiveOf(data()));
 assert.equal(restored.local[0].value,'Scénario');
 const f=restored.databases[0].rows[0].value.entries[0].image;
 assert(f instanceof File);assert.equal(f.name,'photo.png');assert.equal(f.lastModified,17);assert.equal(f.type,'image/png');
 assert.deepEqual([...new Uint8Array(await f.arrayBuffer())],[0,2,255]);
 assert.equal(await restored.databases[1].rows[0].value.blob.text(),'ok');
 assert.equal(restored.databases[1].rows[0].value.missing,undefined);
});
test('truncated or foreign backup is refused before writing',async()=>{
 const file=m.archiveOf(data());
 await assert.rejects(m.parseArchive(file.slice(0,file.size-1)));
 await assert.rejects(m.parseArchive(new Blob(['hello'])));
 const bad=data();bad.local.push({key:'outside-studio',value:'private'});
 await assert.rejects(m.parseArchive(m.archiveOf(bad)));
 const db=data();db.databases.push({db:'outside',rows:[]});
 await assert.rejects(m.parseArchive(m.archiveOf(db)));
});
test('counts collisions and admits only known localStorage keys',()=>{
 assert.equal(m.countConflicts(data(),data()),3);
 assert.equal(m.countConflicts(data(),{local:[],databases:[]}),0);
 assert(m.allowedKey('pva-montage-v1:11111111-2222-3333-4444-555555555555'));
 assert(!m.allowedKey('pva-montage-v1:unknown'));
 assert(!m.allowedKey('apiKey'));
});
