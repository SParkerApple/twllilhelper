const CHANNEL_ID = '1582523885298131006';
const UPDATE_NOTICE = 'counting-turns-2026-12-15';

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
  const rules = {
    title: '🔢 Counting Channel', color: 0x3498db,
    description: 'Count together one number at a time, starting at **1**.\n\n' +
      '**Rules**\n• Send only the next whole number, with no spaces, words, symbols or decimals.\n' +
      '• Check the last valid number before sending. You cannot count twice in a row.\n' +
      '• Incorrect numbers and other messages will be deleted.\n• Do not edit your count messages. Edited messages will be deleted.\n' +
      '• Correct counts get ✅, and every 100th count also gets 💯.\n• The count continues after a bot restart.'
  };
  async function reactToCount(message, number) {
      if (!message.reactions.cache.get('✅')?.me) await message.react('✅');
      if (BigInt(number) % 100n === 0n && !message.reactions.cache.get('💯')?.me) await message.react('💯');
  }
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
        embeds: [rules], allowedMentions: { parse: ['everyone'] }
      });
      await update({ rulesMessageId: message.id });
    } else await message.edit({ embeds: [rules], allowedMentions: { parse: [] } });
    if (!message.pinned) await message.pin('Counting channel rules');
  }
  async function backfill(guild) {
    const channel = await guild.channels.fetch(CHANNEL_ID);
    const state = getState();
    if (!state.lastMessageId || state.backfillDone) return;
    let cursor = state.backfillCursor || (BigInt(state.lastMessageId) + 1n).toString();
    let number = BigInt(state.backfillNumber || (BigInt(state.next || '1') - 1n).toString());
    while (number > 0n) {
      const page = await channel.messages.fetch({ limit: 100, before: cursor });
      if (!page.size) break;
      const messages = [...page.values()].sort((a,b) => BigInt(a.id) > BigInt(b.id) ? -1 : 1);
      for (const message of messages) {
        if (message.content !== number.toString() || message.attachments.size || message.stickers.size || message.author.bot) continue;
        await reactToCount(message, number);
        number--;
        if (number === 0n) break;
      }
      cursor = messages.at(-1).id;
      await update({ backfillCursor: cursor, backfillNumber: number.toString() });
    }
    await update({ backfillDone: true });
  }
  async function announceUpdate(guild) {
    if (getState().updateNotice === UPDATE_NOTICE) return;
    await enqueue(async () => {
      const state = getState();
      if (state.updateNotice === UPDATE_NOTICE) return;
      const channel = await guild.channels.fetch(CHANNEL_ID);
      const latest = (BigInt(state.next || '1') - 1n).toString();
      await channel.send({ content: `🔢 Counting update is live. Latest recorded number: **${latest}**. Next number: **${state.next || '1'}**. Please take turns, and do not count twice in a row.`, allowedMentions: { parse: [] } });
      await update({ updateNotice: UPDATE_NOTICE });
    });
  }
  function onMessage(message) {
    if (message.guildId !== guildId || message.channelId !== CHANNEL_ID) return;
    return enqueue(async () => {
      const state = getState();
      if (message.id === state.rulesMessageId || message.author.id === message.client.user.id) return;
      const expected = state.next || '1';
      let lastAuthorId = state.lastAuthorId;
      if (!lastAuthorId && state.lastMessageId) {
        const previous = await message.channel.messages.fetch(state.lastMessageId).catch(error => {
          if (error.code === 10008) return null;
          throw error;
        });
        lastAuthorId = previous?.author.id;
      }
      if (message.author.id === lastAuthorId || message.attachments.size || message.stickers.size || !/^[1-9][0-9]*$/.test(message.content) || message.content !== expected) {
        await message.delete().catch(error => { if (error.code !== 10008) throw error; });
        return;
      }
      await update({ next: (BigInt(expected) + 1n).toString(), lastMessageId: message.id, lastAuthorId: message.author.id });
      void reactToCount(message, expected).catch(error => console.error('Counting reaction:', error.code || error.message));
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
  return { publish, backfill, announceUpdate, onMessage, onEdit };
}
module.exports = { createCounting, CHANNEL_ID };
