'use strict';
// /report /bug /poll /suggest /afk /remindme /sticky /announce
const { SlashCommandBuilder, ChannelType, PermissionFlagsBits } = require('discord.js');
const { store } = require('../utils/store');
const { cfg, embed, say, isStaff } = require('../utils/ui');
const { parseDuration } = require('./duration');

const cooldowns = new Map();
function onCooldown(key, ms) {
  if ((cooldowns.get(key) || 0) > Date.now()) return true;
  cooldowns.set(key, Date.now() + ms);
  return false;
}

async function post(interaction, client, channelId, payload) {
  const id = channelId || cfg().discord.logChannelId;
  if (!id) return null;
  const channel = await client.channels.fetch(id).catch(() => null);
  return channel?.isTextBased() ? channel.send({ allowedMentions: { parse: [] }, ...payload }).catch(() => null) : null;
}

async function report(interaction, client) {
  const user = interaction.options.getUser('member');
  const reason = interaction.options.getString('reason');
  if (user.id === interaction.user.id) return say(interaction, '❌ You cannot report yourself.');
  if (onCooldown(`report:${interaction.user.id}`, 60_000)) return say(interaction, 'Wait a minute before sending another report.');
  const card = embed('🚩 New report', reason, 'danger').addFields(
    { name: 'Reported', value: `${user} (${user.username})`, inline: true },
    { name: 'By', value: `${interaction.user}`, inline: true },
    { name: 'Channel', value: `${interaction.channel}`, inline: true });
  const sent = await post(interaction, client, cfg().community.reportChannelId, { embeds: [card] });
  return say(interaction, sent ? '✅ Report sent to staff.' : '❌ No report channel is set up.');
}

async function bug(interaction, client) {
  if (onCooldown(`bug:${interaction.user.id}`, 60_000)) return say(interaction, 'Wait a minute before sending another bug report.');
  const card = embed('🐛 Bug report', interaction.options.getString('description'), 'warning').addFields({ name: 'By', value: `${interaction.user}` });
  const sent = await post(interaction, client, cfg().community.bugChannelId, { embeds: [card] });
  return say(interaction, sent ? '✅ Thanks, the bug was reported.' : '❌ No bug channel is set up.');
}

async function suggest(interaction, client) {
  if (onCooldown(`suggest:${interaction.user.id}`, 60_000)) return say(interaction, 'Wait a minute before your next suggestion.');
  const card = embed('💡 Suggestion', interaction.options.getString('idea')).setAuthor({ name: interaction.user.username, iconURL: interaction.user.displayAvatarURL() });
  const sent = await post(interaction, client, cfg().community.suggestChannelId || interaction.channelId, { embeds: [card] });
  if (!sent) return say(interaction, '❌ I cannot post in the suggestion channel.');
  await sent.react('👍').catch(() => {});
  await sent.react('👎').catch(() => {});
  return say(interaction, '✅ Suggestion posted.');
}

async function poll(interaction) {
  const question = interaction.options.getString('question');
  const answers = interaction.options.getString('options').split(',').map(a => a.trim().slice(0, 55)).filter(Boolean);
  if (answers.length < 2 || answers.length > 10) return say(interaction, '❌ Give 2 to 10 options, separated by commas.');
  return interaction.reply({ poll: {
    question: { text: question }, answers: answers.map(text => ({ text })),
    duration: interaction.options.getInteger('hours') || 24, allowMultiselect: interaction.options.getBoolean('multiple') || false
  } });
}

async function afk(interaction) {
  const db = store('afk');
  db.data[interaction.user.id] = { reason: interaction.options.getString('reason') || 'AFK', at: Date.now() };
  db.save();
  return say(interaction, '✅ You are now AFK. It clears when you next send a message.');
}

async function onMessageAfk(message) {
  const db = store('afk');
  if (db.data[message.author.id]) {
    delete db.data[message.author.id];
    db.save();
    await message.reply({ content: 'Welcome back, your AFK status was removed.', allowedMentions: { parse: [] } }).catch(() => {});
  }
  const away = [...message.mentions.users.values()].filter(u => db.data[u.id]).slice(0, 3);
  if (away.length) {
    const text = away.map(u => `**${u.username}** is AFK: ${db.data[u.id].reason} (<t:${Math.floor(db.data[u.id].at / 1000)}:R>)`).join('\n');
    await message.reply({ content: text, allowedMentions: { parse: [] } }).catch(() => {});
  }
}

async function remindme(interaction) {
  const ms = parseDuration(interaction.options.getString('time'));
  if (!ms || ms < 30_000 || ms > 365 * 86_400_000) return say(interaction, '❌ Use a time such as `10m`, `2h` or `3d` (30 seconds to 1 year).');
  const db = store('reminders');
  db.data.list ||= [];
  if (db.data.list.filter(r => r.userId === interaction.user.id).length >= 10) return say(interaction, '❌ You already have 10 reminders waiting.');
  const due = Date.now() + ms;
  db.data.list.push({ userId: interaction.user.id, channelId: interaction.channelId, text: interaction.options.getString('about'), due });
  db.save();
  return say(interaction, `✅ I will remind you <t:${Math.floor(due / 1000)}:R>.`);
}

