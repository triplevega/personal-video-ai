import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const fromSource = await build({entryPoints:[fileURLToPath(new URL('../src/creation-bridge.ts', import.meta.url))], bundle:true, format:'esm', write:false});
const { archivedCreationLink, directorPath, directorTransfer } = await import('data:text/javascript;base64,'+Buffer.from(fromSource.outputFiles[0].contents).toString('base64'));

test('archived creations target the Réalisation section of the current document',()=>{
  const id='92cc64a2-bc83-4d58-a73d-97fe004d8098';
  for(const kind of ['image','clip']){
    assert.equal(archivedCreationLink(kind,id),directorPath+'?'+kind+'='+id);
    assert.deepEqual([...new URLSearchParams(directorTransfer(archivedCreationLink(kind,id)))],[[kind,id]]);
  }
  assert.equal(directorTransfer('#images?image='+id),'');
  assert.equal(directorTransfer('#realisation'),'');
  assert.equal(directorTransfer('#realisation?reception=1'),'reception=1');
});
