import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const result=await build({entryPoints:[fileURLToPath(new URL('../src/chat-model.ts',import.meta.url))],bundle:true,format:'esm',write:false});
const m=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'));
test('chat storage preserves separate conversations and complete alternating turns',()=>{
 const s=m.newChatState();s.conversations[0].messages=[{role:'user',content:'Question'},{role:'assistant',content:'Réponse',model:'test',incomplete:false}];s.conversations.push(m.newConversation('Nouvelle discussion','Contexte'));
 assert.deepEqual(m.parseChatState(JSON.parse(JSON.stringify(s))).conversations.map(c=>c.title),s.conversations.map(c=>c.title));
 assert.throws(()=>m.parseChatState({...s,conversations:[{...s.conversations[0],messages:[{role:'assistant',content:'x'}]}]}));
});
test('history window keeps latest user and whole previous pairs within budget',()=>{
 const messages=[{role:'user',content:'Old question'},{role:'assistant',content:'x'.repeat(100)},{role:'user',content:'New question'},{role:'assistant',content:'New answer',model:'test'},{role:'user',content:'Latest question'}];
 const w=m.historyWindow(messages,50);
 assert.deepEqual(w.map(x=>x.role),['user','assistant','user']);assert.equal(w[0].content,'New question');assert.equal(w.at(-1).content,'Latest question');assert.equal(w[1].model,undefined);
 assert.throws(()=>m.historyWindow([{role:'assistant',content:'x'}]));
});
