const c = require('../config.json');
const { isFullAccess } = require('./access');

async function remindOwnershipMention(message) {
  if (message.guildId !== c.guildId || message.author?.bot || message.webhookId) return;
  const sender = message.member || await message.guild.members.fetch(message.author.id);
  if (isFullAccess(sender)) return;
  let ownershipMentioned = c.ownership.some(id => message.mentions.roles.has(id));
  let ownershipReply = false;
  {
    for (const id of message.mentions.users.keys()) {
      let member;
      try { member = await message.guild.members.fetch(id); }
      catch (error) { if (error.code === 10007) continue; throw error; }
      if (c.ownership.some(roleId => member.roles.cache.has(roleId))) {
        ownershipMentioned = true;
        if (message.reference?.messageId && message.mentions.repliedUser?.id === id) ownershipReply = true;
      }
    }
  }
  if (!ownershipMentioned) return;
  const reminder = await message.reply({
    content: `Please open a ticket in <#${c.channels.support}> and refrain from pinging ownership.` +
      (ownershipReply ? '\nWhen replying to an ownership message, turn the reply ping **OFF** before sending: click or tap **@ ON** beside the reply bar so it changes to **@ OFF**.' : ''),
    allowedMentions: { parse: [], repliedUser: false },
  });
  const timer = setTimeout(async () => {
    try { await reminder.delete(); }
    catch (error) { if (error.code !== 10008) console.warn('Ownership reminder cleanup:', error.code || error.message); }
  }, 10000);
  timer.unref();
}

module.exports = { remindOwnershipMention };
