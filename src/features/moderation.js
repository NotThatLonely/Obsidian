'use strict';
// Warnings and the trap (honeypot) channel.
const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { store } = require('../utils/store');
const { cfg, embed, say, staffLevel, isStaff, logCard } = require('../utils/ui');

const warns = () => store('warnings');
const trapState = () => store('trap');

// Stores a warning and applies the automatic timeout or kick. Also used by /moderation warn.
async function recordWarning(member, userId, reason, byId) {
  const db = warns();
  const list = db.data[userId] ||= [];
  const id = (list.at(-1)?.id || 0) + 1;
  list.push({ id, reason, by: byId, at: Date.now() });
  db.save();
  const rules = cfg().warnings;
  let action = 'None';
  try {
    if (member && rules.kickAt > 0 && list.length >= rules.kickAt && member.kickable) {
      await member.kick(`Reached ${list.length} warnings`);
      action = 'Kicked';
    } else if (member && rules.timeoutAt > 0 && list.length >= rules.timeoutAt && member.moderatable) {
      await member.timeout(Math.min(rules.timeoutMinutes, 40320) * 60_000, `Reached ${list.length} warnings`);
      action = `Timed out for ${rules.timeoutMinutes} minutes`;
    }
  } catch (error) { action = `Failed: ${error.message}`; }
  return { id, total: list.length, action };
}

async function warn(interaction, client) {
  const user = interaction.options.getUser('member');
  const reason = interaction.options.getString('reason');
  const member = await interaction.guild.members.fetch(user.id).catch(() => null);
  if (user.id === interaction.user.id || user.bot) return say(interaction, '❌ You cannot warn that user.');
  if (member && (member.id === interaction.guild.ownerId || (staffLevel(member) >= 0 && staffLevel(member) >= staffLevel(interaction.member))
    || (interaction.guild.ownerId !== interaction.user.id && member.roles.highest.position >= interaction.member.roles.highest.position))) {
    return say(interaction, '❌ You cannot warn someone with an equal or higher rank.');
  }
  await interaction.deferReply({ flags: 64 });
  const { id, total, action } = await recordWarning(member, user.id, reason, interaction.user.id);
  const list = { length: total };
  await user.send(`⚠️ You were warned in **${interaction.guild.name}**: ${reason}`).catch(() => {});
  await interaction.editReply({ content: `✅ Warned ${user} (warning #${id}, ${list.length} total). Automatic action: ${action}.`, allowedMentions: { parse: [] } });
  await logCard(client, rules.logChannelId, {
    author: 'MODERATION • WARNING', title: '⚠️ Member Warned', description: `${user} (${user.username})`, tone: 'warning',
    fields: [['🛠 By', `${interaction.user}`], ['Total', list.length], ['Action', action], ['📝 Reason', reason, false]]
  });
}

async function warnings(interaction) {
  const user = interaction.options.getUser('member');
  const list = warns().data[user.id] || [];
  if (!list.length) return say(interaction, `${user.username} has no warnings.`);
  const lines = list.slice(-15).map(w => `**#${w.id}** <t:${Math.floor(w.at / 1000)}:d> by <@${w.by}>: ${w.reason}`);
  return say(interaction, '', { embeds: [embed(`Warnings for ${user.username} (${list.length})`, lines.join('\n'), 'warning')] });
}

async function unwarn(interaction, client) {
  const user = interaction.options.getUser('member');
  const id = interaction.options.getInteger('id');
  if (user.id === interaction.user.id) return say(interaction, '❌ You cannot remove your own warnings.');
  const member = await interaction.guild.members.fetch(user.id).catch(() => null);
  if (member && staffLevel(member) >= 0 && staffLevel(member) >= staffLevel(interaction.member)) return say(interaction, '❌ You cannot act on an equal or higher rank.');
  const db = warns();
  const list = db.data[user.id] || [];
  const index = list.findIndex(w => w.id === id);
  if (index < 0) return say(interaction, '❌ No warning with that number.');
  list.splice(index, 1);
  db.save();
  await say(interaction, `✅ Removed warning #${id} from ${user}.`);
  await logCard(client, cfg().warnings.logChannelId, {
    author: 'MODERATION • WARNING REMOVED', title: '✅ Warning Removed', description: `${user} (${user.username})`, tone: 'success',
    fields: [['🛠 By', `${interaction.user}`], ['Warning', `#${id}`]]
  });
}

// Returns true when the message was in the trap channel and has been dealt with.
async function handleTrap(client, message) {
  const trap = cfg().trap;
  if (!trap.enabled || !trap.channelId || message.channelId !== trap.channelId) return false;
  if (message.webhookId || message.author.id === client.user.id) return false;
  const member = message.member || await message.guild.members.fetch(message.author.id).catch(() => null);
  if (!member || isStaff(member) || member.permissions.has(PermissionFlagsBits.ManageMessages)) return false;

  const softban = trap.action !== 'kick';
  let result;
  try {
    if (softban) {
      if (!member.bannable) throw new Error('I cannot ban this member (check role order).');
      await member.ban({ deleteMessageSeconds: 86400, reason: 'Posted in the trap channel' });
      await message.guild.members.unban(member.id, 'Softban');
      result = 'Softbanned';
    } else {
      if (!member.kickable) throw new Error('I cannot kick this member (check role order).');
      await message.delete().catch(() => {});
      await member.kick('Posted in the trap channel');
      result = 'Kicked';
    }
  } catch (error) {
    await message.delete().catch(() => {});
    result = `Failed: ${error.message}`;
  }
  await logCard(client, trap.logChannelId, {
    author: 'MODERATION • TRAP CHANNEL', title: '🍯 Trap Channel Triggered', description: `${message.author} (${message.author.username})`,
    fields: [['Action', result], ['Message', message.content?.slice(0, 500) || '(no text)', false]]
  });
  return true;
}

// Posts the warning card in the trap channel once per channel/text.
async function ensureTrapWarning(client) {
  const trap = cfg().trap;
  if (!trap.enabled || !trap.channelId) return;
  const state = trapState();
  const key = `${trap.channelId}|${trap.message}`;
  if (state.data.key === key) {
    const channel = await client.channels.fetch(trap.channelId).catch(() => null);
    if (await channel?.messages.fetch(state.data.messageId).catch(() => null)) return;
  }
  try {
    const channel = await client.channels.fetch(trap.channelId);
    const sent = await channel.send({ embeds: [embed('⚠️ Do not post here', trap.message, 'danger')] });
    Object.assign(state.data, { key, messageId: sent.id });
    state.save();
  } catch (error) { console.warn(`[Trap] Could not post the warning: ${error.message}`); }
}

const member = o => o.setName('member').setDescription('Member').setRequired(true);
const mod = (data, execute) => ({ category: 'Moderation', data, execute, can: isStaff });

module.exports = {
  recordWarning,
  handleTrap,
  ensureTrapWarning,
  commands: [
    mod(new SlashCommandBuilder().setName('warn').setDescription('Warn a member').addUserOption(member)
      .addStringOption(o => o.setName('reason').setDescription('Reason').setMaxLength(400).setRequired(true)), warn),
    mod(new SlashCommandBuilder().setName('warnings').setDescription('List a member\'s warnings').addUserOption(member), warnings),
    mod(new SlashCommandBuilder().setName('unwarn').setDescription('Remove a warning').addUserOption(member)
      .addIntegerOption(o => o.setName('id').setDescription('Warning number').setMinValue(1).setRequired(true)), unwarn)
  ]
};