async function runReminders(client) {
  const db = store('reminders');
  const due = (db.data.list || []).filter(r => r.due <= Date.now());
  if (!due.length) return;
  db.data.list = db.data.list.filter(r => r.due > Date.now());
  db.save();
  for (const r of due) {
    const content = `⏰ Reminder: ${r.text}`;
    try { await (await client.users.fetch(r.userId)).send({ content, allowedMentions: { parse: [] } }); }
    catch {
      const channel = await client.channels.fetch(r.channelId).catch(() => null);
      await channel?.send({ content: `<@${r.userId}> ${content}`, allowedMentions: { users: [r.userId] } }).catch(() => {});
    }
  }
}

// ---- sticky messages: re-posted at most every few seconds so busy channels do not spam.
const stickyTimers = new Map();
async function sticky(interaction) {
  const db = store('sticky');
  const channel = interaction.channel;
  const old = db.data[channel.id];
  if (old?.messageId) await channel.messages.delete(old.messageId).catch(() => {});
  if (interaction.options.getSubcommand() === 'remove') {
    delete db.data[channel.id];
    db.save();
    return say(interaction, old ? '✅ Sticky removed.' : 'There is no sticky here.');
  }
  const text = interaction.options.getString('message');
  const sent = await channel.send({ content: `📌 ${text}`, allowedMentions: { parse: [] } });
  db.data[channel.id] = { text, messageId: sent.id };
  db.save();
  return say(interaction, '✅ Sticky set.');
}

// Re-post once the channel goes quiet for 2 seconds, or after 8 seconds at most in a busy channel.
function onMessageSticky(message) {
  const db = store('sticky');
  const id = message.channelId; if (!db.data[id]) return;
  const run = stickyTimers.get(id) || { first: Date.now(), timer: null };
  clearTimeout(run.timer);
  const wait = Math.max(0, Math.min(2000, 8000 - (Date.now() - run.first)));
  run.timer = setTimeout(async () => {
    stickyTimers.delete(id);
    const entry = db.data[id]; if (!entry) return;
    const channel = message.channel;
    if (entry.messageId) await channel.messages.delete(entry.messageId).catch(() => {});
    const sent = await channel.send({ content: `📌 ${entry.text}`, allowedMentions: { parse: [] } }).catch(error => { console.warn(`[Sticky] Could not post in #${channel.name}: ${error.message}`); return null; });
    if (sent) { entry.messageId = sent.id; db.save(); }
  }, wait);
  stickyTimers.set(id, run);
}

async function announce(interaction) {
  const channel = interaction.options.getChannel('channel');
  const role = interaction.options.getRole('ping');
  const me = interaction.guild.members.me;
  if (!channel.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])) return say(interaction, '❌ I cannot post in that channel.');
  if (!channel.permissionsFor(interaction.member)?.has(PermissionFlagsBits.SendMessages)) return say(interaction, '❌ You cannot post in that channel.');
  const card = embed(interaction.options.getString('title') || '📢 Announcement', interaction.options.getString('message').replace(/\\n/g, '\n'));
  const everyone = role?.id === interaction.guild.id;
  if (role && (everyone || !role.mentionable) && !interaction.memberPermissions.has(PermissionFlagsBits.MentionEveryone)) return say(interaction, '❌ You do not have permission to ping that role.');
  await channel.send({
    content: role ? (everyone ? '@everyone' : `${role}`) : undefined, embeds: [card],
    allowedMentions: role ? (everyone ? { parse: ['everyone'] } : { roles: [role.id] }) : { parse: [] }
  });
  return say(interaction, '✅ Announced.');
}

const text = (name, description, max, required = true) => o => o.setName(name).setDescription(description).setMaxLength(max).setRequired(required);
const make = (name, description) => new SlashCommandBuilder().setName(name).setDescription(description);
const item = (data, execute, can) => ({ category: 'Community', data, execute, can });

module.exports = {
  onMessageAfk, onMessageSticky, runReminders,
  commands: [
    item(make('report', 'Report a member to staff').addUserOption(o => o.setName('member').setDescription('Member').setRequired(true)).addStringOption(text('reason', 'What happened', 900)), report),
    item(make('bug', 'Report a bug').addStringOption(text('description', 'What went wrong', 1500)), bug),
    item(make('poll', 'Start a poll').addStringOption(text('question', 'Question', 300)).addStringOption(text('options', 'Options separated by commas', 600))
      .addIntegerOption(o => o.setName('hours').setDescription('How long it runs (default 24)').setMinValue(1).setMaxValue(768))
      .addBooleanOption(o => o.setName('multiple').setDescription('Allow several answers')), poll),
    item(make('suggest', 'Post a suggestion').addStringOption(text('idea', 'Your suggestion', 1500)), suggest),
    item(make('afk', 'Mark yourself as away').addStringOption(text('reason', 'Why', 200, false)), afk),
    item(make('remindme', 'Get a reminder later').addStringOption(text('time', 'e.g. 10m, 2h, 3d', 20)).addStringOption(text('about', 'What to remind you of', 500)), remindme),
    item(make('sticky', 'Keep a message at the bottom of this channel')
      .addSubcommand(s => s.setName('set').setDescription('Set the sticky').addStringOption(text('message', 'Message', 1800)))
      .addSubcommand(s => s.setName('remove').setDescription('Remove the sticky')), sticky, isStaff),
    item(make('announce', 'Post an announcement')
      .addChannelOption(o => o.setName('channel').setDescription('Channel').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setRequired(true))
      .addStringOption(text('message', 'Message (\\n for a new line)', 3500)).addStringOption(text('title', 'Title', 200, false))
      .addRoleOption(o => o.setName('ping').setDescription('Role to ping')), announce, isStaff)
  ]
};
