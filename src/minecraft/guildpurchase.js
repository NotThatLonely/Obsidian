'use strict';
// Reads the Guild Tree, Guild Shop and Guild Alchemist menus of /g and turns them into plain data.
// Read only: the bot clicks the menu buttons and the scroll arrows, never a purchase or an upgrade.
const gui = require('./guildgui');
const { store } = require('../utils/store');

const CACHE_MS = 15 * 60_000;
const num = t => Number(String(t).replace(/,/g, ''));
const isPane = it => !it.name || /^stained_glass_pane$/.test(it.name) || /^\s*$/.test(it.name);

// ---------------------------------------------------------------- parsing (pure functions)
function lines(it) { return (it.lore || []).map(l => String(l).trim()); }

function parseCost(ls) {
  const at = ls.findIndex(l => /^Cost:/i.test(l));
  if (at < 0) return null;
  const cost = {};
  for (const l of ls.slice(at + 1)) {
    const pts = /([\d,]+)\s+Guild Points/i.exec(l); const coins = /([\d,]+)\s+Guild Coins/i.exec(l);
    if (pts) cost.points = num(pts[1]); if (coins) cost.coins = num(coins[1]);
    if (!l && (cost.points !== undefined || cost.coins !== undefined)) break;
  }
  return cost;
}
function textBlock(ls, from) { // lines up to the next blank line, joined into one sentence
  const out = [];
  for (let i = from; i < ls.length; i++) { if (!ls[i]) { if (out.length) break; else continue; } out.push(ls[i]); }
  return out.join(' ');
}

// A tree perk has a "Level x/y" first line. Returns null for anything else.
function parsePerk(it) {
  const ls = lines(it);
  const m = /^Level (\d+)\/(\d+)/.exec(ls[0] || '');
  if (!m) return null;
  const shown = Number(m[1]); const max = Number(m[2]);
  const locked = ls.some(l => /✖\s*Locked/i.test(l));
  const maxed = ls.some(l => /Max Level/i.test(l));
  const nextAt = ls.findIndex(l => /^-+=+\{\s*LEVEL\s+(\d+)\s*\}=+-+$/i.test(l));
  const perk = { name: it.name, max, locked, maxed, level: locked ? 0 : shown, effect: textBlock(ls, 1) };
  if (nextAt >= 0) {
    const nl = /LEVEL\s+(\d+)/i.exec(ls[nextAt])[1];
    perk.next = { level: Number(nl), effect: textBlock(ls, nextAt + 2), cost: parseCost(ls) };
  } else if (locked) { // not bought yet: the text shown is for level 1
    perk.next = { level: shown, effect: perk.effect, cost: parseCost(ls) };
    perk.effect = '';
  }
  return perk;
}
function parseMilestone(it) {
  const m = /^Guild Tree Milestone (\d+)/i.exec(it.name || ''); if (!m) return null;
  const ls = lines(it); const bonus = ls.find(l => /▪/.test(l));
  return { milestone: Number(m[1]), bonus: bonus ? bonus.replace(/^▪\s*/, '') : '', unlocked: ls.some(l => /✔\s*Unlocked/i.test(l)) };
}

// pages: tree windows as {items:[{slot,name,lore}]}. Rows are 9 slots wide, column 0 holds the milestone.
function parseTree(pages) {
  const perks = new Map(); const milestones = new Map();
  for (const page of pages) {
    const rowMilestone = {};
    for (const it of page.items) { const ms = parseMilestone(it); if (ms) { rowMilestone[Math.floor(it.slot / 9)] = ms.milestone; milestones.set(ms.milestone, ms); } }
    for (const it of page.items) {
      if (it.slot % 9 === 0 || it.slot % 9 === 8 || it.slot >= 45) continue;
      const perk = parsePerk(it); if (!perk) continue;
      perk.row = rowMilestone[Math.floor(it.slot / 9)];
      if (!perks.has(perk.name)) perks.set(perk.name, perk);
    }
  }
  return { perks: [...perks.values()].sort((a, b) => (b.row ?? -1) - (a.row ?? -1)), milestones: [...milestones.values()].sort((a, b) => a.milestone - b.milestone) };
}

function parseShop(page) {
  const items = []; const lockedTiers = {};
  for (const it of page.items) {
    if (it.slot < 9 || it.slot >= 45 || isPane(it)) continue;
    const ls = lines(it);
    if (/^LOCKED$/i.test(it.name)) { const t = /Tier\s+([IVX]+)/i.exec(ls.join(' ')); if (t) lockedTiers[t[1]] = (lockedTiers[t[1]] || 0) + 1; continue; }
    const cost = parseCost(ls);
    items.push({ name: it.name, slot: it.slot, coins: cost?.coins ?? null, unlocked: ls.some(l => /^UNLOCKED$/i.test(l)), note: ls.find(l => l && !/^(Cost:|UNLOCKED|Click)/i.test(l) && !/Guild Coins$/i.test(l)) || '' });
  }
  return { items, lockedTiers };
}

function parseAlchemist(page) {
  const items = [];
  for (const it of page.items) {
    if (it.slot < 9 || it.slot >= 45 || isPane(it) || /Coming Soon|Go Back/i.test(it.name)) continue;
    const ls = lines(it); const used = /Used:\s*([\d,]+)\/([\d,]+)/i.exec(ls.join('\n'));
    const trade = ls.find(l => /➜/.test(l));
    items.push({ name: it.name, slot: it.slot, used: used ? [num(used[1]), num(used[2])] : null, trade: trade ? trade.replace(/^▏\s*/, '') : '', text: textBlock(ls, 0) });
  }
  return items;
}

function parseMenu(page) {
  const it = page.items.find(i => i.slot === gui.slot('guildInfoSlot')) || page.items.find(i => /Legacy|guild/i.test(i.name) && /Guild Points/.test((i.lore || []).join(' ')));
  const t = (it?.lore || []).join('\n'); const g = re => re.exec(t);
  const pts = g(/Guild Points:\s*([\d,]+)/); const coins = g(/Guild Coins:\s*([\d,]+)\/([\d,]+)/); const lvl = g(/Level:\s*(\d+)/);
  return { points: pts ? num(pts[1]) : null, coins: coins ? num(coins[1]) : null, coinCap: coins ? num(coins[2]) : null, level: lvl ? Number(lvl[1]) : null };
}

function parseAll(raw) {
  const by = label => raw.filter(p => p.label.startsWith(label));
  const tree = parseTree(by('Guild Tree'));
  const shop = parseShop(by('Guild Shop')[0] || { items: [] });
  const shopPerk = tree.perks.find(p => p.name === 'Guild Shop');
  return { at: Date.now(), guild: parseMenu(by('Guild menu')[0] || { items: [] }), tree, shop: { ...shop, tier: shopPerk?.level ?? null }, alchemist: parseAlchemist(by('Guild Alchemist')[0] || { items: [] }) };
}

// ---------------------------------------------------------------- scanning + cache
async function scan(bot) {
  const raw = await gui.dumpPurchaseMenus(bot);
  const data = parseAll(raw);
  if (!data.tree.perks.length) throw new Error('The Guild Tree could not be read. Check the guild menu slots in the dashboard.');
  const c = store('purchasecache'); c.data.value = data; c.save();
  return data;
}
function cached() { const v = store('purchasecache').data.value; return v && v.tree ? v : null; }
async function get(bot, { refresh = false } = {}) {
  const c = cached();
  if (c && !refresh && Date.now() - c.at < CACHE_MS) return c;
  return scan(bot);
}

module.exports = { parseAll, parsePerk, parseTree, parseShop, parseAlchemist, parseMenu, scan, get, cached };
