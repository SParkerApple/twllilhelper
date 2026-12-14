const c = require('../config.json');

function isDepartmentTicket(channel, db) {
  if (!db?.getGuildConfig) return false;
  const saved = db.getGuildConfig(c.guildId);
  const categories = Object.values(saved.ticketDepartmentCategories || {});
  const highwaysChannels = Object.values(saved.highwaysChannels || {});
  if (categories.includes(channel.id)) return true;
  if (highwaysChannels.includes(channel.id)) return true;
  return Boolean(c.ticketDepartments?.[saved.tickets?.[channel.id]?.route]);
}

async function removeRoleOverwrites(channel, roleIds, reason) {
  for (const id of roleIds) {
    if (channel.permissionOverwrites.cache.has(id))
      await channel.permissionOverwrites.delete(id, reason);
  }
}

module.exports = { isDepartmentTicket, removeRoleOverwrites };
