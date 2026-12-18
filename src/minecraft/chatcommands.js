'use strict';
// Guild chat commands (.help, .bedwars, .practice, .guild ...) and a safe guild-chat sender.
//
// PikaNetwork runs a 1.8 chat: any chat line over 100 characters makes the server drop the
// connection ("An internal error occurred in your connection"). Every reply therefore goes
// through guildSay(), which splits at segment boundaries into short lines and paces them.
const settings = require('../utils/settings');
const { store } = require('../utils/store');
const { getProfile } = require('../utils/pika');
const bedwarsStats = require('../stats/stats');
const practiceStats = require('../stats/practice');
const contribution = require('./guildcontribution');

const cfg = () => settings.getConfig().minecraft.chat || {};
const API = 'https://stats.pika-network.net/api';
const IGN = /^[A-Za-z0-9_]{1,16}$/;
const fmt = n => Number(n || 0).toLocaleString('en-US');
const ratio = (a, b) => (b > 0 ? (a / b).toFixed(2) : Number(a || 0).toFixed(2));
const COMMANDS = ['help', 'ping', 'status', 'discord', 'bedwars', 'practice', 'guild', 'contributions', 'deposits', 'punishment'];

// ---------- colors ----------
// c('6', 'text') -> "&6text". Segments are plain strings that already carry their colors.
const c = (code, text) => `\u0001${code}${text}`;
function render(text) {
  const conf = cfg();
  if (conf.colored === false) return text.replace(/\u0001[0-9a-fk-or]/gi, '');
  const ch = conf.colorChar || '&';
  return text.replace(/\u0001([0-9a-fk-or])/gi, `${ch}$1`);
}
const visible = text => text.replace(/[^\x20-\x7E\u0001\u00A1-\u00FF]/g, '');

// ---------- safe sender ----------
let chain = Promise.resolve();
function guildSay(bot, segments, { sep = c('7', ' | ') } = {}) {
  if (!bot?.entity) return false;
  const conf = cfg();
  const max = Math.min(Math.max(Number(conf.maxLineLength) || 90, 40), 94); // "/g c " + line must stay under 100
  const delay = Math.max(Number(conf.lineDelayMs) || 900, 500);
  const parts = (Array.isArray(segments) ? segments : [segments]).map(s => visible(String(s))).filter(Boolean);
  const lines = [];
  let line = '';
  for (const part of parts) {
    const candidate = line ? line + sep + part : part;
    if (render(candidate).length <= max) { line = candidate; continue; }
    if (line) lines.push(line);
    line = part;
    while (render(line).length > max) { // one huge segment: cut it
      lines.push(line.slice(0, max)); line = line.slice(max);
    }
  }
  if (line) lines.push(line);
  for (const text of lines.slice(0, 6)) {
    chain = chain.then(() => new Promise(resolve => {
      try { bot.chat(`/g c ${render(text)}`); } catch (error) { console.warn('[GuildChat] send failed:', error.message); }
      setTimeout(resolve, delay);
    }));
  }
  return true;
}
const usage = (bot, text) => guildSay(bot, [c('f', 'Usage: ') + c('b', text)]);

// ---------- parsing ----------
function parse(raw) {
  const text = String(raw || '').replace(/§x(?:§[0-9a-f]){6}/gi, '').replace(/§[0-9a-fk-or]/gi, '')
    .replace(/^\[SERVER\]\s*/, '').replace(/^Guilds\s*▏\s*/, '');
  const colon = text.indexOf(':');
  if (colon < 0) return null;
  const sender = text.slice(0, colon).replace(/<[^>]*>/g, '').replace(/\[[^\]]*\]/g, '').trim().split(/\s+/).pop();
  return { sender, message: text.slice(colon + 1).trim() };
}

const cooldowns = new Map();
function onCooldown(sender) {
  const seconds = Number(cfg().cooldownSeconds ?? 3);
  const now = Date.now();
  if ((cooldowns.get(sender) || 0) > now) return true;
  cooldowns.set(sender, now + seconds * 1000);
  if (cooldowns.size > 500) for (const [k, v] of cooldowns) if (v < now) cooldowns.delete(k);
  return false;
}

