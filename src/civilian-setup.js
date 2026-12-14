const { ChannelType, OverwriteType, PermissionFlagsBits: P } = require('discord.js');
const c = require('../config.json');

const sections = [
  { key: 'command', name: '🚶 | Civilian • Command', roles: c.civilian.commandRoleIds, channels: [{ key: 'civilianCommandAnnouncementsChannelId', name: 'civ-command-announcements', announce: true }, { key: 'commandChat', name: 'civ-command-chat' }] },
  { key: 'supervisor', name: '🚶 | Civilian • Supervisors', roles: [...c.civilian.commandRoleIds, ...c.civilian.supervisorRoleIds], channels: [{ key: 'civilianSupervisorAnnouncementsChannelId', name: 'civ-supervisor-announcements', announce: true }, { key: 'supervisorChat', name: 'civ-supervisor-chat' }] },
  { key: 'firearms', name: '🔫 | Civilian • Firearms Trained', roles: [...c.civilian.commandRoleIds, ...c.civilian.supervisorRoleIds, ...c.civilian.firearmsRoleIds], channels: [{ key: 'civilianFirearmsAnnouncementsChannelId', name: 'civ-firearms-announcements', announce: true }, { key: 'firearmsChat', name: 'civ-firearms-chat' }] }
];

function overwrites(guild, roleIds, voice = false) {
  const rows = [
    { id: guild.id, type: OverwriteType.Role, deny: [P.ViewChannel] },
    { id: guild.client.user.id, type: OverwriteType.Member, allow: [P.ViewChannel, P.ReadMessageHistory, P.SendMessages, P.ManageChannels, P.ManageRoles, P.AttachFiles, P.EmbedLinks, P.Connect, P.Speak] }
  ];
  for (const id of [...new Set([...roleIds, ...c.management, ...c.ownership])]) {
    if (!guild.roles.cache.has(id)) throw Error(`Civilian access role ${id} is missing.`);
    rows.push({ id, type: OverwriteType.Role, allow: voice ? [P.ViewChannel, P.Connect, P.Speak] : [P.ViewChannel, P.ReadMessageHistory, P.SendMessages, P.AttachFiles, P.EmbedLinks] });
  }
  return rows;
}

async function ensure(guild, db) {
  await guild.channels.fetch();
  const civilian = await guild.channels.fetch(c.civilian.categoryId).catch(e => e.code === 10003 ? null : Promise.reject(e));
  if (!civilian || civilian.type !== ChannelType.GuildCategory) throw Error('The configured main Civilian category is missing.');

  // Reconcile the main Civilian category and each existing child against the supplied role list.
  await civilian.edit({ permissionOverwrites: overwrites(guild, c.civilian.roles) });
  for (const channel of guild.channels.cache.filter(ch => ch.parentId === civilian.id).values()) {
    const voice = channel.type === ChannelType.GuildVoice;
    await channel.edit({ permissionOverwrites: overwrites(guild, c.civilian.roles, voice) });
  }

  const saved = db.getGuildConfig(guild.id).civilianChannels || {};
  const result = { ...saved };
  for (let index = 0; index < sections.length; index++) {
    const section = sections[index];
    const permissions = overwrites(guild, section.roles);
    let category = saved[section.key] ? await guild.channels.fetch(saved[section.key]).catch(e => e.code === 10003 ? null : Promise.reject(e)) : null;
    if (!category) category = guild.channels.cache.find(ch => ch.type === ChannelType.GuildCategory && ch.name === section.name) || null;
    if (!category) category = await guild.channels.create({ name: section.name, type: ChannelType.GuildCategory, permissionOverwrites: permissions, reason: 'Create role locked Civilian sections' });
    else await category.edit({ name: section.name, permissionOverwrites: permissions, reason: 'Reconcile Civilian section access' });
    await category.setPosition(civilian.position + index + 1).catch(async () => category.edit({ position: civilian.position + index + 1 }));
    result[section.key] = category.id;
    for (const spec of section.channels) {
      let channel = saved[spec.key] ? await guild.channels.fetch(saved[spec.key]).catch(e => e.code === 10003 ? null : Promise.reject(e)) : null;
      if (!channel) channel = guild.channels.cache.find(ch => ch.type === ChannelType.GuildText && ch.name === spec.name) || null;
      if (!channel) channel = await guild.channels.create({ name: spec.name, type: ChannelType.GuildText, parent: category.id, permissionOverwrites: permissions, reason: 'Create role locked Civilian channel' });
      else await channel.edit({ parent: category.id, permissionOverwrites: permissions, reason: 'Reconcile Civilian channel access' });
      result[spec.key] = channel.id;
    }
  }
  await db.editGuildConfig(guild.id, current => ({ ...current, civilianChannels: result, civilianCommandAnnouncementsChannelId: result.civilianCommandAnnouncementsChannelId, civilianSupervisorAnnouncementsChannelId: result.civilianSupervisorAnnouncementsChannelId, civilianFirearmsAnnouncementsChannelId: result.civilianFirearmsAnnouncementsChannelId }));
  return result;
}

module.exports = { ensure, sections };
