const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
test('burst saves coalesce without losing writes arriving during disk IO',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'twl-db-'));process.env.DATA_DIR=dir;
 const db=require('../src/database');await db.loadDatabase();
 const original=fs.writeFile;let writes=0,release,started;
 const entered=new Promise(r=>started=r),gate=new Promise(r=>release=r);
 fs.writeFile=async(...args)=>{writes++;if(writes===1){started();await gate;}return original(...args);};
 try{
  const first=db.editGuildConfig('g',g=>({...g,first:true}));await entered;
  const promises=[];for(let n=0;n<500;n++)promises.push(db.editGuildConfig('g',g=>({...g,count:n})));
  release();await Promise.all([first,...promises]);
  assert.equal(writes,2);const saved=JSON.parse(await fs.readFile(path.join(dir,'settings.json')));
  assert.deepEqual(saved.guilds.g,{first:true,count:499});
  await db.editGuildConfig('g',g=>({...g,after:true}));
  assert.equal(JSON.parse(await fs.readFile(path.join(dir,'settings.json'))).guilds.g.after,true);
  const state={guilds:{g:{moderation:{outbox:{done:{status:'sent',payload:{content:'old'},messageId:'123'},pending:{status:'pending',payload:{content:'retry'}}},cases:{1:{reason:'keep'}}}}},warnings:{}};
  await original(path.join(dir,'settings.json'),JSON.stringify(state));await db.loadDatabase();
  const compact=db.getGuildConfig('g');assert.equal(compact.moderation.outbox,undefined);assert.equal(db.getOutbox('g','done').messageId,'123');assert.equal(db.getOutbox('g','pending').payload.content,'retry');assert.equal(compact.moderation.cases[1].reason,'keep');
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(dir,'settings.before-sqlite-outbox.json'))),state);
  await db.closeDatabase();
 }finally{release?.();fs.writeFile=original;}
});
test('unreachable DM is terminal while transient delivery remains retryable',async()=>{
 const {createModerationRecords}=require('../src/features/moderation-records');
 let cfg={moderation:{outbox:{dead:{id:'dead',recipientId:'u',payload:{content:'x'},status:'pending'},retry:{id:'retry',channelId:'c',payload:{content:'x'},status:'pending'}}}};
 const guild={id:'g',channels:{fetch:async()=>({send:async()=>{throw Error('Network down');}})}};
 const audit=createModerationRecords({db:{getGuildConfig:()=>cfg,editGuildConfig:async(_,fn)=>{cfg=fn(cfg);}},client:{guilds:{cache:new Map([['g',guild]])},users:{fetch:async()=>({send:async()=>{throw Object.assign(Error('No mutual guild'),{code:50278});}})}}});
 await audit.tick();assert.equal(cfg.moderation.outbox.dead.status,'undeliverable');assert.equal(cfg.moderation.outbox.retry.status,'pending');assert.ok(cfg.moderation.outbox.retry.nextAttemptAt>Date.now());
});
