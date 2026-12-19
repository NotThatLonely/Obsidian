'use strict';
// /purchase: shows the guild's tree upgrades, shop items and alchemist trade, read from the in-game /g menus.
const { SlashCommandBuilder, PermissionFlagsBits: P } = require('discord.js');
const { embed } = require('../utils/ui');
const { isStaff } = require('../utils/ui');
const purchase = require('../minecraft/guildpurchase');
const gui = require('../minecraft/guildgui');
const { cfg } = require('../utils/ui');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');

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
function listCard(d, kind) {
  const g = d.guild || {}; const stats = ['### 📊 Statistics'];
  if (g.level != null) stats.push(`> **Guild level:** \`${g.level}\``);
  if (g.points != null) stats.push(`> **Guild Points:** \`${n(g.points)}\``, `> **Guild Coins:** \`${n(g.coins)}${g.coinCap ? '/' + n(g.coinCap) : ''}\``);
  let title, body;
  if (kind === 'guildtree') {
    title = 'Guild Tree';
    body = d.tree.perks.map((p, i) => `**${i + 1}.** \`${p.name}\` — ${p.locked ? 'Locked' : p.maxed ? 'Max' : `Lv ${p.level}/${p.max}`}`).join('\n');
    const locked = d.tree.milestones.filter(m => !m.unlocked).map(m => `Milestone ${m.milestone}: ${m.bonus}`);
    if (locked.length) body += `\n\n**Milestones still locked**\n${locked.join('\n')}`;
  } else if (kind === 'guildshop') {
    title = 'Guild Shop'; if (d.shop?.tier) stats.push(`> **Shop tier:** \`${d.shop.tier}\``);
    body = d.shop.items.map((i, k) => `**${k + 1}.** \`${i.name}\` — ${i.unlocked ? 'Owned' : n(i.coins) + ' coins'}`).join('\n');
  } else {
    title = 'Guild Alchemist';
    body = d.alchemist.map((i, k) => `**${k + 1}.** \`${i.name}\` — ${i.trade}`).join('\n');
  }
  return embed(title, (stats.join('\n') + '\n\n' + (body || 'Nothing found.')).slice(0, 3900) + staleNote(d));
}


// ---- buying: Buy button, then an explicit Confirm. Turn off with guildPurchase.enabled = false in the dashboard.
const canBuy = m => { const c = cfg().guildPurchase || {}; if (c.enabled === false) return false;
  return m.permissions.has(P.Administrator) || m.id === m.guild.ownerId || isStaff(m) || (c.buyRoleId && m.roles.cache.has(c.buyRoleId)); };
const btn = (id, label, style, off) => new ButtonBuilder().setCustomId(`ob:ack:${id}`).setLabel(label).setStyle(style).setDisabled(!!off);

function buyable(kind, thing, d) {
  if (kind === 'guildtree') { if (thing.maxed || !thing.next) return null; const c = thing.next.cost; return { label: `${thing.name} level ${thing.next.level}`, cost: c, ok: !c || (d.guild?.points == null || ((c.points ?? 0) <= d.guild.points && (c.coins ?? 0) <= d.guild.coins)) }; }
  if (kind === 'guildshop') { if (thing.unlocked) return null; return { label: thing.name, cost: { coins: thing.coins }, ok: d.guild?.coins == null || thing.coins <= d.guild.coins }; }
  const m = /([\d,]+)\s*Guild Coins/i.exec(thing.trade || ''); const coins = m ? Number(m[1].replace(/,/g, '')) : null;
  return { label: thing.name, cost: coins ? { coins } : null, ok: coins == null || d.guild?.coins == null || coins <= d.guild.coins };
}

