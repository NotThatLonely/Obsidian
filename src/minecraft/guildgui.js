'use strict';
// Slots of the in-game /g menu that the bot clicks or reads.
// DEFAULTS are the proven values and are what the bot uses unless the owner sets another number
// under minecraft.guildGui (dashboard: Minecraft login > Guild menu slots, advanced).
const settings = require('../utils/settings');

const DEFAULTS = {
  guildInfoSlot: 19,        // /g menu: guild info item (read by /guildinfo)
  membersSlot: 28,          // /g menu: Members button (read by /guildonline)
  contributionSlot: 40,     // /g menu: Guild Contributors button
  contributionModeSlot: 48, // contribution GUI: Total / Monthly / Yearly switch
  bankTransactionsSlot: 34, // /g menu: Bank Transactions button
  firstTransactionSlot: 31, // bank GUI: item that holds the transaction list
  membersLeaderSlot: 13,    // members GUI: guild leader head (page 1)
  membersNextPageSlot: 52,  // members GUI: next page arrow
  guildTreeSlot: 25,        // /g menu: Guild Tree
  guildShopSlot: 32,        // /g menu: Guild Shop
  alchemistSlot: 33,        // /g menu: Guild Alchemist
  treeScrollUpSlot: 8,      // guild tree GUI: scroll up arrow (moves one row)
  treeScrollDownSlot: 17    // guild tree GUI: scroll down arrow
};

