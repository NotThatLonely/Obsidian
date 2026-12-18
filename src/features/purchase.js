'use strict';
// /purchase: shows the guild's tree upgrades, shop items and alchemist trade, read from the in-game /g menus.
const { SlashCommandBuilder, PermissionFlagsBits: P } = require('discord.js');
const { embed } = require('../utils/ui');
const { isStaff } = require('../utils/ui');
const purchase = require('../minecraft/guildpurchase');

// Used for name suggestions until the first scan has run.
const KNOWN_PERKS = ['Colourful Chatting', 'Room For One More II', 'Larger Cauldrons', 'Creative Liberty', 'All For One', 'Box In A Box', 'Shopping Spree', 'Guild Shop', 'Experience Hunter', 'Raining Guild Coins', 'Lucky Boxes', 'Coin Hunter', 'Strange Wizardry', 'Lucky Guild Cosmetics', 'Room For One More I', 'Lucky Cosmetics', 'Double Coin Chance', 'Super Votes', 'Treasure Hoarder', 'Mystery Boxes Madness', 'Double Experience', 'Humble Beginnings'];
const KNOWN_SHOP = ['[BLACK] Guild Tag Color', 'Arrow Icon Pack', 'Mystery Box', 'Guild Mystery Box', '[DARK BLUE] Guild Tag Color', 'Dice Icon Pack', 'Common Mystery Box', 'Common Guild Mystery Box', 'Guild Experience Trade'];

const n = v => Number(v).toLocaleString('en-US');
const costText = c => c ? [c.points !== undefined ? `\`${n(c.points)} Guild Points\`` : '', c.coins !== undefined ? `\`${n(c.coins)} Guild Coins\`` : ''].filter(Boolean).join(' · ') : '';
const balance = g => g?.coins != null ? `Guild Points: ${n(g.points)} · Guild Coins: ${n(g.coins)}` : '';
const afford = (cost, g) => cost && g?.coins != null ? ((cost.points ?? 0) <= g.points && (cost.coins ?? 0) <= g.coins ? '✅ You can afford this' : '❌ Not enough points or coins yet') : '';

async function load(interaction) {
  const bot = require('../services/minecraft').getBot();
  const refresh = !!interaction.options.getBoolean('refresh');
  await interaction.deferReply();
  try { return await purchase.get(bot, { refresh }); }
  catch (error) {
    const old = purchase.cached();
    if (old) { old.stale = true; return old; }
    throw error;
  }
}
const staleNote = d => d.stale ? `\n\n_Showing older data (${Math.round((Date.now() - d.at) / 60000)} min old): the bot could not open the menu just now._` : '';
const find = (list, text) => { const t = String(text || '').toLowerCase(); return list.find(x => x.name.toLowerCase() === t) || list.find(x => x.name.toLowerCase().includes(t)); };