async function offerBuy(interaction, kind, thing, d, embedCard) {
  const b = buyable(kind, thing, d);
  if (!b || !canBuy(interaction.member)) return interaction.editReply({ embeds: [embedCard] });
  const msg = await interaction.editReply({ embeds: [embedCard], components: [new ActionRowBuilder().addComponents(btn('buy', 'Buy', ButtonStyle.Success, !b.ok))] });
  const col = msg.createMessageComponentCollector({ time: 120_000, filter: i => i.user.id === interaction.user.id });
  let busy = false;
  col.on('collect', async i => {
    if (busy) return i.deferUpdate().catch(() => {});
    busy = true;
    try {
      await i.reply({ content: `⚠️ Buy **${b.label}** for ${costText(b.cost) || 'its listed price'}?\nThis spends the guild's real coins and points and cannot be undone.`, flags: 64,
        components: [new ActionRowBuilder().addComponents(btn('buyyes', 'Confirm purchase', ButtonStyle.Danger), btn('buyno', 'Cancel', ButtonStyle.Secondary))] });
      const ask = await i.fetchReply();
      const c = await ask.awaitMessageComponent({ filter: x => x.user.id === interaction.user.id, time: 30_000 }).catch(() => null);
      if (!c || c.customId !== 'ob:ack:buyyes') { await (c ? c.update({ content: 'Cancelled, nothing was bought.', components: [] }) : i.editReply({ content: '⌛ Timed out, nothing was bought.', components: [] })).catch(() => {}); return; }
      await c.update({ content: `⏳ Buying **${b.label}**…`, components: [] });
      const bot = require('../services/minecraft').getBot();
      const r = await gui.buy(bot, { kind: kind.replace('guild', ''), name: thing.name });
      const fresh = await purchase.get(bot, { refresh: true }).catch(() => null);
      const lines = [`Steps: ${r.steps.join(' → ')}`, r.chat.length ? `Game chat:\n${r.chat.map(x => '> ' + x).join('\n')}` : 'No game chat message came back.'];
      if (fresh?.guild?.coins != null) lines.push(`Balance now: ${balance(fresh.guild)}`);
      await c.editReply({ content: `Finished **${b.label}**.\n${lines.join('\n')}`.slice(0, 1900) });
      const lc = cfg().warnings?.logChannelId; const ch = lc && await interaction.client.channels.fetch(lc).catch(() => null);
      await ch?.send({ content: `🛒 ${interaction.user} bought **${b.label}** via /${kind}.`, allowedMentions: { parse: [] } }).catch(() => {});
    } catch (error) { await i.editReply({ content: `❌ Purchase failed: ${error.message}`, components: [] }).catch(() => {}); }
    finally { busy = false; }
  });
  col.on('end', () => interaction.editReply({ components: [] }).catch(() => {}));
}

async function execute(interaction) {
  const kind = interaction.commandName; // guildtree | guildshop | guildalchemist
  let d;
  try { d = await load(interaction); }
  catch (error) { return (interaction.deferred ? interaction.editReply({ content: `❌ ${error.message}` }) : interaction.reply({ content: `❌ ${error.message}`, flags: 64 })); }
  const text = interaction.options.getString('name');
  if (!text) return interaction.editReply({ embeds: [listCard(d, kind)] });
  if (kind === 'guildtree') {
    const p = find(d.tree.perks, text);
    return p ? offerBuy(interaction, kind, p, d, perkCard(p, d)) : interaction.editReply({ content: '❌ No tree upgrade with that name.' });
  }
  const it = find(kind === 'guildshop' ? d.shop.items : d.alchemist, text);
  return it ? offerBuy(interaction, kind, it, d, shopCard(it, d)) : interaction.editReply({ content: '❌ No item with that name.' });
}

async function autocomplete(interaction) {
  const d = purchase.cached(); const q = String(interaction.options.getFocused() || '').toLowerCase(); const k = interaction.commandName;
  const names = k === 'guildtree' ? (d ? d.tree.perks.map(p => p.name) : KNOWN_PERKS)
    : k === 'guildshop' ? (d ? d.shop.items.map(i => i.name) : KNOWN_SHOP.filter(x => x !== 'Guild Experience Trade'))
    : (d ? d.alchemist.map(i => i.name) : ['Guild Experience Trade']);
  await interaction.respond(names.filter(x => x.toLowerCase().includes(q)).slice(0, 25).map(x => ({ name: x.slice(0, 100), value: x.slice(0, 100) }))).catch(() => {});
}

const build = (name, desc, what) => new SlashCommandBuilder().setName(name).setDescription(desc).setDefaultMemberPermissions(P.ManageGuild)
  .addStringOption(o => o.setName('name').setDescription(`${what} (leave empty to list them all)`).setRequired(false).setAutocomplete(true))
  .addBooleanOption(b => b.setName('refresh').setDescription('Read the in-game menu again instead of using saved data').setRequired(false));
const can = m => m.permissions.has(P.ManageGuild) || isStaff(m);
module.exports = { commands: [
  { category: 'Minecraft Guild', data: build('guildtree', 'Guild Tree upgrades: show one, or list them all', 'Upgrade name'), execute, autocomplete, can },
  { category: 'Minecraft Guild', data: build('guildshop', 'Guild Shop items: show one, or list them all', 'Item name'), execute, autocomplete, can },
  { category: 'Minecraft Guild', data: build('guildalchemist', 'Guild Alchemist trades: show one, or list them all', 'Trade name'), execute, autocomplete, can },
] };
