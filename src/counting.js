const CHANNEL_ID = '1582523885298131006';

function createCounting({ db, guildId }) {
  let queue = Promise.resolve();
  const getState = () => db.getGuildConfig(guildId).counting || {};
  const update = patch => db.editGuildConfig(guildId, g => ({
    ...g, counting: { ...g.counting, ...patch }
  }));
  const enqueue = task => {
    const result = queue.then(task);
    queue = result.catch(error => console.error('Counting:', error.code || error.message));
    return result;
  };
  async function publish(guild) {
    const channel = await guild.channels.fetch(CHANNEL_ID);
    const state = getState();
    let message = state.rulesMessageId && await channel.messages.fetch(state.rulesMessageId).catch(error => {
      if (error.code === 10008) return null;
      throw error;
    });
    if (!message) {
      message = await channel.send({
        content: '@everyone',
        embeds: [{
          title: '🔢 Counting Channel', color: 0x3498db,
          description: 'Count together one number at a time, starting at **1**.\n\n' +
            '**Rules**\n• Send only the next whole number, with no spaces, words, symbols or decimals.\n' +
            '• Check the last valid number before sending.\n• Incorrect numbers and anything other than a whole number will be deleted.\n' +
            '• Do not edit your count messages. Edited messages will be deleted.\n' +
            '• The count continues after a bot restart.'
        }], allowedMentions: { parse: ['everyone'] }
      });
      await update({ rulesMessageId: message.id });
    }
    if (!message.pinned) await message.pin('Counting channel rules');
  }
  function onMessage(message) {
    if (message.guildId !== guildId || message.channelId !== CHANNEL_ID) return;
    return enqueue(async () => {
      const state = getState();
      if (message.id === state.rulesMessageId || message.author.id === message.client.user.id) return;
      const expected = state.next || '1';
      if (message.attachments.size || message.stickers.size || !/^[1-9][0-9]*$/.test(message.content) || message.content !== expected) {
        await message.delete().catch(error => { if (error.code !== 10008) throw error; });
        return;
      }
      await update({ next: (BigInt(expected) + 1n).toString(), lastMessageId: message.id });
      // Reactions are cosmetic. A failed reaction must never block the count.
      void (async () => {
        await message.react('✅').catch(error => console.error('Counting tick:', error.code || error.message));
        if (BigInt(expected) % 100n === 0n) await message.react('💯');
      })().catch(error => console.error('Counting reaction:', error.code || error.message));
    });
  }
  function onEdit(oldMessage, message) {
    if (message.guildId !== guildId || message.channelId !== CHANNEL_ID || message.author?.id === message.client.user.id) return;
    if (oldMessage.content === message.content && oldMessage.content != null) return;
    return enqueue(async () => {
      const full = message.partial ? await message.fetch() : message;
      if (full.author?.id !== full.client.user.id) await full.delete().catch(error => { if (error.code !== 10008) throw error; });
    });
  }
  return { publish, onMessage, onEdit };
}
module.exports = { createCounting, CHANNEL_ID };
