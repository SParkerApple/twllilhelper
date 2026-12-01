const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createOutboxStore,migrateLegacy}=require('../src/outbox-store');
test('large legacy queue is preserved on disk with bounded reads and durable idempotency',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'twl-outbox-'));
 const entries={};for(let n=0;n<4000;n++)entries['e'+n]={id:'e'+n,status:'pending',payload:{content:'x'.repeat(5000)},caseNumber:n===0?1:null};
 entries.sent={id:'sent',status:'sent',messageId:'123'};
 entries.dead={id:'dead',status:'pending',recipientId:'u',lastError:'50007',payload:{content:'preserved'}};
 const state={guilds:{g:{moderation:{outbox:entries,cases:{1:{reason:'retain'}}},tickets:{t:{status:'open'}}}},warnings:{}};
 const file=path.join(dir,'settings.json');fs.writeFileSync(file,JSON.stringify(state));
 assert.equal(migrateLegacy(dir),4002);assert.ok(fs.statSync(file).size<1000);
 assert.deepEqual(JSON.parse(fs.readFileSync(file)).guilds.g.tickets,{t:{status:'open'}});
 let store=createOutboxStore(dir);
 assert.equal(store.pending('g').length,20);assert.equal(store.get('g','e3999').payload.content.length,5000);
 assert.equal(store.get('g','dead').status,'undeliverable');assert.equal(store.get('g','dead').payload.content,'preserved');
 store.patch('g','e0',{status:'sent',payload:undefined,messageId:'posted'});store.close();
 // Simulate interruption after SQLite commit but before replacing legacy settings.
 fs.writeFileSync(file,JSON.stringify(state));assert.equal(migrateLegacy(dir),4002);
 store=createOutboxStore(dir);assert.equal(store.get('g','e0').status,'sent');assert.equal(store.get('g','e0').messageId,'posted');
 assert.equal(store.forCase('g',1).length,1);assert.ok(!store.pending('g').some(e=>['e0','dead','sent'].includes(e.id)));
 store.put('g',{id:'e0',status:'pending',payload:{content:'duplicate'}});assert.equal(store.get('g','e0').status,'sent');
 store.close();assert.equal(migrateLegacy(dir),0);
});
