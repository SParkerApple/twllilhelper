const { PermissionFlagsBits: P, OverwriteType, Routes } = require('discord.js');
const c = require('../config.json');
const privateTickets = require('./private-ticket-access');
const roleId = '1566282677709967452';
const hiddenId = '1575730459181191309';
// Guild-only permissions (especially Administrator) must never become channel grants.
const channelPermissions = ['CreateInstantInvite','ManageChannels','AddReactions','PrioritySpeaker','Stream','ViewChannel','SendMessages','SendTTSMessages','ManageMessages','EmbedLinks','AttachFiles','ReadMessageHistory','MentionEveryone','UseExternalEmojis','Connect','Speak','MuteMembers','DeafenMembers','MoveMembers','UseVAD','ManageRoles','ManageWebhooks','UseApplicationCommands','RequestToSpeak','ManageEvents','ManageThreads','CreatePublicThreads','CreatePrivateThreads','UseExternalStickers','SendMessagesInThreads','UseEmbeddedActivities','UseSoundboard','CreateEvents','UseExternalSounds','SendVoiceMessages','SetVoiceChannelStatus','SendPolls','UseExternalApps','PinMessages','BypassSlowmode'];
const mask = channelPermissions.reduce((bits, name) => bits | (P[name] || 0n), 0n);
function desiredOverwrite(channel, role) {
  const hidden = channel.id === hiddenId || channel.name?.toLowerCase() === 'hidden-vc';
  const current = channel.permissionOverwrites.cache.get(roleId);
  const access = P.ViewChannel | P.Connect;
  if (hidden) return { allow: (current?.allow.bitfield || 0n) & ~access & ~P.Administrator, deny: (current?.deny.bitfield || 0n) | access };
  const allow = role.permissions.bitfield & mask;
  return { allow, deny: (current?.deny.bitfield || 0n) & ~allow };
}
function createCoOwnerAccess({client,db}) {
  const pending = new Set(); let flushing = false;
  function queue(channel) { if (channel?.guild?.id === c.guildId && channel.permissionOverwrites && !channel.isThread?.()) pending.add(channel.id); }
  async function reconcile(guild) { const channels = await guild.channels.fetch(); for (const channel of channels.values()) queue(channel); await flush(guild); }
  async function flush(guild) {
    if (flushing || !pending.size) return;
    flushing = true;
    try {
      const role = await guild.roles.fetch(roleId);
      if (!role) throw Error('Co-Owner role not found');
      const ids=[...pending];
      for(let offset=0;offset<ids.length;offset+=8){
        const batch=ids.slice(offset,offset+8);
        await Promise.all(batch.map(async id=>{
          pending.delete(id);
          try {
          const channel = guild.channels.cache.get(id)||await guild.channels.fetch(id);
          if (!channel?.permissionOverwrites || channel.isThread?.()) return;
          if (privateTickets.isDepartmentTicket(channel,db)) {
            await privateTickets.removeRoleOverwrites(channel,[roleId],'Keep private department tickets restricted to their command teams');
            return;
          }
          const desired = desiredOverwrite(channel, role), current = channel.permissionOverwrites.cache.get(roleId);
          if (current?.allow.bitfield === desired.allow && current?.deny.bitfield === desired.deny) return;
          await client.rest.put(Routes.channelPermission(channel.id,roleId), {body:{type:OverwriteType.Role,allow:String(desired.allow),deny:String(desired.deny)},reason:'Keep Co-Owner channel permissions aligned with its role; exclude hidden-vc'});
        } catch (error) { if (error.code !== 10003) pending.add(id); console.warn('Co-Owner channel access:',id,error.code || error.message); }
        }));
      }
    } finally { flushing = false; }
  }
  function install() {
    client.on('channelCreate', queue);
    client.on('channelUpdate', (_, channel) => queue(channel));
    client.on('roleUpdate', (_, role) => { if(role.id === roleId && role.guild.id === c.guildId) for(const channel of role.guild.channels.cache.values()) queue(channel); });
  }
  return {install,reconcile,flush};
}
module.exports={createCoOwnerAccess,desiredOverwrite,roleId,hiddenId,mask};
