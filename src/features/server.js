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


// /guildgui: look at the in-game guild menu slots the bot uses. Read only, it changes nothing.
async function guildgui(interaction) {
  const gui = require('../minecraft/guildgui');
  const sub = interaction.options.getSubcommand();
  const names = { guildInfoSlot: 'Guild info', membersSlot: 'Members', contributionSlot: 'Contribution', contributionModeSlot: 'Contribution mode switch', bankTransactionsSlot: 'Bank transactions', firstTransactionSlot: 'Transaction list item', membersLeaderSlot: 'Members: leader head', membersNextPageSlot: 'Members: next page', guildTreeSlot: 'Guild Tree', guildShopSlot: 'Guild Shop', alchemistSlot: 'Guild Alchemist', treeScrollUpSlot: 'Guild Tree: scroll up', treeScrollDownSlot: 'Guild Tree: scroll down' };
  if (sub === 'show') {
    const lines = Object.keys(gui.DEFAULTS).map(k => `**${names[k]}:** ${gui.slot(k)}${gui.slot(k) === gui.DEFAULTS[k] ? ' (default)' : ` (set; default ${gui.DEFAULTS[k]})`}`);
    return say(interaction, '', { embeds: [embed('Guild menu slots', lines.join('\n'))] });
  }
  if (sub === 'dump') {
    await interaction.deferReply({ flags: 64 });
    try {
      const pages = await gui.dumpPurchaseMenus(require('../services/minecraft').getBot());
      const text = pages.map(p => `===== ${p.label} | window: ${p.title} =====\n` + (p.items.length ? p.items.map(i => `[slot ${i.slot}] ${i.item} x${i.count} | ${i.name}\n` + i.lore.map(l => `    ${l}`).join('\n') + `\n    RAW name: ${JSON.stringify(i.nameRaw)}\n    RAW lore: ${JSON.stringify(i.loreRaw)}`).join('\n') : '(nothing)')).join('\n\n');
      console.log('[guildgui dump]\n' + text);
      return interaction.editReply({ content: `✅ Saw ${pages.length} windows. Send this file back.`, files: [new AttachmentBuilder(Buffer.from(text, 'utf8'), { name: 'guild-menu-dump.txt' })] });
    } catch (error) {
      return interaction.editReply({ content: `❌ ${error.message}` });
    }
  }
  await interaction.deferReply({ flags: 64 });
  try {
    const bot = require('../services/minecraft').getBot();
    const r = await gui.test(bot);
    const lines = r.rows.map(x => `${x.ok ? '✅' : '❌'} **${names[x.key]}** slot ${x.slot}${x.isDefault ? ' (default)' : ''}: ${x.found}`);
    const fixes = r.rows.filter(x => !x.ok && r.suggest[x.key] !== undefined).map(x => `• ${names[x.key]} looks like slot **${r.suggest[x.key]}**. Set \`minecraft.guildGui.${x.key}\` to ${r.suggest[x.key]}.`);
    const items = r.items.map(i => `${i.slot}: ${i.name}`).join('\n').slice(0, 1000);
    const e = embed(`Guild menu test: ${r.title}`, lines.join('\n')).addFields(
      { name: 'Not testable here', value: r.other.map(o => `${names[o.key]} ${o.slot}`).join(', ') + '\n(They are inside the members and contribution windows.)' });
    if (fixes.length) e.addFields({ name: 'Suggested fixes', value: fixes.join('\n').slice(0, 1000) });
    e.addFields({ name: 'Items in the /g menu (slot: name)', value: '```' + (items || 'none') + '```' });
    return interaction.editReply({ embeds: [e] });
  } catch (error) {
    return interaction.editReply({ content: `❌ ${error.message}` });
  }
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
    { category: 'Server', data: new SlashCommandBuilder().setName('guildgui').setDescription('Check the in-game guild menu slots the bot uses (changes nothing)')
      .addSubcommand(x => x.setName('test').setDescription('Open /g in game and check every configured slot'))
      .addSubcommand(x => x.setName('show').setDescription('Show the slots in use'))
      .addSubcommand(x => x.setName('dump').setDescription('Open Guild Tree, Shop and Alchemist and save every item as a text file (read only)')),
      execute: guildgui, can: m => m.permissions.has('Administrator') || m.id === m.guild.ownerId || isStaff(m) },
    { category: 'Server', data: new SlashCommandBuilder().setName('backup').setDescription('Back up or restore bot data (server owner)')
      .addSubcommand(s => s.setName('create').setDescription('Download a backup'))
      .addSubcommand(s => s.setName('restore').setDescription('Restore from a backup file').addAttachmentOption(o => o.setName('file').setDescription('Backup JSON').setRequired(true))),
      execute: backupCommand, can: m => m.id === m.guild.ownerId }
  ]
};
