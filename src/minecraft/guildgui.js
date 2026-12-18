'use strict';
// Slots of the in-game /g menu that the bot clicks or reads.
// DEFAULTS are the proven values and are what the bot uses unless the owner sets another number
// under minecraft.guildGui (dashboard: Minecraft login > Guild menu slots, advanced).
const settings = require('../utils/settings');

const DEFAULTS = {
  guildInfoSlot: 19,        // /g menu: guild info item (read by /guildinfo)
  membersSlot: 28,          // /g menu: Members button (read by /guildonline)
  contributionSlot: 41,     // /g menu: Contribution button
  contributionModeSlot: 48, // contribution GUI: Total / Monthly / Yearly switch
  bankTransactionsSlot: 34, // /g menu: Bank Transactions button
  firstTransactionSlot: 31, // bank GUI: item that holds the transaction list
  membersLeaderSlot: 13,    // members GUI: guild leader head (page 1)
  membersNextPageSlot: 52   // members GUI: next page arrow
};

// What each slot should look like, used by /guildgui test. Words are matched in the item name or lore.
const EXPECT = {
  guildInfoSlot: { menu: 'menu', words: ['guild info', 'information', 'info'] },
  membersSlot: { menu: 'menu', words: ['member'] },
  contributionSlot: { menu: 'menu', words: ['contribution'] },
  bankTransactionsSlot: { menu: 'menu', words: ['transaction', 'bank'] }
};

function slot(name) {
  const set = settings.getConfig().minecraft?.guildGui?.[name];
  const n = Number(set);
  return Number.isInteger(n) && n >= 0 && n <= 53 ? n : DEFAULTS[name];
}

const clean = t => String(t || '').replace(/§[0-9a-fk-or]/gi, '').replace(/&[0-9a-fk-or]/gi, '').trim();
function itemText(item) {
  if (!item) return '';
  let name = '', lore = [];
  try { name = item.nbt.value.display.value.Name.value; } catch { name = item.displayName || item.name || ''; }
  try { lore = item.nbt.value.display.value.Lore.value.value; } catch { /* no lore */ }
  return clean([name, ...lore].join(' '));
}
const itemName = item => {
  if (!item) return '(empty)';
  try { return clean(item.nbt.value.display.value.Name.value) || item.name; } catch { return clean(item.displayName || item.name || '(unnamed)'); }
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Opens /g and reports, for every configured slot, what the bot would find there. Changes nothing.
async function test(bot) {
  if (!bot?.entity) throw new Error('The Minecraft bot is not logged in.');
  bot.chat('/g');
  await sleep(1800);
  const win = bot.currentWindow;
  if (!win) throw new Error('The /g menu did not open.');
  const rows = [];
  for (const [key, rule] of Object.entries(EXPECT)) {
    const s = slot(key);
    const text = itemText(win.slots[s]).toLowerCase();
    const ok = rule.words.some(w => text.includes(w));
    rows.push({ key, slot: s, isDefault: s === DEFAULTS[key], found: itemName(win.slots[s]), ok });
  }
  // Every item in the menu with its slot, so a moved button can be found by eye.
  const items = [];
  for (let i = 0; i < Math.min(54, win.inventoryStart ?? 54); i++) {
    const it = win.slots[i];
    if (it) items.push({ slot: i, name: itemName(it) });
  }
  const suggest = {};
  for (const [key, rule] of Object.entries(EXPECT)) {
    const hit = items.find(i => rule.words.some(w => itemText(win.slots[i.slot]).toLowerCase().includes(w)));
    if (hit) suggest[key] = hit.slot;
  }
  const title = clean(win.title);
  try { bot.closeWindow(win); } catch { /* ignore */ }
  return { title, rows, items, suggest, other: Object.keys(DEFAULTS).filter(k => !EXPECT[k]).map(k => ({ key: k, slot: slot(k), isDefault: slot(k) === DEFAULTS[k] })) };
}

module.exports = { DEFAULTS, slot, test };
