const { EmbedBuilder } = require('discord.js');
const c = require('../config.json');

const busy = new Set();
const prefix = c.investigationNicknamePrefix || '[UI]';

function withoutPrefix(name) {
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return String(name || '').replace(new RegExp(`^(?:${escaped}\\s*)+`, 'i'), '').trim();
}

function investigationNickname(member) {
  const original = withoutPrefix(member.nickname || member.user.username);
  const room = Math.max(1, 32 - prefix.length - 1);
  return `${prefix} ${original.slice(0, room)}`;
}

function hasInvestigationAccess(member) {
  return member.roles.cache.has(c.ownership[0]) || member.roles.cache.has(c.ownership[1]);
}

async function preflight(member) {
  const role = await member.guild.roles.fetch(c.investigationRoleId);
  if (!role || !role.editable || role.managed) throw Error('The Pending Investigation role is missing or below the bot role.');
  if (!member.manageable) throw Error('The bot cannot manage this member because their highest role is too high.');
  const protectedRoles = member.roles.cache.filter(r => r.id !== member.guild.id && r.id !== c.investigationRoleId && (r.managed || !r.editable));
  if (protectedRoles.size) throw Error(`Cannot remove protected role(s): ${[...protectedRoles.values()].map(r => r.name).join(', ')}`);
  return role;
}

async function sync(member, reason = 'Pending Investigation role synchronization') {
  if (!member || member.guild.id !== c.guildId || member.user.bot || busy.has(member.id)) return;
  const roleId = c.investigationRoleId;
  if (!roleId) throw Error('Investigation role ID is not configured.');
  const currentlyInvestigated = member.roles.cache.has(roleId);
  const currentName = member.nickname;
  const desiredName = currentlyInvestigated
    ? investigationNickname(member)
    : (currentName && currentName.startsWith(prefix) ? withoutPrefix(currentName) : currentName);
  const needsNameChange = desiredName !== currentName;
  const needsRoleChange = currentlyInvestigated && member.roles.cache.some(r => r.id !== member.guild.id && r.id !== roleId);
  if (!needsRoleChange && !needsNameChange) return;
  if (currentlyInvestigated) await preflight(member);
  busy.add(member.id);
  try {
    if (currentlyInvestigated && needsRoleChange) await member.roles.set([roleId], reason);
    if (needsNameChange && member.manageable) await member.setNickname(desiredName || null, reason);
  } finally { busy.delete(member.id); }
}

function snapshotFor(member, roles, nickname) {
  return {
    savedAt: new Date().toISOString(),
    nickname: nickname ?? member.nickname ?? null,
    roles: roles.map(role => ({ id: role.id, name: role.name }))
  };
}

