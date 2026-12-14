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
  const rolesToKeep = currentlyInvestigated ? [roleId] : [];
  const needsRoleChange = currentlyInvestigated && member.roles.cache.some(r => r.id !== member.guild.id && r.id !== roleId);
  if (!needsRoleChange && !needsNameChange) return;

  if (currentlyInvestigated) await preflight(member);

  busy.add(member.id);
  try {
    if (currentlyInvestigated && needsRoleChange)
      await member.roles.set(rolesToKeep, reason);
    if (needsNameChange && member.manageable)
      await member.setNickname(desiredName || null, reason);
  } finally {
    busy.delete(member.id);
  }
}

async function handle(interaction, { auditLog }) {
  await interaction.deferReply({ ephemeral: true });
  const actor = interaction.member?.roles?.cache
    ? interaction.member
    : await interaction.guild.members.fetch(interaction.user.id);
  if (!actor.roles.cache.has(c.ownership[0]) && !actor.roles.cache.has(c.ownership[1]))
    throw Error('Only Owners and Co-Owners can use /investigate.');

  const member = await interaction.guild.members.fetch(interaction.options.getUser('user', true).id);
  if (member.user.bot) throw Error('Bots cannot be placed under investigation.');
  const reason = interaction.options.getString('reason', true).trim();
  if (!reason) throw Error('Provide a reason for the investigation.');

  await preflight(member);
  const rolesRemoved = member.roles.cache.filter(r => r.id !== interaction.guild.id && r.id !== c.investigationRoleId).size;
  await member.roles.add(c.investigationRoleId, `Investigated by ${interaction.user.id}: ${reason}`);
  await sync(member, `Investigation set by ${interaction.user.id}`);
  const embed = new EmbedBuilder().setColor(0xe74c3c).setTitle('Member placed under investigation')
    .setDescription(`**Member:** <@${member.id}> (${member.id})\n**Handled by:** <@${interaction.user.id}>\n**Reason:** ${reason}\n**Roles removed:** ${rolesRemoved}\n**Nickname prefix:** ${prefix}`)
    .setTimestamp();
  await auditLog(c.channels.moderation, 'Investigation recorded', embed.data.description);
  return interaction.editReply(`Investigation started for <@${member.id}>. Their other removable roles were cleared and their nickname now starts with **${prefix}**.`);
}

module.exports = { sync, handle, investigationNickname, withoutPrefix, preflight };
