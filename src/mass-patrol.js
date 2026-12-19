const { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags } = require('discord.js');
const c = require('../config.json');
const access = require('./access');

const departments = [
  { key: 'metcommand', label: 'MET' },
  { key: 'las', label: 'LAS' },
  { key: 'lfb', label: 'LFB' },
  { key: 'highwayscommand', label: 'Highways' },
  { key: 'civiliancommand', label: 'Civilian' }
];
const commandSlots = [
  { key: 'met_bronze', label: 'MET Bronze Command', roleIds: ['1577104237681315920'], option: 'met_bronze_slots' },
  { key: 'met_silver', label: 'MET Silver Command', roleIds: ['1577104231658299468'], option: 'met_silver_slots' },
  { key: 'met_gold', label: 'MET Gold Command', roleIds: ['1577104226155495504'], option: 'met_gold_slots' },
  { key: 'las_command', label: 'LAS Command', roleIds: c.ticketDepartments.las.roleIds, option: 'las_command_slots' },
  { key: 'lfb_command', label: 'LFB Command', roleIds: c.ticketDepartments.lfb.roleIds, option: 'lfb_command_slots' },
  { key: 'highways_command', label: 'Highways Command', roleIds: c.ticketDepartments.highwayscommand.roleIds, option: 'highways_command_slots' },
  { key: 'civilian_command', label: 'Civilian Command', roleIds: c.ticketDepartments.civiliancommand.roleIds, option: 'civilian_command_slots' }
];

function parseUkDateTime(date, time) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const clock = /^(\d{2}):(\d{2})$/.exec(time);
  if (!match || !clock) throw Error('Use date YYYY-MM-DD and time HH:MM, in UK local time.');
  const parts = [...match.slice(1).map(Number), ...clock.slice(1).map(Number)];
  const [year, month, day, hour, minute] = parts;
  const target = Date.UTC(year, month - 1, day, hour, minute);
  const check = new Date(target);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day || hour > 23 || minute > 59) {
    throw Error('That date or time is not valid. Use YYYY-MM-DD and 24-hour HH:MM.');
  }
  const formatter = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  let candidate = target;
  for (let n = 0; n < 4; n++) {
    const shown = Object.fromEntries(formatter.formatToParts(new Date(candidate)).map(part => [part.type, Number(part.value)]));
    const localAsUtc = Date.UTC(shown.year, shown.month - 1, shown.day, shown.hour, shown.minute);
    candidate += target - localAsUtc;
  }
  const actual = Object.fromEntries(formatter.formatToParts(new Date(candidate)).map(part => [part.type, Number(part.value)]));
  if (actual.year !== year || actual.month !== month || actual.day !== day || actual.hour !== hour || actual.minute !== minute) {
    throw Error('That time does not exist in UK local time because the clocks change. Choose another time.');
  }
  if (candidate < Date.now() + 5 * 60000 || candidate > Date.now() + 365 * 86400000) throw Error('Choose a start time between five minutes and one year from now.');
  return candidate;
}

