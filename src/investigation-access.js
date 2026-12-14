const { PermissionFlagsBits: P } = require('discord.js');
const c = require('../config.json');

function createInvestigationAccess({ client, db }) {
  const queued = new Set();
  const tickets = () => db.getGuildConfig(c.guildId).tickets || {};

  function isTicketParticipant(channelId, userId) {
    const ticket = tickets()[channelId];
    return Boolean(ticket && !ticket.deletedAt && (ticket.ownerId === userId || (ticket.participants || []).includes(userId)));
  }

  async function restrictChannel(channel) {
    if (!channel?.permissionOverwrites || channel.guild?.id !== c.guildId || channel.isThread?.()) return;
    const current = channel.permissionOverwrites.cache.get(c.investigationRoleId);
    if (!current?.deny.has(P.ViewChannel)) {
      await channel.permissionOverwrites.edit(c.investigationRoleId, { ViewChannel: false }, { reason: 'Pending Investigation members must only see tickets they are added to' });
    }
  }

  async function reconcileMember(member) {
    if (!member || member.guild.id !== c.guildId || member.user.bot || !member.roles.cache.has(c.investigationRoleId)) return;
    await member.guild.channels.fetch();
    for (const channel of member.guild.channels.cache.values()) {
      if (!channel.permissionOverwrites || channel.isThread?.() || isTicketParticipant(channel.id, member.id)) continue;
      const overwrite = channel.permissionOverwrites.cache.get(member.id);
      if (overwrite?.allow.has(P.ViewChannel)) {
        await channel.permissionOverwrites.delete(member.id, 'Remove direct channel access while Pending Investigation');
      }
    }
  }

  async function reconcile(guild) {
    await guild.channels.fetch();
    const role = await guild.roles.fetch(c.investigationRoleId);
    if (!role) throw Error('The Pending Investigation role is missing.');
    const channels = [...guild.channels.cache.values()].filter(channel => channel.permissionOverwrites && !channel.isThread?.());
    const errors = [];
    for (let start = 0; start < channels.length; start += 5) {
      await Promise.all(channels.slice(start, start + 5).map(async channel => {
        try { await restrictChannel(channel); }
        catch (error) { errors.push(`${channel.id}: ${error.code || error.message}`); }
      }));
    }
    if (errors.length) throw Error(`Could not restrict Pending Investigation channel access: ${errors.slice(0, 5).join('; ')}`);
    return channels.length;
  }

  function queue(channel) {
    if (!channel?.guild || channel.guild.id !== c.guildId || !channel.permissionOverwrites || queued.has(channel.id)) return;
    queued.add(channel.id);
    void restrictChannel(channel).catch(error => console.warn('Pending Investigation channel privacy:', channel.id, error.code || error.message)).finally(() => queued.delete(channel.id));
  }

  function install() {
    client.on('channelCreate', queue);
    client.on('channelUpdate', (_old, channel) => {
      const previous = _old.permissionOverwrites?.cache?.get(c.investigationRoleId);
      const current = channel.permissionOverwrites?.cache?.get(c.investigationRoleId);
      if (!current?.deny.has(P.ViewChannel) || previous?.deny.has(P.ViewChannel) !== current?.deny.has(P.ViewChannel)) queue(channel);
    });
  }

  return { install, reconcile, reconcileMember };
}

module.exports = { createInvestigationAccess };
