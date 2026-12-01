const fs=require('node:fs/promises'),path=require('node:path');
const directory=path.resolve(process.env.DATA_DIR||path.join(__dirname,'../data'));
let state={guilds:{},warnings:{}},queue=Promise.resolve(),failure=null,writing=false,dirty=false;
let failureHandler=e=>{console.error('Persistence failed:',e.message);process.exit(1);};
let outbox;
async function loadDatabase(){
 await fs.mkdir(directory,{recursive:true});
 outbox?.close();
 require('./outbox-store').migrateLegacy(directory);
 outbox=require('./outbox-store').createOutboxStore(directory);
 try{state=JSON.parse(await fs.readFile(path.join(directory,'settings.json'),'utf8'));if(!state.guilds||!state.warnings)throw Error('Invalid database format');}catch(e){if(e.code!=='ENOENT')throw e;}
}
function assertDatabaseReady(){if(failure)throw failure;}
function saveDatabase(){
 assertDatabaseReady();outbox.drain(state);dirty=true;
 if(!writing){
  writing=true;
  queue=Promise.resolve().then(async()=>{
   try{while(dirty){dirty=false;const snapshot=JSON.stringify(state);const file=path.join(directory,'settings.json');await fs.writeFile(file+'.tmp',snapshot);await fs.rename(file+'.tmp',file);}}
   finally{writing=false;}
  });
  queue.catch(e=>{if(!failure){failure=e;failureHandler(e);}});
 }
 return queue;
}
const getGuildConfig=id=>{assertDatabaseReady();return state.guilds[id]||{};};
const editGuildConfig=(id,fn)=>{assertDatabaseReady();state.guilds[id]=fn(getGuildConfig(id));return saveDatabase();};
const listWarnings=(g,u)=>state.warnings[`${g}:${u}`]||[];
async function addWarning(g,u,w){assertDatabaseReady();state.warnings[`${g}:${u}`]=[...listWarnings(g,u),w];await saveDatabase();return listWarnings(g,u);}
const guildWarningRecords=g=>Object.entries(state.warnings).filter(([k])=>k.startsWith(g+':')).flatMap(([k,ws])=>ws.map((w,i)=>({...w,userId:k.slice(g.length+1),warningNumber:i+1})));
module.exports={directory,loadDatabase,getGuildConfig,editGuildConfig,saveDatabase,assertDatabaseReady,listWarnings,addWarning,guildWarningRecords,pendingOutbox:(g,n)=>outbox.pending(g,n),getOutbox:(g,id)=>outbox.get(g,id),caseOutbox:(g,n)=>outbox.forCase(g,n),patchOutbox:(g,id,patch)=>outbox.patch(g,id,patch),closeDatabase:async()=>{await queue;outbox?.close();outbox=null;},setDatabaseFailureHandler:fn=>{failureHandler=fn;}};
