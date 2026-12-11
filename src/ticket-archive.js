const fs = require('node:fs/promises');
const path = require('node:path');
const { AttachmentBuilder } = require('discord.js');
const defaultRoot = require('./database').directory;
const LIMIT = 7_000_000;
const values = collection => collection ? [...collection.values()] : [];

function createArchive({ root = defaultRoot, download = fetch, limit = LIMIT } = {}) {
  function directory(id) {
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw Error('Invalid ticket ID');
    return path.join(root, 'transcripts', id);
  }
  async function capture(channel, ticket) {
    const dir = directory(channel.id);
    await fs.mkdir(dir, { recursive: true });
    const files = [], messages = [];
    let before, latestMessageId;
    for (;;) {
      const page = await channel.messages.fetch({ limit: 100, cache: false, ...(before ? { before } : {}) });
      if (!page.size) break;
      if (!latestMessageId) latestMessageId = page.first().id;
      messages.push(...page.values());
      const last = page.last().id;
      if (last === before) throw Error('Discord repeated a transcript page; capture will retry');
      before = last;
      if (page.size < 100) break;
    }
    messages.sort((a, b) => a.createdTimestamp - b.createdTimestamp || a.id.localeCompare(b.id));
    let part = 0, chunks = [], bytes = 0;
    async function flush() {
      if (!bytes) return;
      const name = `ticket-${channel.id}-${++part}.txt`;
      await fs.writeFile(path.join(dir, name), Buffer.concat(chunks)); files.push(name); chunks = []; bytes = 0;
    }
    async function write(text) {
      let data = Buffer.from(text);
      while (data.length) {
        const n = Math.min(limit - bytes, data.length);
        chunks.push(data.subarray(0, n)); bytes += n; data = data.subarray(n);
        if (bytes === limit) await flush();
      }
    }
    await write(`THE WESTERN LINE — TICKET TRANSCRIPT\nTicket: ${channel.name} (${channel.id})\nOpened by: ${ticket.ownerId}\nRoute: ${ticket.route}\nMessages are listed oldest to newest. Times are UK local time.\n\n`);
    for (const message of messages) {
      const date = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', dateStyle: 'medium', timeStyle: 'medium' }).format(message.createdAt);
      const author = message.member?.displayName || message.author?.globalName || message.author?.username || 'Unknown user';
      await write(`────────────────────────────────────────\n${date}  |  ${author} (@${message.author?.username || 'unknown'})\n`);
      if (message.editedTimestamp) await write(`Edited: ${new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', dateStyle: 'medium', timeStyle: 'medium' }).format(message.editedAt)}\n`);
      await write(`${message.content || (message.embeds.length ? '[Embed or rich content]' : '[No message text]')}\n`);
      for (const embed of message.embeds) {
        if (embed.title) await write(`Embed: ${embed.title}\n`);
        if (embed.description) await write(`${embed.description}\n`);
        for (const field of embed.fields || []) await write(`${field.name}: ${field.value}\n`);
      }
      for (const attachment of values(message.attachments)) {
        await write(`Attachment: ${attachment.name} (${attachment.url})\n`);
        const url = new URL(attachment.url);
        if (!['cdn.discordapp.com', 'media.discordapp.net'].includes(url.hostname) || url.protocol !== 'https:') throw Error('Unexpected attachment host');
        const response = await download(url.href, { signal: AbortSignal.timeout(120000), redirect: 'error' });
        if (!response.ok) throw Error(`Attachment ${attachment.id} could not be archived (${response.status})`);
        let data = [], size = 0, segment = 0;
        const safeName = String(attachment.name || 'attachment').replace(/[^a-zA-Z0-9._-]/g, '_').slice(-100);
        for await (const raw of response.body) {
          let chunk = Buffer.from(raw);
          while (chunk.length) {
            const n = Math.min(limit - size, chunk.length); data.push(chunk.subarray(0, n)); size += n; chunk = chunk.subarray(n);
            if (size === limit) { const name = `${message.id}-${attachment.id}-${++segment}-${safeName}.part`; await fs.writeFile(path.join(dir, name), Buffer.concat(data)); files.push(name); data = []; size = 0; }
          }
        }
        if (size) { const name = `${message.id}-${attachment.id}-${++segment}-${safeName}`; await fs.writeFile(path.join(dir, name), Buffer.concat(data)); files.push(name); }
      }
      if (message.stickers?.size) await write(`Stickers: ${values(message.stickers).map(x => x.name).join(', ')}\n`);
      if (message.reactions?.cache?.size) await write(`Reactions: ${values(message.reactions.cache).map(x => `${x.emoji.name} × ${x.count}`).join(', ')}\n`);
      await write('\n');
    }
    await flush();
    const manifest = { ticketId: channel.id, capturedAt: new Date().toISOString(), messageCount: messages.length, latestMessageId, files };
    await fs.writeFile(path.join(dir, 'manifest.json.tmp'), JSON.stringify(manifest, null, 2));
    await fs.rename(path.join(dir, 'manifest.json.tmp'), path.join(dir, 'manifest.json'));
    return manifest;
  }
  async function deliver(target, manifest, content, from = 0, progress = async () => {}) {
    for (let index = from; index < manifest.files.length; index++) {
      const file = manifest.files[index];
      if (path.basename(file) !== file) throw Error('Invalid archive filename');
      await target.send({ content: `${content}\nTranscript part ${index + 1}/${manifest.files.length} • ${manifest.messageCount} messages • chronological order`, files: [new AttachmentBuilder(path.join(directory(manifest.ticketId), file), { name: file })], allowedMentions: { parse: [] } });
      await progress(index + 1);
    }
  }
  return { capture, deliver };
}
module.exports = { createArchive };