// What each slot should look like, used by /guildgui test. Words are matched in the item name or lore.
const EXPECT = {
  guildInfoSlot: { menu: 'menu', words: ['guild info', 'information', 'info'] },
  membersSlot: { menu: 'menu', words: ['member'] },
  contributionSlot: { menu: 'menu', words: ['contribut'] },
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

// ---------------------------------------------------------------- raw dump (used to learn the purchase menus)
function rawItem(it, i) {
  let nbt = null;
  try { nbt = require('prismarine-nbt').simplify(it.nbt); } catch { /* no nbt */ }
  const lore = Array.isArray(nbt?.display?.Lore) ? nbt.display.Lore.map(l => String(l)) : [];
  return { slot: i, item: it.name, count: it.count, name: itemName(it), nameRaw: nbt?.display?.Name ?? null, lore: lore.map(clean), loreRaw: lore };
}
function dumpWindow(win, label) {
  const items = [];
  for (let i = 0; i < Math.min(54, win.inventoryStart ?? 54); i++) if (win.slots[i]) items.push(rawItem(win.slots[i], i));
  return { label, title: clean(win.title), items };
}
const signature = d => JSON.stringify(d.items.map(i => [i.slot, i.name, i.lore.join('|')]));

// Opens /g, clicks Guild Tree (scrolling down until it stops, then up), Guild Shop and Guild Alchemist,
// and returns everything it saw as plain data. Reads only: the only clicks are the menu and scroll buttons.
let chain = Promise.resolve();
// Runs menu work one at a time so two commands never fight over the same in-game window.
function withLock(fn) { const run = chain.then(fn, fn); chain = run.catch(() => {}); return run; }
const dumpPurchaseMenus = bot => withLock(() => dumpPurchaseMenusNow(bot));
async function dumpPurchaseMenusNow(bot) {
  if (!bot?.entity) throw new Error('The Minecraft bot is not logged in.');
  const out = [];
  const openMenu = async () => {
    try { if (bot.currentWindow) bot.closeWindow(bot.currentWindow); } catch { /* ignore */ }
    await sleep(600);
    bot.chat('/g');
    await sleep(1800);
    if (!bot.currentWindow) throw new Error('The /g menu did not open.');
  };
  const click = async (n, wait = 1300) => { await bot.clickWindow(n, 0, 0); await sleep(wait); if (!bot.currentWindow) throw new Error(`Nothing is open after clicking slot ${n}.`); return bot.currentWindow; };

  await openMenu();
  out.push(dumpWindow(bot.currentWindow, 'Guild menu (/g)'));

  // Guild Tree: page 1, then down until the page stops changing, then up.
  let win = await click(slot('guildTreeSlot'));
  let last = dumpWindow(win, 'Guild Tree page 1'); out.push(last);
  for (let n = 1; n <= 10; n++) {
    win = await click(slot('treeScrollDownSlot'), 900);
    const d = dumpWindow(win, `Guild Tree after scroll down ${n}`);
    if (signature(d) === signature(last)) { out.push({ label: `Guild Tree: scroll down ${n} changed nothing (bottom reached)`, title: d.title, items: [] }); break; }
    out.push(d); last = d;
  }
  last = out[out.length - 1].items.length ? out[out.length - 1] : last;
  for (let n = 1; n <= 8; n++) { // up until the page stops changing (the top)
    win = await click(slot('treeScrollUpSlot'), 900);
    const d = dumpWindow(win, `Guild Tree after scroll up ${n}`);
    if (signature(d) === signature(last)) break;
    out.push(d); last = d;
  }

  await openMenu();
  win = await click(slot('guildShopSlot'));
  out.push(dumpWindow(win, 'Guild Shop'));

  await openMenu();
  win = await click(slot('alchemistSlot'));
  out.push(dumpWindow(win, 'Guild Alchemist'));
  try { bot.closeWindow(bot.currentWindow); } catch { /* ignore */ }
  return out;
}


// ---------------------------------------------------------------- buying
// Opens /g, goes to the section, finds the item by name (scrolling the tree if needed), clicks it and,
// if a confirm window opens, clicks its confirm button. Returns what happened so the caller can report it.
const buy = (bot, opts) => withLock(() => buyNow(bot, opts));
async function buyNow(bot, { kind, name }) {
  if (!bot?.entity) throw new Error('The Minecraft bot is not logged in.');
  const chat = []; const onMsg = m => { const t = clean(String(m)); if (t) chat.push(t); };
  bot.on('message', onMsg);
  try {
    try { if (bot.currentWindow) bot.closeWindow(bot.currentWindow); } catch { /* ignore */ }
    await sleep(600); bot.chat('/g'); await sleep(1800);
    if (!bot.currentWindow) throw new Error('The /g menu did not open.');
    const click = async (n, wait = 1300) => { await bot.clickWindow(n, 0, 0); await sleep(wait); if (!bot.currentWindow) throw new Error(`Nothing is open after clicking slot ${n}.`); return bot.currentWindow; };
    const find = win => { const w = dumpWindow(win, '').items; return w.find(i => i.slot >= 9 && i.slot < 45 && clean(i.name).toLowerCase() === String(name).toLowerCase()); };
    let win = await click(slot(kind === 'tree' ? 'guildTreeSlot' : kind === 'shop' ? 'guildShopSlot' : 'alchemistSlot'));
    let item = find(win);
    if (!item && kind === 'tree') {
      for (const dir of ['treeScrollUpSlot', 'treeScrollDownSlot', 'treeScrollDownSlot']) { win = await click(slot(dir), 900); item = find(win); if (item) break; }
    }
    if (!item) throw new Error(`"${name}" was not found in the in-game menu.`);
    const before = signature(dumpWindow(win, ''));
    const steps = [`clicked ${item.name} (slot ${item.slot})`];
    win = await click(item.slot, 1500);
    const after = dumpWindow(win, '');
    if (signature(after) !== before) { // a confirm window (or changed page) opened
      const ok = after.items.find(i => /confirm|accept|^yes\b|\bbuy\b|purchase|upgrade/i.test(i.name) && !/cancel|deny|decline|^no\b|back/i.test(i.name));
      steps.push(`window "${after.title}" opened`);
      if (ok) { steps.push(`clicked ${ok.name} (slot ${ok.slot})`); await click(ok.slot, 1500).catch(() => {}); }
      else steps.push('no confirm button found: ' + after.items.filter(i => !/pane/i.test(i.item)).map(i => `${i.slot}:${i.name}`).join(', '));
    }
    await sleep(1500);
    try { bot.closeWindow(bot.currentWindow); } catch { /* ignore */ }
    return { steps, chat: chat.slice(-8) };
  } finally { bot.removeListener('message', onMsg); }
}

module.exports = { DEFAULTS, slot, test, dumpPurchaseMenus, withLock, buy };
