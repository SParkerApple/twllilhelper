const { AttachmentBuilder, MessageFlags, PermissionFlagsBits } = require('discord.js');

async function exportRoles(interaction) {
  if (!interaction.inGuild() || !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
    return interaction.reply({ content: 'Administrator permission is required to export roles.', flags: MessageFlags.Ephemeral });
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    // Fetch the complete current list, including @everyone and managed roles.
    const roles = await interaction.guild.roles.fetch();
    const ordered = [...roles.values()].sort((a, b) => b.comparePositionTo(a));
    const text = ordered.map(role => `Role name: ${role.name}\nRole ID: ${role.id}`).join('\n\n');
    return await interaction.editReply({
      content: `Exported ${ordered.length} roles. This file is only visible to you.`,
      files: [new AttachmentBuilder(Buffer.from(text + '\n', 'utf8'), { name: `roles-${interaction.guildId}.txt` })],
      allowedMentions: { parse: [] },
    });
  } catch {
    return interaction.editReply({ content: 'Unable to export roles right now. Please try again shortly.' });
  }
}
module.exports = { exportRoles };