async function fetchJson(path) {
  const key = process.env.PIKA_API_KEY?.trim();
  const res = await fetch(`${API}${path}`, { headers: { 'X-Api-Key': key || '', 'User-Agent': 'ObsidianBot/1.0' }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(res.status === 404 || res.status === 400 ? 'not found' : `API HTTP ${res.status}`);
  return res.json();
}

// ---------- commands ----------
const handlers = {
  help(bot, args) {
    const enabled = COMMANDS.filter(n => cfg().commands?.[n] !== false);
    const p = cfg().prefix || '.';
    if (args[0]) {
      const name = args[0].replace(/^\./, '').toLowerCase();
      const text = {
        help: 'help | help <command>', ping: 'ping', status: 'status', discord: 'discord',
        bedwars: 'bedwars <username> [interval] [mode]', practice: 'practice <username> [interval] [mode]',
        guild: 'guild <name> | guild <name> members | guild find <username>', contributions: 'contributions [username]',
        deposits: 'deposits [username]', punishment: 'punishment <username>'
      }[name];
      return text ? usage(bot, p + text) : guildSay(bot, [c('c', `Unknown command ${name}.`)]);
    }
    guildSay(bot, [c('6', 'Guild Chat Commands')]);
    guildSay(bot, enabled.map(n => c('f', p + n)));
    guildSay(bot, [c('7', `Run ${p}help <command> for usage and details.`)]);
  },

  ping(bot, args, ctx) {
    const ws = ctx.client?.ws?.ping;
    guildSay(bot, [c('a', 'Pong!'), c('f', `${bot.player?.ping ?? '?'}ms`) + c('7', ' game'), c('f', `${Number.isFinite(ws) ? Math.round(ws) : '?'}ms`) + c('7', ' discord')]);
  },

  status(bot, args, ctx) {
    const up = process.uptime();
    const d = Math.floor(up / 86400), h = Math.floor(up % 86400 / 3600), m = Math.floor(up % 3600 / 60);
    guildSay(bot, [c('a', 'Online'), c('7', 'Uptime ') + c('f', `${d ? d + 'd ' : ''}${h}h ${m}m`), c('7', 'Discord ') + c('f', ctx.client?.isReady?.() ? 'connected' : 'offline')]);
  },

  discord(bot) {
    const invite = cfg().discordInvite;
    if (!invite) return guildSay(bot, [c('c', 'No Discord invite is set.')]);
    guildSay(bot, [c('9', 'Discord'), c('f', invite.replace(/^https?:\/\//, ''))]);
  },

  async bedwars(bot, args) {
    const [ign, ...rest] = args;
    if (!ign || !IGN.test(ign)) return usage(bot, '.bedwars <username> [interval] [mode]');
    const intervals = ['total', 'weekly', 'monthly', 'yearly'];
    const modes = { all_modes: 'ALL_MODES', solo: 'SOLO', doubles: 'DOUBLES', triples: 'TRIPLES', quads: 'QUADS' };
    let interval = 'total', mode = 'ALL_MODES';
    for (const a of rest.map(x => x.toLowerCase())) {
      if (intervals.includes(a)) interval = a; else if (modes[a]) mode = modes[a];
      else return guildSay(bot, [c('c', `Unknown option ${a.slice(0, 20)}.`)]);
    }
    const d = await bedwarsStats.getStats(ign, interval, mode);
    guildSay(bot, [
      c('6', d.ign), c('a', 'Lv ') + c('f', d.bedwarsLevel), c('a', 'W: ') + c('f', fmt(d.wins)), c('c', 'K: ') + c('f', fmt(d.kills)),
      c('d', 'FK: ') + c('f', fmt(d.finalKills)), c('6', 'FKDR: ') + c('f', ratio(d.finalKills, d.finalDeaths)),
      c('a', 'WLR: ') + c('f', ratio(d.wins, d.losses)), c('e', 'WS: ') + c('f', fmt(d.winstreak))
    ]);
  },

  async practice(bot, args) {
    const [ign, ...rest] = args;
    if (!ign || !IGN.test(ign)) return usage(bot, '.practice <username> [interval]');
    const intervals = ['total', 'weekly', 'monthly', 'yearly'];
    const interval = rest.map(x => x.toLowerCase()).find(a => intervals.includes(a)) || 'total';
    const d = await practiceStats.getPracticeStats(ign, interval);
    guildSay(bot, [
      c('6', d.ign), c('a', 'Lv ') + c('f', d.level), c('a', 'W: ') + c('f', fmt(d.wins.value)), c('c', 'L: ') + c('f', fmt(d.losses.value)),
      c('a', 'W/L: ') + c('f', ratio(d.wins.value, d.losses.value)), c('d', 'K: ') + c('f', fmt(d.kills.value)), c('e', 'WS: ') + c('f', fmt(d.winstreak.value))
    ]);
  },

  async guild(bot, args) {
    const p = cfg().prefix || '.';
    let clan;
    if (!args.length) {
      const owner = settings.getConfig().guild.owner;
      clan = (await getProfile(owner)).clan;
    } else if (args[0].toLowerCase() === 'find') {
      if (!args[1] || !IGN.test(args[1])) return usage(bot, '.guild find <username>');
      clan = (await getProfile(args[1])).clan;
      if (!clan) return guildSay(bot, [c('f', args[1]), c('c', 'is not in a guild')]);
    } else {
      const name = args[0];
      if (!/^[A-Za-z0-9_]{1,24}$/.test(name)) return usage(bot, '.guild <name>');
      clan = await fetchJson(`/clans/${encodeURIComponent(name)}`);
    }
    if (!clan) return guildSay(bot, [c('c', 'Guild not found')]);
    const owner = clan.owner?.username || '?';
    const members = [...new Set([...(clan.members || []).map(m => m.user?.username || m.username), owner].filter(Boolean))];
    if (args[1]?.toLowerCase() === 'members' && args[0].toLowerCase() !== 'find') {
      const shown = members.slice(0, 30);
      return guildSay(bot, [c('d', 'Members ') + c('f', members.length), ...shown.map(n => c('f', n))], { sep: c('7', ', ') });
    }
    const pos = clan.leaderboardPosition ?? clan.position ?? clan.rank;
    const created = clan.creationTime ?? clan.createdAt ?? clan.created;
    const date = created ? new Date(Number(created) || created) : null;
    guildSay(bot, [c('6', clan.name) + c('7', ' [') + c('b', clan.tag || '-') + c('7', ']'), ...(pos ? [c('e', '#' + pos)] : []), c('a', 'Lv ') + c('f', clan.leveling?.level ?? '?')]);
    guildSay(bot, [c('6', 'Owner') , c('f', owner), c('d', 'Members'), c('f', members.length), ...(date && !isNaN(date) ? [c('7', 'Created'), c('f', date.toISOString().slice(0, 10))] : [])]);
    guildSay(bot, [c('7', `Run ${p}guild ${clan.name} members to see the full member list.`)]);
  },

  async contributions(bot, args) {
    const name = args[0];
    if (name && !IGN.test(name)) return usage(bot, '.contributions [username]');
    const players = await contributionList(bot);
    if (!name) {
      return guildSay(bot, [c('6', 'Top contributors'), ...players.slice(0, 5).map((x, i) => c('e', `#${i + 1} `) + c('f', x.username) + c('7', ' ') + c('a', fmt(x.experience)))]);
    }
    const i = players.findIndex(x => x.username.toLowerCase() === name.toLowerCase());
    if (i < 0) return guildSay(bot, [c('f', name), c('c', 'has no contribution entry')]);
    guildSay(bot, [c('6', players[i].username), c('e', `#${i + 1}`), c('a', fmt(players[i].experience)), c('7', 'guild XP')]);
  },

  deposits(bot, args) {
    const db = store('deposits').data;
    const name = args[0];
    if (name && !IGN.test(name)) return usage(bot, '.deposits [username]');
    if (!name) {
      const top = Object.entries(db).sort((a, b) => b[1].total - a[1].total).slice(0, 5);
      if (!top.length) return guildSay(bot, [c('c', 'No deposits tracked yet')]);
      return guildSay(bot, [c('6', 'Top deposits'), ...top.map(([n, v], i) => c('e', `#${i + 1} `) + c('f', n) + c('7', ' ') + c('a', fmt(v.total)))]);
    }
    const key = Object.keys(db).find(k => k.toLowerCase() === name.toLowerCase());
    if (!key) return guildSay(bot, [c('f', name), c('c', 'has no tracked deposits')]);
    guildSay(bot, [c('6', key), c('a', 'Total ') + c('f', fmt(db[key].total)), c('7', 'Deposits ') + c('f', db[key].count), c('7', 'Last ') + c('f', fmt(db[key].last))]);
  },

  async punishment(bot, args) {
    const ign = args[0];
    if (!ign || !IGN.test(ign)) return usage(bot, '.punishment <username>');
    const rows = await fetchPunishments(ign);
    const active = rows.filter(r => r.active);
    if (!active.length) return guildSay(bot, [c('a', 'No active bans or mutes for ') + c('f', ign)]);
    guildSay(bot, [c('6', 'Active bans and mutes for ') + c('f', ign) + c('8', ` (${active.length})`)]);
    for (const r of active.slice(0, 3)) {
      guildSay(bot, [c('f', r.type) + c('8', ': ') + c('7', r.reason.slice(0, 40)) + c('f', ' by ') + c('f', r.staff), c('7', `issued ${r.issued}`), c('7', r.lifts)], { sep: c('8', ' \u00b7 ') });
    }
  }
};

// Punishment list from the public ban page. Best effort: the page layout is not an API.
async function fetchPunishments(ign) {
  const res = await fetch(`https://pika-network.net/bans/search/${encodeURIComponent(ign)}`, { headers: { 'User-Agent': 'ObsidianBot/1.0' }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`ban list HTTP ${res.status}`);
  const html = await res.text();
  const strip = s => String(s || '').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&#039;|&apos;/g, "'").replace(/\s+/g, ' ').trim();
  const cell = (row, name) => strip((row.match(new RegExp(`class="[^"]*td[^"]*_${name}[^"]*"[^>]*>([\\s\\S]*?)</div>`, 'i')) || [])[1]);
  const rows = [];
  for (const part of html.split(/<div[^>]*class="[^"]*\brow\b[^"]*"/i).slice(1)) {
    const type = cell(part, 'type');
    if (!type) continue;
    const expires = cell(part, 'expires');
    const date = cell(part, 'date');
    const expiry = Date.parse(expires);
    const permanent = /never|perm|forever|-/i.test(expires) && Number.isNaN(expiry);
    const active = permanent || (!Number.isNaN(expiry) && expiry > Date.now()) || (Number.isNaN(expiry) && !expires);
    if (!/ban|mute/i.test(type)) continue;
    const issuedAt = Date.parse(date);
    rows.push({ type: type.replace(/\s.*/, ''), reason: cell(part, 'reason') || 'No reason', staff: cell(part, 'staff') || 'N/A', active,
      issued: Number.isNaN(issuedAt) ? date : ago(Date.now() - issuedAt), lifts: permanent ? 'permanent' : Number.isNaN(expiry) ? '' : `lifts in ${ago(expiry - Date.now())}` });
  }
  return rows;
}
function ago(ms) {
  const m = Math.max(1, Math.round(ms / 60000));
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'}`;
  const h = Math.round(m / 60); if (h < 48) return `${h} hours`;
  const d = Math.round(h / 24); if (d < 60) return `${d} days`;
  return `${Math.round(d / 30)} months`;
}

// Contribution list is read from the in-game GUI, so it is cached and never runs twice at once.
let cache = { at: 0, players: [], busy: null };
async function contributionList(bot) {
  if (Date.now() - cache.at < 10 * 60_000 && cache.players.length) return cache.players;
  if (cache.busy) throw new Error('still reading the guild GUI, try again');
  cache.busy = (async () => {
    await contribution.openContribution(bot);
    const result = await contribution.scanMode(bot, 'Total');
    const players = result.pages.flatMap(page => page.players).sort((a, b) => b.experience - a.experience);
    cache = { at: Date.now(), players, busy: null };
    return players;
  })();
  try { return await cache.busy; } finally { cache.busy = null; }
}

// Record "X deposited N Guild Coins" lines for .deposits.
function recordDeposit(raw) {
  const m = String(raw).replace(/§[0-9a-fk-or]/gi, '').match(/Guilds\s*▏\s*(?:<[^>]+>\s*)?(?:\[[^\]]+\]\s*)?([A-Za-z0-9_]{1,16})\s+deposited\s+([\d,]+)\s*⛃\s+Guild Coins in the Guild Bank\./i);
  if (!m) return;
  const amount = Number(m[2].replace(/,/g, ''));
  if (!Number.isFinite(amount)) return;
  const db = store('deposits');
  const row = db.data[m[1]] || { total: 0, count: 0, last: 0 };
  row.total += amount; row.count += 1; row.last = amount; row.at = Date.now();
  db.data[m[1]] = row;
  db.save();
}

// Returns true when the message was a command (so it is not echoed to Discord).
async function handle(raw, bot, ctx = {}) {
  const conf = cfg();
  if (conf.enabled === false) return false;
  const parsed = parse(raw);
  if (!parsed) return false;
  const p = conf.prefix || '.';
  if (!parsed.message.startsWith(p)) return false;
  const [word, ...args] = parsed.message.slice(p.length).trim().split(/\s+/);
  const name = (word || '').toLowerCase();
  if (!COMMANDS.includes(name)) return false;
  if (String(bot?.username || '').toLowerCase() === parsed.sender.toLowerCase()) return true;
  if (conf.commands?.[name] === false) return true;
  if (onCooldown(parsed.sender)) return true;
  try {
    await handlers[name](bot, args, ctx);
  } catch (error) {
    console.warn(`[GuildChat] .${name} failed: ${error.message}`);
    const why = /not found|404|400/i.test(error.message) ? 'not found' : 'lookup failed, try again';
    guildSay(bot, [c('c', `${name}: ${why}`)]);
  }
  return true;
}

module.exports = { handle, guildSay, recordDeposit, COMMANDS };