async function handle(interaction, { auditLog, db }) {
  await interaction.deferReply({ ephemeral: true });
  const actor = interaction.member?.roles?.cache ? interaction.member : await interaction.guild.members.fetch(interaction.user.id);
  if (!hasInvestigationAccess(actor)) throw Error('Only Owners and Co-Owners can manage investigation archives.');

  const command = interaction.commandName;
  const member = await interaction.guild.members.fetch(interaction.options.getUser('user', true).id);
  if (member.user.bot) throw Error('Bots cannot be placed under investigation.');
  const config = db.getGuildConfig(c.guildId);
  const archives = config.investigationArchives || {};

  if (command === 'archiveinvestigation') {
    const lines = interaction.options.getString('roles', true).split(/[\r\n,]+/).map(s => s.trim()).filter(Boolean);
    const roles = [];
    const missing = [];
    for (const name of lines) {
      const mention = name.match(/^<@&(\d+)>$/);
      const id = mention?.[1] || (/(?:^|\s)(\d{17,20})(?:$|\s)/.exec(name)?.[1]);
      const role = id
        ? interaction.guild.roles.cache.get(id)
        : interaction.guild.roles.cache.find(r => r.name.toLocaleLowerCase() === name.toLocaleLowerCase());
      if (!role) missing.push(name);
      else if (role.id !== interaction.guild.id && role.id !== c.investigationRoleId && !roles.some(r => r.id === role.id)) roles.push(role);
    }
    if (missing.length) throw Error(`Could not find these exact role names: ${missing.join(', ')}`);
    if (!roles.length) throw Error('No restorable roles were supplied.');
    const nickname = interaction.options.getString('nickname');
    const archive = snapshotFor(member, roles, nickname === null ? undefined : nickname);
    await db.editGuildConfig(c.guildId, g => ({ ...g, investigationArchives: { ...(g.investigationArchives || {}), [member.id]: archive } }));
    return interaction.editReply(`Saved a recovery archive for <@${member.id}> with **${roles.length} roles**. Use /uninvestigate to restore them.`);
  }

  if (command === 'uninvestigate') {
    const archive = archives[member.id];
    if (!archive?.roles?.length) throw Error('No saved role archive exists for this member.');
    await preflight(member);
    const restorable = archive.roles.map(saved => interaction.guild.roles.cache.get(saved.id) || interaction.guild.roles.cache.find(r => r.name === saved.name)).filter(r => r && r.id !== interaction.guild.id && r.id !== c.investigationRoleId && r.editable && !r.managed);
    const missingRoles = archive.roles.filter(saved => !restorable.some(role => role.id === saved.id || role.name === saved.name));
    // Suppress guildMemberUpdate's investigation sync while the saved roles are put back.
    // Otherwise the first restored role triggers sync(), which strips the roles again.
    busy.add(member.id);
    let updated;
    try {
      if (restorable.length) await member.roles.add(restorable, `Investigation cleared by ${interaction.user.id}`);
      if (member.roles.cache.has(c.investigationRoleId)) await member.roles.remove(c.investigationRoleId, `Investigation cleared by ${interaction.user.id}`);
      updated = await interaction.guild.members.fetch(member.id);
      const restoredNickname = archive.nickname;
      if (updated.manageable) await updated.setNickname(restoredNickname || null, `Investigation cleared by ${interaction.user.id}`).catch(e => console.warn('Could not restore investigation nickname:', e.code || e.message));
    } finally { busy.delete(member.id); }
    const actuallyRestored = restorable.filter(role => updated.roles.cache.has(role.id));
    const stillInvestigated = updated.roles.cache.has(c.investigationRoleId);
    if (actuallyRestored.length !== restorable.length || stillInvestigated) {
      throw Error(`Role restoration was incomplete (${actuallyRestored.length}/${archive.roles.length} saved roles restored). The archive was kept; check the bot's role position and permissions, then retry /uninvestigate.`);
    }
    await db.editGuildConfig(c.guildId, g => {
      const next = { ...(g.investigationArchives || {}) };
      delete next[member.id];
      return { ...g, investigationArchives: next };
    });
    const description = `**Member:** <@${member.id}> (${member.id})\n**Cleared by:** <@${interaction.user.id}>\n**Roles restored:** ${actuallyRestored.map(r => r.name).join(', ') || 'None'}${missingRoles.length ? `\n**Unavailable roles:** ${missingRoles.map(r => r.name).join(', ')}` : ''}`;
    await auditLog(c.channels.moderation, 'Investigation cleared', description);
    return interaction.editReply(`Investigation cleared for <@${member.id}>. Restored **${actuallyRestored.length} roles**${missingRoles.length ? `; **${missingRoles.length}** archived roles are missing or not editable by the bot` : ''}.`);
  }

  if (command !== 'investigate') throw Error('Unknown investigation command.');
  if (member.roles.cache.has(c.investigationRoleId) && archives[member.id]?.roles?.length)
    throw Error('This member is already under investigation with a saved role archive.');
  const reason = interaction.options.getString('reason', true).trim();
  if (!reason) throw Error('Provide a reason for the investigation.');
  await preflight(member);
  const roles = member.roles.cache.filter(r => r.id !== interaction.guild.id && r.id !== c.investigationRoleId);
  const archive = snapshotFor(member, [...roles.values()]);
  await db.editGuildConfig(c.guildId, g => ({ ...g, investigationArchives: { ...(g.investigationArchives || {}), [member.id]: archive } }));
  try {
    await member.roles.add(c.investigationRoleId, `Investigated by ${interaction.user.id}: ${reason}`);
    await sync(member, `Investigation set by ${interaction.user.id}`);
  } catch (error) {
    throw Error(`Investigation could not be completed; the role snapshot is saved for recovery. ${error.message}`);
  }
  const description = `**Member:** <@${member.id}> (${member.id})\n**Handled by:** <@${interaction.user.id}>\n**Reason:** ${reason}\n**Roles archived:** ${roles.size}\n**Nickname prefix:** ${prefix}`;
  await auditLog(c.channels.moderation, 'Member placed under investigation', description);
  return interaction.editReply(`Investigation started for <@${member.id}>. Their previous roles and nickname were saved; use /uninvestigate to restore them.`);
}

module.exports = { sync, handle, investigationNickname, withoutPrefix, preflight };
