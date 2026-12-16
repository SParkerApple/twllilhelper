const { EmbedBuilder, PermissionFlagsBits, OverwriteType } = require('discord.js');
const c=require('../config.json');
const CHANNEL_ID='1566163939774046249';
const TITLE='📋 CAD Setup Guide';
const DESCRIPTION=`To ensure your CAD is set up correctly and you have access to the appropriate departments and features, please follow the instructions below.

Our server uses **Discord roles rather than permission keys** to manage CAD permissions.

## 🔗 How to Set Up Your CAD

**Step 1 — Link In-Game**
- Join our FiveM server.
- Type \`/link\` in the in-game chat.
- Follow any instructions provided.

**Step 2 — Sync Your Discord Roles**
- Return to our Discord server.
- Run the \`/sync\` command.
- If a link appears, **you must click it and link your Discord account to CAD**.
- Complete the linking and authorisation process.

**Step 3 — Verify Your Access**
- Refresh your CAD.
- Ensure you have access to the appropriate departments and features based on your Discord roles.

## ⚠️ Important Information

- You do **not** need permission keys to access departments.
- Your CAD permissions are determined by your Discord roles.
- Make sure you are linking the correct Discord account.
- If your permissions are missing, try running \`/sync\` again.

If you are still experiencing issues after completing all the steps above, please ask for assistance in <#1570764465304117248>. A member of staff will assist you as soon as possible.`;
const BLOCKED=PermissionFlagsBits.SendMessages|PermissionFlagsBits.SendMessagesInThreads|PermissionFlagsBits.CreatePublicThreads|PermissionFlagsBits.CreatePrivateThreads;
const ALLOW_BOT=PermissionFlagsBits.ViewChannel|PermissionFlagsBits.SendMessages|PermissionFlagsBits.SendMessagesInThreads|PermissionFlagsBits.EmbedLinks|PermissionFlagsBits.ReadMessageHistory;
const busy=new Set();
function payload({ping=false}={}){return {content:'@everyone',embeds:[new EmbedBuilder().setColor(0x3498db).setTitle(TITLE).setDescription(DESCRIPTION)],allowedMentions:{parse:ping?['everyone']:[]}};}
async function lockChannel(guild,channel){
 const botId=guild.client.user.id;
 const byId=new Map(channel.permissionOverwrites.cache.map(o=>[o.id,o]));
 // Keep the existing overwrite set bounded. Adding an overwrite for every
 // guild role can exceed Discord's 100-overwrite channel limit.
 byId.set(guild.id,byId.get(guild.id)||{id:guild.id,type:OverwriteType.Role,allow:0n,deny:0n});
 const bot=byId.get(botId)||{id:botId,type:OverwriteType.Member,allow:0n,deny:0n};
 byId.set(botId,bot);
 const rows=[...byId.values()].map(o=>{
  const oldAllow=BigInt(o.allow?.bitfield??o.allow??0),oldDeny=BigInt(o.deny?.bitfield??o.deny??0);
  const isBot=o.id===botId;
  return {id:o.id,type:o.type,allow:isBot?(oldAllow|BigInt(ALLOW_BOT)):(oldAllow&~BigInt(BLOCKED)),deny:isBot?(oldDeny&~BigInt(ALLOW_BOT)):(oldDeny|BigInt(BLOCKED))};
 });
 await channel.permissionOverwrites.set(rows,'Keep the CAD guide read-only and allow the bot to maintain it');
}
async function publish(guild,db){
 if(busy.has(guild.id))return;
 busy.add(guild.id);
 try{
  const channel=await guild.channels.fetch(CHANNEL_ID);
  if(!channel?.isTextBased()||!channel.messages)throw Error('CAD guide channel is not a text channel.');
  await lockChannel(guild,channel);
  const savedId=db.getGuildConfig(guild.id).cadGuideMessageId;
  let prior=savedId?await channel.messages.fetch(savedId).catch(e=>{if(e.code===10008)return null;throw e;}):null;
  const recent=await channel.messages.fetch({limit:100});
  const matches=recent.filter(m=>m.id!==prior?.id&&m.embeds.some(e=>e.title===TITLE));
  for(const old of matches.values())await old.delete().catch(e=>{if(e.code!==10008)throw e;});
  if(prior){
   const intact=prior.content==='@everyone'&&prior.embeds.length===1&&prior.embeds[0].title===TITLE&&prior.embeds[0].description===DESCRIPTION;
   if(!intact){await prior.delete().catch(e=>{if(e.code!==10008)throw e;});prior=null;}
  }
  // Ping only when publishing the guide for the first time. Restores and
  // repairs keep the visible @everyone text but never notify the server again.
  const firstPost=!savedId&&matches.size===0;
  const message=prior||await channel.send(payload({ping:firstPost}));
  if(prior&&matches.size)await prior.edit(payload());
  await db.editGuildConfig(guild.id,g=>({...g,cadGuideMessageId:message.id}));
  return message;
 }finally{busy.delete(guild.id);}
}
function install(client,db){
 const restore=(message)=>{
  if(message?.channelId!==CHANNEL_ID||message?.guildId!==c.guildId)return;
  const guild=message.guild||client.guilds.cache.get(c.guildId);
  if(guild)void publish(guild,db).catch(e=>console.error('CAD guide restore:',e.code||e.message));
 };
 client.on('messageDelete',restore);
 client.on('messageUpdate',(_old,message)=>restore(message));
}
module.exports={publish,payload,install};
