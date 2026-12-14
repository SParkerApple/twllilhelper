const { ChannelType, OverwriteType, PermissionFlagsBits: P } = require('discord.js');
const c = require('../config.json');

const sections = [
  { key: 'highwaysCommand', name: '🚧 | Highways • Command', roles: c.highways.commandRoleIds, channels: [{ key: 'command', name: 'highways-command' }, { key: 'highwaysCommandAnnouncementsChannelId', name: 'highways-command-announcements' }] },
  { key: 'highwaysSupervisors', name: '🚧 | Highways • Supervisors', roles: [...c.highways.commandRoleIds, ...c.highways.supervisorRoleIds], channels: [{ key: 'supervisorChat', name: 'highways-supervisors' }, { key: 'highwaysSupervisorAnnouncementsChannelId', name: 'highways-supervisor-announcements' }] },
  { key: 'highwaysStandard', name: '🚧 | Highways • Standard', roles: [...c.highways.commandRoleIds, ...c.highways.supervisorRoleIds, ...c.highways.standardRoleIds], channels: [{ key: 'chat', name: 'highways-chat' }, { key: 'announcements', name: 'highways-announcements' }] }
];

function norm(value) { return String(value || '').toLowerCase().replace(/[^a-z]/g, ''); }
function overwrites(guild, roleIds) {
  const rows = [
    { id: guild.id, type: OverwriteType.Role, deny: [P.ViewChannel] },
    { id: guild.client.user.id, type: OverwriteType.Member, allow: [P.ViewChannel, P.ReadMessageHistory, P.SendMessages, P.ManageChannels, P.ManageRoles, P.AttachFiles, P.EmbedLinks] }
  ];
  for (const id of [...new Set(roleIds)]) {
    if (!guild.roles.cache.has(id)) throw Error(`Highways role ${id} is missing.`);
    rows.push({ id, type: OverwriteType.Role, allow: [P.ViewChannel, P.ReadMessageHistory, P.SendMessages, P.AttachFiles, P.EmbedLinks] });
  }
  return rows;
}

async function ensure(guild, db) {
  await guild.channels.fetch();
  const civilian = guild.channels.cache.filter(ch => ch.type === ChannelType.GuildCategory && norm(ch.name).includes('civilian') && !norm(ch.name).includes('ticket')).sort((a, b) => b.position - a.position).first();
  if (!civilian) throw Error('Could not find the existing Civilian category to position Highways below it.');
  const saved = db.getGuildConfig(guild.id).highwaysChannels || {};
  const result = { ...saved };
  for (let index = 0; index < sections.length; index++) {
    const section = sections[index];
    const permissions = overwrites(guild, section.roles);
    let category = section.key && saved[section.key]
      ? await guild.channels.fetch(saved[section.key]).catch(e => e.code === 10003 ? null : Promise.reject(e))
      : null;
    if (!category) category = guild.channels.cache.find(ch => ch.type === ChannelType.GuildCategory && ch.name === section.name) || null;
    if (!category) category = await guild.channels.create({ name: section.name, type: ChannelType.GuildCategory, permissionOverwrites: permissions, reason: 'Set up private National Highways sections' });
    else await category.edit({ name: section.name, permissionOverwrites: permissions, reason: 'Reconcile National Highways category access' });
    await category.setPosition(civilian.position + index + 1).catch(async () => category.edit({ position: civilian.position + index + 1 }));
    result[section.key] = category.id;
    for (const channelSpec of section.channels) {
      let channel = saved[channelSpec.key] ? await guild.channels.fetch(saved[channelSpec.key]).catch(e => e.code === 10003 ? null : Promise.reject(e)) : null;
      if (!channel) channel = guild.channels.cache.find(ch => ch.type === ChannelType.GuildText && ch.name === channelSpec.name) || null;
      if (!channel) channel = await guild.channels.create({ name: channelSpec.name, type: ChannelType.GuildText, parent: category.id, permissionOverwrites: permissions, reason: 'Set up private National Highways channel' });
      else await channel.edit({ parent: category.id, permissionOverwrites: permissions, reason: 'Reconcile National Highways channel access' });
      result[channelSpec.key] = channel.id;
    }
  }
  await db.editGuildConfig(guild.id, current => ({ ...current, highwaysChannels: result, highwaysAnnouncementChannelId: result.announcements }));
  return result;
}

module.exports = { ensure, sections };
