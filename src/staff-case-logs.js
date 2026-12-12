const {EmbedBuilder}=require('discord.js');
const c=require('../config.json');
const access=require('./access');

function createStaffCaseLogs({audit}){
  async function handle(i){
    if(!i.isChatInputCommand()||!['caselogmoderation','caselogmanagement'].includes(i.commandName))return false;
    const type=i.commandName==='caselogmanagement'?'management':'moderation';
    const actor=i.member?.roles?.cache?i.member:await i.guild.members.fetch(i.user.id);
    if(type==='management'?!access.isFullAccess(actor):access.staffLevel(actor)<1)throw new Error(type==='management'?'Management or Ownership roles are required to log a Management case.':'A staff role is required to log a Moderation case.');
    await i.deferReply({ephemeral:true});
    const user=i.options.getUser('member',true),evidence=[],uploads=[];
    for(const name of ['evidence','evidence_2','evidence_3']){const file=i.options.getAttachment(name);if(file){uploads.push(file);evidence.push(`[${String(file.name||'Uploaded evidence').replace(/[\[\]]/g,'')}](${file.url})`);}}
    const rawLinks=i.options.getString('evidence_links')?.trim();
    if(rawLinks){const urls=rawLinks.match(/https?:\/\/[^\s<>]+/gi)||[];if(!urls.length)throw new Error('Evidence links must start with http:// or https://.');evidence.push(...urls.map((url,n)=>`[Evidence link ${n+1}](${url})`));}
    const details={caseType:type,channelId:type==='management'?c.channels.managementCases:c.channels.moderationCases,target:user,moderator:i.user,
      playerId:i.options.getString('player_id',true).trim(),playerName:i.options.getString('player_name',true).trim(),reason:i.options.getString('reason',true).trim(),actionTaken:i.options.getString('action_taken',true).trim(),evidence:evidence.join('\n')||'No evidence supplied.',evidenceImageUrl:uploads.find(file=>file.contentType?.startsWith('image/'))?.url};
    if(!details.playerId||!details.playerName||!details.reason||!details.actionTaken)throw new Error('Player ID, player name, reason and action taken are required.');
    const saved=await audit.recordStaffCase(i.guild,details);
    let dmSent=true,dmError;
    const dmPayload={embeds:[new EmbedBuilder().setColor(type==='management'?0x9b59b6:0xe67e22).setTitle(`${type==='management'?'Management':'Moderation'} Case #${saved.number}`).setDescription('A staff case has been recorded about your account.').addFields({name:'Player ID',value:details.playerId,inline:true},{name:'Player Name',value:details.playerName,inline:true},{name:'Reason',value:details.reason},{name:'Action Taken',value:details.actionTaken},{name:'Logged by',value:`${i.user.tag} (<@${i.user.id}>)`},{name:'Case Type',value:type==='management'?'Management':'Moderation',inline:true}).setTimestamp(new Date(saved.createdAt))],allowedMentions:{parse:[]}};
    try{await user.send(dmPayload);}catch(firstError){
      try{const freshUser=await i.client.users.fetch(user.id);await freshUser.send(dmPayload);}
      catch(error){dmSent=false;dmError=error.code||error.message;console.warn(`Staff case DM failed for case ${type} #${saved.number}:`,dmError);}
    }
    const posted=saved.deliveryStatus==='sent';
    const channelResult=posted?`Log embed posted in <#${details.channelId}>${saved.messageUrl?` ([open it](${saved.messageUrl}))`:''}.`:`Case #${saved.number} is saved, but the log embed has not posted yet. Delivery will retry${saved.lastError?` (error ${saved.lastError})`:''}.`;
    return i.editReply(`${type==='management'?'Management':'Moderation'} Case **#${saved.number}**. ${channelResult} ${dmSent?`DM sent to <@${user.id}> with the case number, logged-by name, reason, action taken and case type.`:`DM to <@${user.id}> failed (Discord error ${dmError||'unknown'}). The case is still logged; the user may have DMs disabled or blocked the bot.`}`);
  }
  return {handle};
}
module.exports={createStaffCaseLogs};
