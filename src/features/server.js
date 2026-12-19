'use strict';
// /status, /backup and the member/online counter channels.
const fs = require('node:fs');
const path = require('node:path');
const { SlashCommandBuilder, AttachmentBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { cfg, embed, say, isStaff } = require('../utils/ui');
const backup = require('../utils/backup');

async function status(interaction, client) {
  const minecraft = require('../services/minecraft');
  const up = Math.floor(Date.now() / 1000 - process.uptime());
  const panel = !client.panelLink?.token ? 'Not set up' : client.panelLink.ws?.readyState === 1 ? '🟢 Connected' : '🔴 Disconnected';
  return say(interaction, '', { embeds: [embed('Bot status').addFields(
    { name: 'Started', value: `<t:${up}:R>`, inline: true },
    { name: 'Discord ping', value: `${Math.max(0, Math.round(client.ws.ping))} ms`, inline: true },
    { name: 'Minecraft', value: minecraft.isLoggedIn() ? '🟢 Logged in' : '🔴 Offline', inline: true },
    { name: 'Dashboard', value: panel, inline: true },
    { name: 'Memory', value: `${Math.round(process.memoryUsage().rss / 1048576)} MB`, inline: true },
    { name: 'Version', value: require('../../package.json').version, inline: true })] });
}


const restores = new Map(); // userId -> parsed backup awaiting confirmation

async function backupCommand(interaction) {
  if (interaction.user.id !== interaction.guild.ownerId) return say(interaction, '❌ Only the server owner can use this.');
  if (interaction.options.getSubcommand() === 'create') {
    const file = new AttachmentBuilder(Buffer.from(JSON.stringify(backup.create())), { name: `obsidian-backup-${new Date().toISOString().slice(0, 10)}.json` });
    return say(interaction, 'Keep this file private: it holds your server data.', { files: [file] });
  }
  const attachment = interaction.options.getAttachment('file');
  if (attachment.size > 8 * 1024 * 1024) return say(interaction, '❌ That file is too large.');
  await interaction.deferReply({ flags: 64 });
  let parsed;
  try { parsed = backup.validate(await (await fetch(attachment.url)).json()); }
  catch (error) { return interaction.editReply(`❌ Not a valid backup: ${error.message}`); }
  restores.set(interaction.user.id, parsed);
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('ob:restore:yes').setLabel('Restore and restart').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('ob:restore:no').setLabel('Cancel').setStyle(ButtonStyle.Secondary));
  return interaction.editReply({ content: `This replaces ${Object.keys(parsed.files).length} data files with the backup from ${parsed.createdAt}. The bot then stops so the restore can apply on the next start.`, components: [row] });
}

async function restoreButton(interaction) {
  if (interaction.user.id !== interaction.guild.ownerId) return say(interaction, '❌ Only the server owner can do this.');
  const parsed = restores.get(interaction.user.id);
  restores.delete(interaction.user.id);
  if (interaction.customId.endsWith(':no') || !parsed) return interaction.update({ content: parsed ? 'Cancelled.' : 'This request expired.', components: [] });
  backup.stage(parsed);
  await interaction.update({ content: '✅ Restore saved. The bot is stopping now. If your host does not restart it automatically, start it again.', components: [] });
  setTimeout(() => process.kill(process.pid, 'SIGTERM'), 1000);
}

const lastNames = new Map();
async function updateCounters(client) {
  const c = cfg().counters;
  if (!c.memberChannelId && !c.onlineChannelId) return;
  const guild = client.guilds.cache.get(cfg().discord.guildId);
  if (!guild) return;
  // withCounts gives the online figure without needing the Presence intent.
  const full = await client.guilds.fetch({ guild: guild.id, withCounts: true, force: true });
  for (const [id, template, count] of [[c.memberChannelId, c.memberName, full.approximateMemberCount ?? guild.memberCount], [c.onlineChannelId, c.onlineName, full.approximatePresenceCount ?? 0]]) {
    if (!id) continue;
    const name = String(template || '{count}').replace('{count}', count).slice(0, 100);
    const channel = await client.channels.fetch(id).catch(() => null);
    if (!channel || channel.name === name || lastNames.get(id) === name) continue;
    try { await channel.setName(name, 'Server stats counter'); lastNames.set(id, name); }
    catch (error) { console.warn(`[Counters] ${error.message}`); }
  }
}

module.exports = {
  updateCounters, restoreButton,
  commands: [
    { category: 'Server', data: new SlashCommandBuilder().setName('status').setDescription('Show bot health'), execute: status, can: isStaff },
    { category: 'Server', data: new SlashCommandBuilder().setName('backup').setDescription('Back up or restore bot data (server owner)')
      .addSubcommand(s => s.setName('create').setDescription('Download a backup'))
      .addSubcommand(s => s.setName('restore').setDescription('Restore from a backup file').addAttachmentOption(o => o.setName('file').setDescription('Backup JSON').setRequired(true))),
      execute: backupCommand, can: m => m.id === m.guild.ownerId }
  ]
};
