const {ActionRowBuilder,ButtonBuilder,ButtonStyle,ChannelType,EmbedBuilder,OverwriteType,PermissionFlagsBits:P}=require('discord.js');
const c=require('../config.json');

const faq=()=>({embeds:[new EmbedBuilder().setColor(0x3498db).setTitle('New Player Help • The Western Line').setDescription('New to the server? Start here, then ask a question in this channel or open a support ticket.')
 .addFields(
  {name:'1 • Verify and join',value:`Read <#1566162986014478437>, verify in <#${c.channels.verification}>, then join FiveM with [our server link](https://cfx.re/join/vqqgxbx).`},
  {name:'2 • Choose a department',value:'Choose MET, LAS, LFB or Civilian in game. Follow that department’s training and conduct rules. For most stations, clock on at the front desk NPC before choosing your callsign and spawning.'},
  {name:'3 • Link your CAD',value:'Link your Discord account to Sonoran CAD. In game, run `/link` and follow the prompts, then run `/sync` in Discord.'},
  {name:'Common questions',value:'**How do I get department access?** Complete the department’s application or training steps and ask in its support area.\n**How do I get help?** Ask in this channel or open a ticket in <#1570764465304117248>. Include your department and what you were trying to do.\n**Found a game bug?** Use `/bugreport` and include steps or a clip if possible.'}
 )],
 components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Join FiveM').setURL('https://cfx.re/join/vqqgxbx'),new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Getting Started').setURL(`https://discord.com/channels/${c.guildId}/${c.channels.gettingStarted}`),new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Open Support').setURL(`https://discord.com/channels/${c.guildId}/${c.channels.support}`))],
 allowedMentions:{parse:[]}});

async function ensure(guild,db){
 await guild.channels.fetch();
 const info=await guild.channels.fetch(c.channels.gettingStarted);
 if(!info)throw Error('Getting Started channel is missing.');
 const parentId=info.parentId||undefined;
 const saved=db.getGuildConfig(guild.id).communityChannelIds||{};
 const ids={...saved};
 const specs=[
  {key:'newPlayerHelp',name:'new-player-help',write:true},
  {key:'departmentActivities',name:'department-activities',write:false}
 ];
 for(const spec of specs){
  let channel=ids[spec.key]?await guild.channels.fetch(ids[spec.key]).catch(e=>e.code===10003?null:Promise.reject(e)):null;
  if(!channel)channel=guild.channels.cache.find(x=>x.type===ChannelType.GuildText&&x.name===spec.name)||null;
  const allow=spec.write?[P.ViewChannel,P.ReadMessageHistory,P.SendMessages,P.AttachFiles,P.EmbedLinks]:[P.ViewChannel,P.ReadMessageHistory];
  const deny=spec.write?[]:[P.SendMessages];
  const overwrites=[
   {id:guild.id,type:OverwriteType.Role,allow,deny},
   {id:guild.client.user.id,type:OverwriteType.Member,allow:[P.ViewChannel,P.ReadMessageHistory,P.SendMessages,P.ManageMessages,P.AttachFiles,P.EmbedLinks]}
  ];
  if(!channel)channel=await guild.channels.create({name:spec.name,type:ChannelType.GuildText,parent:parentId,permissionOverwrites:overwrites,reason:'Set up FiveM community help and activity channels'});
  else await channel.edit({name:spec.name,parent:parentId,permissionOverwrites:overwrites,reason:'Reconcile FiveM community channel access'});
  ids[spec.key]=channel.id;
 }
 await db.editGuildConfig(guild.id,g=>({...g,communityChannelIds:ids}));
 const help=await guild.channels.fetch(ids.newPlayerHelp);
 const savedFaq=db.getGuildConfig(guild.id).newPlayerHelpPanelId;
 let message=savedFaq?await help.messages.fetch(savedFaq).catch(e=>e.code===10008?null:Promise.reject(e)):null;
 if(!message){const recent=await help.messages.fetch({limit:100});message=recent.find(m=>m.author.id===guild.client.user.id&&m.embeds.some(e=>e.title==='New Player Help • The Western Line'));}
 if(message)await message.edit(faq());else message=await help.send(faq());
 await message.pin().catch(e=>{if(e.code!==50013)throw e;});
 await db.editGuildConfig(guild.id,g=>({...g,newPlayerHelpPanelId:message.id}));
 return ids;
}
module.exports={ensure,faq};