function createMassPatrol({ db }) {
  let ticking = false;
  const state = () => db.getGuildConfig(c.guildId);
  const events = () => state().massPatrols || {};
  const channelId = () => state().communityChannelIds?.departmentActivities;
  const save = (id, event) => db.editGuildConfig(c.guildId, g => ({ ...g, massPatrols: { ...(g.massPatrols || {}), [id]: event } }));
  const canManage = member => access.has(member, c.management) || departments.some(d => access.has(member, access.routeRoles(d.key)));

  function embed(event) {
    const start = Math.floor(event.startsAt / 1000);
    const result = new EmbedBuilder().setColor(event.status === 'cancelled' ? 0x747f8d : 0x1f8b4c)
      .setTitle('🚨 The Western Line • Mass Patrol')
      .setDescription(event.status === 'cancelled' ? 'This mass patrol has been cancelled.' : `${event.details || 'All departments are invited. Choose your department below to register your attendance.'}\n\n**Starts:** <t:${start}:F> (<t:${start}:R>)`)
      .setTimestamp(new Date(event.createdAt));
    for (const department of departments) {
      const attendees = event.attendees?.[department.key] || [];
      result.addFields({ name: `${department.label} (${attendees.length})`, value: attendees.length ? attendees.slice(0, 15).map(id => `<@${id}>`).join('\n') + (attendees.length > 15 ? `\n…and ${attendees.length - 15} more` : '') : 'No sign-ups yet.', inline: true });
    }
    const commandPlaces = commandSlots.filter(slot => (event.commandCaps?.[slot.key] || 0) > 0);
    if (commandPlaces.length) result.addFields(...commandPlaces.map(slot => {
      const attendees = event.commandAttendees?.[slot.key] || [];
      return { name: `${slot.label} (${attendees.length}/${event.commandCaps[slot.key]})`, value: attendees.length ? attendees.slice(0, 10).map(id => `<@${id}>`).join('\n') : 'No sign-ups yet.', inline: true };
    }));
    return result;
  }

  const components = event => {
    if (event.status === 'cancelled') return [];
    const buttons = departments.map(d => new ButtonBuilder().setCustomId(`masspatrol:dept:${d.key}:${event.id}`).setLabel(`${d.label} • ${event.attendees?.[d.key]?.length || 0}`).setStyle(ButtonStyle.Primary));
    for (const slot of commandSlots) {
      const cap = event.commandCaps?.[slot.key] || 0;
      if (!cap) continue;
      buttons.push(new ButtonBuilder().setCustomId(`masspatrol:command:${slot.key}:${event.id}`).setLabel(`${slot.label} ${event.commandAttendees?.[slot.key]?.length || 0}/${cap}`.slice(0, 80)).setStyle(ButtonStyle.Secondary));
    }
    return Array.from({ length: Math.ceil(buttons.length / 5) }, (_, index) => new ActionRowBuilder().addComponents(...buttons.slice(index * 5, (index + 1) * 5)));
  };

  async function publish(guild, event, pingEveryone = false) {
    if (!channelId()) throw Error('The Department Activities channel is still being set up.');
    const channel = await guild.channels.fetch(channelId());
    let message = event.messageId ? await channel.messages.fetch(event.messageId).catch(error => error.code === 10008 ? null : Promise.reject(error)) : null;
    if (message) await message.edit({ embeds: [embed(event)], components: components(event), allowedMentions: { parse: [] } });
    else if (event.status !== 'cancelled') {
      message = await channel.send({ content: pingEveryone ? '@everyone' : undefined, embeds: [embed(event)], components: components(event), allowedMentions: { parse: pingEveryone ? ['everyone'] : [] } });
      event = { ...event, messageId: message.id };
      await save(event.id, event);
    }
    return event;
  }

  async function handleCommand(i, member) {
    const action = i.options.getSubcommand();
    if (!canManage(member)) throw Error('A department-command or Management+ role is required.');
    if (action === 'schedule') {
      const startsAt = parseUkDateTime(i.options.getString('date', true), i.options.getString('time', true));
      const details = i.options.getString('details')?.trim() || '';
      const commandCaps = Object.fromEntries(commandSlots.map(slot => [slot.key, i.options.getInteger(slot.option) || 0]));
      let event = { id: 'MP' + Date.now().toString(36).toUpperCase(), startsAt, details, createdAt: Date.now(), createdBy: i.user.id, attendees: Object.fromEntries(departments.map(d => [d.key, []])), commandCaps, commandAttendees: Object.fromEntries(commandSlots.map(slot => [slot.key, []])), remindersSent: [], status: 'scheduled' };
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      await save(event.id, event);
      try { event = await publish(i.guild, event, true); }
      catch (error) { console.warn('Mass patrol post will retry:', error.code || error.message); }
      return i.editReply(`Mass patrol scheduled for <t:${Math.floor(startsAt / 1000)}:F>.${event.messageId ? ` Posted with an @everyone ping: https://discord.com/channels/${i.guildId}/${channelId()}/${event.messageId}` : ' It is saved and will post when the activity channel is available.'}`);
    }
    if (action === 'list') {
      const active = Object.values(events()).filter(event => event.status === 'scheduled').sort((a, b) => a.startsAt - b.startsAt).slice(0, 15);
      return i.reply({ content: active.length ? active.map(event => `**Mass Patrol** • <t:${Math.floor(event.startsAt / 1000)}:F> • ID: ${event.id}`).join('\n') : 'No upcoming mass patrols.', flags: MessageFlags.Ephemeral });
    }
    if (action === 'cancel') {
      const id = i.options.getString('event_id', true).toUpperCase();
      const event = events()[id];
      if (!event || event.status !== 'scheduled') throw Error('That upcoming mass patrol was not found.');
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const cancelled = { ...event, status: 'cancelled', cancelledAt: Date.now(), cancelledBy: i.user.id };
      await save(id, cancelled);
      try { await publish(i.guild, cancelled); } catch (error) { console.warn('Mass patrol cancellation will retry:', error.code || error.message); }
      return i.editReply('The mass patrol has been cancelled.');
    }
    throw Error('Unknown mass patrol action.');
  }

  async function handleButton(i) {
    const [, kind, key, id] = i.customId.split(':');
    const event = events()[id];
    if (!event || event.status !== 'scheduled' || event.startsAt < Date.now() - 5 * 60000) throw Error('Attendance is closed for this mass patrol.');
    let attendeesKey;
    if (kind === 'dept' && departments.some(item => item.key === key)) attendeesKey = 'attendees';
    else if (kind === 'command') {
      const slot = commandSlots.find(item => item.key === key);
      if (!slot || !event.commandCaps?.[key]) throw Error('That command RSVP is not open.');
      const member = i.member?.roles?.cache ? i.member : await i.guild.members.fetch(i.user.id);
      if (!access.has(member, slot.roleIds)) throw Error(`Only ${slot.label} role holders can use this button.`);
      attendeesKey = 'commandAttendees';
    } else throw Error('Unknown mass patrol RSVP button.');
    await i.deferReply({ flags: MessageFlags.Ephemeral });
    const group = event[attendeesKey] || {};
    const attendees = new Set(group[key] || []);
    const withdrawing = attendees.has(i.user.id);
    if (withdrawing) attendees.delete(i.user.id); else attendees.add(i.user.id);
    const cap = event.commandCaps?.[key] || 0;
    if (!withdrawing && cap && attendees.size > cap) throw Error('All command places for this team have been filled.');
    const next = { ...event, [attendeesKey]: { ...group, [key]: [...attendees] } };
    await save(id, next);
    try { await publish(i.guild, next); } catch (error) { console.warn('Mass patrol RSVP display will retry:', error.code || error.message); }
    const label = kind === 'dept' ? departments.find(item => item.key === key).label : commandSlots.find(item => item.key === key).label;
    return i.editReply(withdrawing ? `You have withdrawn from ${label}.` : `You are signed up with ${label}.`);
  }

  async function tick(guild) {
    if (ticking) return;
    ticking = true;
    try {
      const channel = channelId() ? await guild.channels.fetch(channelId()).catch(() => null) : null;
      for (const event of Object.values(events())) {
        if (event.status === 'cancelled' && !event.cancelledMessageSynced) {
          try { await publish(guild, event); await save(event.id, { ...event, cancelledMessageSynced: true }); }
          catch (error) { console.warn('Mass patrol cancellation retry:', error.code || error.message); }
          continue;
        }
        if (event.status !== 'scheduled') continue;
        if (!event.messageId) { try { await publish(guild, event, true); } catch (error) { console.warn('Mass patrol post retry:', error.code || error.message); } }
        for (const [key, lead, label] of [['30m', 30 * 60000, 'in 30 minutes'], ['start', 0, 'is starting now']]) {
          if (event.remindersSent?.includes(key)) continue;
          const now = Date.now(), due = key === '30m' ? now >= event.startsAt - lead && now < event.startsAt : now >= event.startsAt;
          if (!due) continue;
          const ids = [...new Set([...Object.values(event.attendees || {}).flat(), ...Object.values(event.commandAttendees || {}).flat()])].slice(0, 100);
          if (ids.length && channel && now <= event.startsAt + 5 * 60000) await channel.send({ content: `${ids.map(id => `<@${id}>`).join(' ')}\n**The mass patrol ${label}.**`, allowedMentions: { parse: [], users: ids } }).catch(error => console.warn('Mass patrol reminder:', error.code || error.message));
          await save(event.id, { ...event, remindersSent: [...(event.remindersSent || []), key] });
        }
      }
    } finally { ticking = false; }
  }

  return { handleCommand, handleButton, tick };
}

module.exports = { createMassPatrol, parseUkDateTime, departments };