function perkCard(p, d) {
  const status = p.locked ? 'Locked (not bought)' : p.maxed ? 'Max level' : 'Unlocked';
  const lines = ['### 📊 Statistics', `> **Level:** \`${p.level}/${p.max}\``, `> **Tree row:** \`Milestone ${p.row ?? '?'}\``, `> **Status:** \`${status}\``];
  if (p.effect) lines.push('', '**Current effect**', p.effect);
  if (p.next) lines.push('', `**${p.locked ? 'First level' : `Next level (${p.next.level}/${p.max})`}**`, p.next.effect, '', `**Cost:** ${costText(p.next.cost)}`, afford(p.next.cost, d.guild));
  else if (p.maxed) lines.push('', '✔ Fully upgraded.');
  if (d.guild?.coins != null) lines.push('', `_${balance(d.guild)}_`);
  return embed(p.name, lines.filter(l => l !== undefined).join('\n') + staleNote(d));
}
function shopCard(it, d) {
  if (it.trade) { // alchemist item
    const lines = ['### 📊 Statistics', `> **Trade:** \`${it.trade}\``];
    if (it.used) lines.push(`> **Used this month:** \`${n(it.used[0])}/${n(it.used[1])}\``);
    if (it.text) lines.push('', it.text);
    return embed(it.name, lines.join('\n') + staleNote(d));
  }
  const cost = it.coins != null ? { coins: it.coins } : null;
  const lines = ['### 📊 Statistics', `> **Cost:** \`${it.coins != null ? n(it.coins) + ' Guild Coins' : 'unknown'}\``, `> **Status:** \`${it.unlocked ? 'Owned' : 'Available to buy'}\``];
  if (d.shop?.tier) lines.push(`> **Shop tier:** \`${d.shop.tier}\``);
  if (it.note) lines.push('', it.note);
  if (!it.unlocked) lines.push('', afford(cost, d.guild));
  if (d.guild?.coins != null) lines.push('', `_${balance(d.guild)}_`);
  return embed(it.name, lines.filter(l => l !== undefined).join('\n') + staleNote(d));
}
function listCard(d) {
  const g = d.guild || {}; const stats = ['### 📊 Statistics'];
  if (g.level != null) stats.push(`> **Guild level:** \`${g.level}\``);
  if (g.points != null) stats.push(`> **Guild Points:** \`${n(g.points)}\``, `> **Guild Coins:** \`${n(g.coins)}${g.coinCap ? '/' + n(g.coinCap) : ''}\``);
  if (d.shop?.tier) stats.push(`> **Shop tier:** \`${d.shop.tier}\``);
  const owned = d.tree.perks.filter(p => !p.locked);
  const tree = owned.map((p, i) => `**${i + 1}.** \`${p.name}\` — ${p.maxed ? 'Max' : `Lv ${p.level}/${p.max}`}`);
  const shop = d.shop.items.filter(i => i.unlocked).map((i, k) => `**${k + 1}.** \`${i.name}\``);
  const out = [stats.join('\n'), `**Guild Tree upgrades (${owned.length}/${d.tree.perks.length})**\n${tree.join('\n') || 'None yet.'}`, `**Guild Shop items owned (${shop.length})**\n${shop.join('\n') || 'None yet.'}`];
  const locked = d.tree.milestones.filter(m => !m.unlocked).map(m => `Milestone ${m.milestone}: ${m.bonus}`);
  if (locked.length) out.push(`**Milestones still locked**\n${locked.join('\n')}`);
  return embed('Guild Purchases', out.join('\n\n').slice(0, 3900) + staleNote(d));
}

async function execute(interaction) {
  const sub = interaction.options.getSubcommand();
  let d;
  try { d = await load(interaction); }
  catch (error) { return (interaction.deferred ? interaction.editReply({ content: `❌ ${error.message}` }) : interaction.reply({ content: `❌ ${error.message}`, flags: 64 })); }
  if (sub === 'list') return interaction.editReply({ embeds: [listCard(d)] });
  if (sub === 'tree') {
    const p = find(d.tree.perks, interaction.options.getString('upgrade'));
    return p ? interaction.editReply({ embeds: [perkCard(p, d)] }) : interaction.editReply({ content: '❌ No tree upgrade with that name.' });
  }
  const it = find([...d.shop.items, ...d.alchemist], interaction.options.getString('item'));
  return it ? interaction.editReply({ embeds: [shopCard(it, d)] }) : interaction.editReply({ content: '❌ No shop item with that name.' });
}

async function autocomplete(interaction) {
  const d = purchase.cached(); const focused = interaction.options.getFocused(true); const q = String(focused.value || '').toLowerCase();
  const names = interaction.options.getSubcommand() === 'tree'
    ? (d ? d.tree.perks.map(p => p.name) : KNOWN_PERKS)
    : (d ? [...d.shop.items, ...d.alchemist].map(i => i.name) : KNOWN_SHOP);
  await interaction.respond(names.filter(x => x.toLowerCase().includes(q)).slice(0, 25).map(x => ({ name: x.slice(0, 100), value: x.slice(0, 100) }))).catch(() => {});
}

const refresh = o => o.addBooleanOption(b => b.setName('refresh').setDescription('Read the in-game menu again instead of using saved data').setRequired(false));
const data = new SlashCommandBuilder().setName('purchase').setDescription('Guild purchase info (tree, shop, list)').setDefaultMemberPermissions(P.ManageGuild)
  .addSubcommand(s => refresh(s.setName('tree').setDescription('Show one guild tree upgrade').addStringOption(o => o.setName('upgrade').setDescription('Upgrade name').setRequired(true).setAutocomplete(true))))
  .addSubcommand(s => refresh(s.setName('shop').setDescription('Show one guild shop or alchemist item').addStringOption(o => o.setName('item').setDescription('Item name').setRequired(true).setAutocomplete(true))))
  .addSubcommand(s => refresh(s.setName('list').setDescription('List every unlocked upgrade and shop item')));

module.exports = { commands: [{ category: 'Minecraft Guild', data, execute, autocomplete, can: m => m.permissions.has(P.ManageGuild) || isStaff(m) }] };
