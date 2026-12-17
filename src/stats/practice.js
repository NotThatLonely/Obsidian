const {
  SlashCommandBuilder,
  AttachmentBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ButtonBuilder,
  ButtonStyle
} = require('discord.js');
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const path = require('path');
const crypto = require('crypto');
const bedwarsStats = require('./stats');
const config = require('../../config');

require('dotenv').config();

const API = 'https://stats.pika-network.net/api';
const INTERVALS = [
  { name: 'Total', value: 'total' },
  { name: 'Weekly', value: 'weekly' },
  { name: 'Monthly', value: 'monthly' },
  { name: 'Yearly', value: 'yearly' }
];
const MODES = [
  { name: 'All Modes', value: 'ALL_MODES' },
  { name: 'Solo', value: 'SOLO' },
  { name: 'Doubles', value: 'DOUBLES' },
  { name: 'Triples', value: 'TRIPLES' },
  { name: 'Quads', value: 'QUADS' }
];
const TYPES = [
  { name: 'Bedwars', value: 'bedwars' },
  { name: 'Unranked Practice', value: 'unrankedpractice' }
];
const BEDWARS_STATS = [
  { name: 'Wins', value: 'Wins' },
  { name: 'Losses', value: 'Losses' },
  { name: 'Kills', value: 'Kills' },
  { name: 'Deaths', value: 'Deaths' },
  { name: 'Final kills', value: 'Final kills' },
  { name: 'Final deaths', value: 'Final deaths' },
  { name: 'Beds destroyed', value: 'Beds destroyed' },
  { name: 'Games played', value: 'Games played' },
  { name: 'Highest winstreak', value: 'Highest winstreak reached' }
];
const PRACTICE_STATS = [
  { name: 'Wins', value: 'Wins' },
  { name: 'Losses', value: 'Losses' },
  { name: 'Kills', value: 'Kills' },
  { name: 'Bow kills', value: 'Bow kills' },
  { name: 'Void kills', value: 'Void kills' },
  { name: 'Hits dealt', value: 'Hits dealt' },
  { name: 'Hits taken', value: 'Hits taken' },
  { name: 'Games played', value: 'Games played' },
  { name: 'Highest winstreak', value: 'Highest winstreak reached' }
];
const views = new Map();
const VIEW_TTL = 6 * 60 * 60 * 1000;

// ===============================
// SLASH COMMANDS
// ===============================

const practiceCommand = new SlashCommandBuilder()
  .setName('practice')
  .setDescription('Generate an Unranked Practice stats card')
  .addStringOption(o => o
    .setName('player')
    .setDescription('Minecraft IGN')
    .setRequired(true))
  .addStringOption(o => o
    .setName('interval')
    .setDescription('Stats period; change it later using the dropdown')
    .setRequired(false)
    .addChoices(...INTERVALS.map(x => ({ name: x.name, value: x.value }))));

const leaderboardCommand = new SlashCommandBuilder()
  .setName('leaderboard')
  .setDescription('Show a PikaNetwork global leaderboard card')
  .addStringOption(o => o
    .setName('type')
    .setDescription('Leaderboard game')
    .setRequired(true)
    .addChoices(...TYPES.map(x => ({ name: x.name, value: x.value }))))
  .addStringOption(o => o
    .setName('interval')
    .setDescription('Leaderboard period')
    .setRequired(true)
    .addChoices(...INTERVALS.map(x => ({ name: x.name, value: x.value }))))
  .addStringOption(o => o
    .setName('stat')
    .setDescription('Statistic to rank by')
    .setRequired(true)
    .addChoices(...[...new Map([...BEDWARS_STATS, ...PRACTICE_STATS].map(x => [x.value, x])).values()]
      .map(x => ({ name: x.name, value: x.value }))))
  .addStringOption(o => o
    .setName('mode')
    .setDescription('Bedwars mode; practice always uses All Modes')
    .setRequired(false)
    .addChoices(...MODES.map(x => ({ name: x.name, value: x.value }))))
  .addIntegerOption(o => o
    .setName('offset')
    .setDescription('Start after this many leaderboard entries')
    .setMinValue(0)
    .setMaxValue(1000000)
    .setRequired(false))
  .addIntegerOption(o => o
    .setName('limit')
    .setDescription('Number of places to show (5–20)')
    .setMinValue(5)
    .setMaxValue(20)
    .setRequired(false));

// ===============================
// API
// ===============================

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function fetchJson(url) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const apiKey = process.env.PIKA_API_KEY?.trim();
    if (!apiKey) throw new Error('PIKA_API_KEY is missing from .env');

    const response = await fetch(url, {
      headers: {
        'X-Api-Key': apiKey,
        'User-Agent': 'ObsidianBot/1.0'
      }
    });
    if (response.status === 429 && attempt < 2) {
      await delay(1200 * (attempt + 1));
      continue;
    }
    if (!response.ok) throw new Error(`PikaNetwork API returned HTTP ${response.status}`);
    return response.json();
  }
  throw new Error('PikaNetwork API rate limit reached. Try again shortly.');
}

function readStat(data, statNames, ign) {
  const wanted = new Set(statNames.map(name => name.toLowerCase()));
  const key = Object.keys(data || {}).find(name => wanted.has(name.toLowerCase()));
  const entries = key ? data[key]?.entries : null;
  if (!Array.isArray(entries) || !entries.length) return { value: 0, place: null };
  const entry = entries.find(e => String(e.id || '').toLowerCase() === ign.toLowerCase()) || entries[0];
  return { value: Number(entry.value) || 0, place: Number(entry.place) || null };
}

async function getPracticeStats(ign, interval = 'total') {
  if (!/^[A-Za-z0-9_]{1,16}$/.test(String(ign || ''))) {
    throw new Error('Enter a valid Minecraft username (1–16 letters, numbers, or underscores).');
  }
  if (!INTERVALS.some(x => x.value === interval)) interval = 'total';
  const profileUrl = `${API}/profile/${encodeURIComponent(ign)}`;
  const statsUrl = new URL(`${API}/profile/${encodeURIComponent(ign)}/leaderboard`);
  statsUrl.searchParams.set('type', 'unrankedpractice');
  statsUrl.searchParams.set('interval', interval);
  const [profile, raw] = await Promise.all([fetchJson(profileUrl), fetchJson(statsUrl.toString())]);
  const get = (...names) => readStat(raw, names, ign);
  return {
    ign: profile.username || ign,
    profile,
    interval,
    level: profile.rank?.level ?? '—',
    wins: get('Wins'),
    losses: get('Losses'),
    kills: get('Kills'),
    bowKills: get('Bow kills'),
    voidKills: get('Void kills'),
    hitsDealt: get('Hits dealt'),
    hitsTaken: get('Hits taken'),
    games: get('Games played'),
    winstreak: get('Highest winstreak reached', 'Highest win streak reached')
  };
}

async function getGlobalLeaderboard(state) {
  const url = new URL(`${API}/leaderboards`);
  url.searchParams.set('type', state.type);
  url.searchParams.set('interval', state.interval);
  url.searchParams.set('stat', state.stat);
  if (state.type === 'bedwars') url.searchParams.set('mode', state.mode);
  url.searchParams.set('offset', String(state.offset || 0));
  url.searchParams.set('limit', String(state.limit || 10));
  const data = await fetchJson(url.toString());
  return {
    total: Number(data?.metadata?.total) || 0,
    entries: Array.isArray(data?.entries) ? data.entries : []
  };
}

// ===============================
// CARD HELPERS
// ===============================

const fmt = value => Number(value || 0).toLocaleString('en-US');
const ratio = (a, b) => Number(b) > 0 ? (Number(a) / Number(b)).toFixed(2) : (Number(a) > 0 ? Number(a).toFixed(2) : '0.00');

function roundRect(ctx, x, y, w, h, r, fill) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = '#48406c';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

async function drawBackground(ctx, width, height) {
  const index = Math.floor(Math.random() * 5) + 1;
  try {
    const image = await loadImage(path.join(__dirname, '..', '..', 'assets', 'bg', `${index}.jpg`));
    ctx.save();
    ctx.filter = 'blur(8px)';
    ctx.drawImage(image, -15, -15, width + 30, height + 30);
    ctx.restore();
    ctx.fillStyle = 'rgba(5, 5, 15, 0.32)';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = 'rgba(50, 20, 100, 0.10)';
    ctx.fillRect(0, 0, width, height);
  } catch (error) {
    console.error('[Practice card] Background error:', error.message);
    ctx.fillStyle = '#101020';
    ctx.fillRect(0, 0, width, height);
  }
}

function text(ctx, value, x, y, size, color, weight = '600', align = 'center') {
  ctx.font = `${weight} ${size}px Arial`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.fillText(String(value), x, y);
}

function displayValue(value) {
  if (typeof value === 'string' && (value.includes('.') || value.endsWith('%'))) return value;
  return fmt(value);
}

function tileGrid(ctx, tiles) {
  tiles.forEach((tile, index) => {
    const x = 22 + (index % 3) * 208;
    const y = 108 + Math.floor(index / 3) * 108;
    roundRect(ctx, x, y, 194, 96, 13, 'rgba(25, 26, 44, 0.55)');
    text(ctx, tile.label, x + 97, y + 26, 17, tile.color || '#48e36d', '700');
    text(ctx, displayValue(tile.value), x + 97, y + 60, 25, '#f4f3ff', '700');
    text(ctx, tile.place ? `Global #${fmt(tile.place)}` : 'Calculated stat', x + 97, y + 81, 11, '#a9a8bd');
  });
}

function safeText(value) {
  return String(value || 'No Guild').replace(/§[0-9a-fk-or]/gi, '').replace(/[^\x20-\x7E]/g, '').trim() || 'No Guild';
}

async function drawProfilePanel(ctx, d, titleText, interval, levelLabel) {
  roundRect(ctx, 660, 20, 320, 530, 18, 'rgba(23, 23, 41, 0.55)');
  text(ctx, titleText, 820, 52, 20, '#f5d742', '700');
  try {
    const avatar = await loadImage(`https://mc-heads.net/avatar/${encodeURIComponent(d.ign)}/128`);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(748, 70, 144, 144, 18);
    ctx.clip();
    ctx.drawImage(avatar, 748, 70, 144, 144);
    ctx.restore();
  } catch {
    roundRect(ctx, 752, 88, 136, 136, 20, '#292344');
    text(ctx, d.ign.slice(0, 2).toUpperCase(), 820, 169, 48, '#f5d742', '700');
  }
  text(ctx, levelLabel, 820, 258, 21, '#f5d742', '700');
  text(ctx, 'INFORMATION', 820, 298, 23, '#f4f3ff', '700');
  const lastSeen = d.profile.lastSeen ? new Date(d.profile.lastSeen).toLocaleString() : 'Unknown';
  text(ctx, `Last seen: ${lastSeen}`, 820, 334, 13, '#bcb8d0');
  text(ctx, 'GUILD', 820, 387, 22, '#f4f3ff', '700');
  text(ctx, safeText(d.profile.clan?.name), 820, 417, 19, '#f5d742', '700');
  text(ctx, `Guild level: ${d.profile.clan?.leveling?.level ?? '—'}`, 820, 447, 16, '#d9d5ed');
  text(ctx, `${interval} | unrankedpractice`, 820, 490, 14, '#a9a8bd');
  text(ctx, 'stats.pika-network.net', 820, 526, 13, '#8e83ad');
}

async function generatePracticeCard(d, interval) {
  const canvas = createCanvas(1000, 570);
  const ctx = canvas.getContext('2d');
  await drawBackground(ctx, 1000, 570);
  roundRect(ctx, 8, 8, 984, 554, 22, 'rgba(13, 13, 32, 0.30)');
  roundRect(ctx, 20, 20, 625, 70, 15, 'rgba(23, 23, 41, 0.55)');
  text(ctx, 'PIKANETWORK', 42, 47, 15, '#9b7bff', '700', 'left');
  text(ctx, d.ign, 42, 76, 29, '#f5d742', '700', 'left');
  const hitRatio = d.hitsTaken.value > 0 ? (d.hitsDealt.value / d.hitsTaken.value).toFixed(2) : '0.00';
  const winRate = d.wins.value + d.losses.value > 0 ? `${(d.wins.value / (d.wins.value + d.losses.value) * 100).toFixed(1)}%` : '0.0%';
  tileGrid(ctx, [
    { label: 'Wins', value: d.wins.value, place: d.wins.place, color: '#48e36d' },
    { label: 'Losses', value: d.losses.value, place: d.losses.place, color: '#ff555d' },
    { label: 'WLR', value: ratio(d.wins.value, d.losses.value), color: '#f5d742' },
    { label: 'Kills', value: d.kills.value, place: d.kills.place, color: '#48e36d' },
    { label: 'Bow Kills', value: d.bowKills.value, place: d.bowKills.place, color: '#ff555d' },
    { label: 'Void Kills', value: d.voidKills.value, place: d.voidKills.place, color: '#f5d742' },
    { label: 'Hits Dealt', value: d.hitsDealt.value, place: d.hitsDealt.place, color: '#48e36d' },
    { label: 'Hits Taken', value: d.hitsTaken.value, place: d.hitsTaken.place, color: '#ff555d' },
    { label: 'Games Played', value: d.games.value, place: d.games.place, color: '#f5d742' },
    { label: 'Highest Streak', value: d.winstreak.value, place: d.winstreak.place, color: '#48e36d' },
    { label: 'Hits Ratio', value: hitRatio, color: '#ff555d' },
    { label: 'Win Rate', value: winRate, color: '#f5d742' }
  ]);
  await drawProfilePanel(ctx, d, 'UNRANKED PRACTICE', interval, `PROFILE LEVEL ${d.level}`);
  return canvas.toBuffer('image/png');
}

async function generateLeaderboardCard(data, state) {
  const entries = data.entries.slice(0, state.limit);
  const height = Math.max(570, 206 + Math.max(entries.length, 1) * 39);
  const canvas = createCanvas(1000, height);
  const ctx = canvas.getContext('2d');
  await drawBackground(ctx, 1000, height);
  roundRect(ctx, 8, 8, 984, height - 16, 22, 'rgba(13, 13, 32, 0.35)');
  roundRect(ctx, 20, 20, 960, 91, 15, 'rgba(23, 23, 41, 0.68)');
  text(ctx, 'PIKANETWORK GLOBAL LEADERBOARD', 42, 50, 16, '#9b7bff', '700', 'left');
  text(ctx, `${state.type === 'bedwars' ? 'BEDWARS' : 'UNRANKED PRACTICE'} · ${state.stat.toUpperCase()}`, 42, 82, 24, '#f5d742', '700', 'left');
  text(ctx, `${state.interval.toUpperCase()} | ${state.type === 'bedwars' ? state.mode : 'MODE N/A'} | OFFSET ${state.offset}`, 958, 81, 14, '#bcb8d0', '600', 'right');
  text(ctx, '#', 52, 143, 15, '#9b7bff', '700', 'left');
  text(ctx, 'PLAYER', 125, 143, 15, '#9b7bff', '700', 'left');
  text(ctx, 'GUILD', 595, 143, 15, '#9b7bff', '700', 'left');
  text(ctx, state.stat.toUpperCase(), 945, 143, 15, '#9b7bff', '700', 'right');
  if (!entries.length) {
    text(ctx, 'No leaderboard entries were returned.', 500, 202, 22, '#f4f3ff', '700');
  } else {
    entries.forEach((entry, index) => {
      const y = 177 + index * 39;
      if (index % 2 === 0) roundRect(ctx, 25, y - 22, 950, 32, 8, 'rgba(25, 26, 44, 0.56)');
      const place = Number(entry.place) || Number(state.offset) + index + 1;
      const color = place === 1 ? '#f5d742' : place === 2 ? '#d4d7e4' : place === 3 ? '#e4a16b' : '#f4f3ff';
      text(ctx, `#${place}`, 52, y, 17, color, '700', 'left');
      text(ctx, String(entry.id || 'Unknown').slice(0, 24), 125, y, 18, '#f4f3ff', '700', 'left');
      text(ctx, String(entry.clan || '—').slice(0, 28), 595, y, 16, '#bcb8d0', '600', 'left');
      text(ctx, fmt(entry.value), 945, y, 18, '#48e36d', '700', 'right');
    });
  }
  text(ctx, `Showing ${entries.length} entries · Total tracked: ${fmt(data.total)} · stats.pika-network.net`, 500, height - 25, 13, '#a9a8bd');
  return canvas.toBuffer('image/png');
}

// ===============================
// INTERACTIVE DROPDOWNS / STATE
// ===============================

function pruneViews() {
  const now = Date.now();
  for (const [token, state] of views) {
    if (now - state.createdAt > VIEW_TTL) views.delete(token);
  }
  while (views.size > 1000) views.delete(views.keys().next().value);
}

function storeView(state) {
  pruneViews();
  const token = crypto.randomBytes(5).toString('hex');
  views.set(token, { ...state, createdAt: Date.now() });
  return token;
}

function optionsFor(choices, selected) {
  return choices.map(item => ({ label: item.name, value: item.value, default: item.value === selected }));
}

function practiceComponents(token, state) {
  return [new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`prcard:${token}:interval`)
      .setPlaceholder(`Interval: ${state.interval}`)
      .addOptions(optionsFor(INTERVALS, state.interval))
  )];
}

function leaderboardComponents(token, state, total) {
  const rows = [
    new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(`lbcard:${token}:type`)
        .setPlaceholder(`Game: ${state.type === 'bedwars' ? 'Bedwars' : 'Unranked Practice'}`)
        .addOptions(optionsFor(TYPES, state.type))
    ),
    new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(`lbcard:${token}:interval`)
        .setPlaceholder(`Interval: ${state.interval}`)
        .addOptions(optionsFor(INTERVALS, state.interval))
    ),
    new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(`lbcard:${token}:stat`)
        .setPlaceholder(`Stat: ${state.stat}`)
        .addOptions(optionsFor(state.type === 'unrankedpractice' ? PRACTICE_STATS : BEDWARS_STATS, state.stat))
    )
  ];
  if (state.type === 'bedwars') {
    rows.push(new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(`lbcard:${token}:mode`)
        .setPlaceholder(`Mode: ${state.mode}`)
        .addOptions(optionsFor(MODES, state.mode))
    ));
  }
  rows.push(new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`lbcard:${token}:prev`)
      .setLabel('Previous page')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(state.offset <= 0),
    new ButtonBuilder()
      .setCustomId(`lbcard:${token}:next`)
      .setLabel('Next page')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(state.offset + state.limit >= total || total === 0)
  ));
  return rows;
}

async function practicePayload(state, token) {
  const data = await getPracticeStats(state.ign, state.interval);
  const image = await generatePracticeCard(data, state.interval);
  return {
    files: [new AttachmentBuilder(image, { name: `${data.ign}-practice.png` })],
    attachments: [],
    components: practiceComponents(token, state)
  };
}

async function leaderboardPayload(state, token) {
  const data = await getGlobalLeaderboard(state);
  const image = await generateLeaderboardCard(data, state);
  return {
    files: [new AttachmentBuilder(image, { name: `pika-${state.type}-leaderboard.png` })],
    attachments: [],
    components: leaderboardComponents(token, state, data.total)
  };
}

async function handleCardInteraction(interaction) {
  if (!interaction.isStringSelectMenu() && !interaction.isButton()) return false;
  const match = interaction.customId.match(/^(prcard|lbcard):([a-f0-9]+):([a-z]+)$/i);
  if (!match) return false;
  const [, prefix, token, field] = match;
  const state = views.get(token);
  if (!state) {
    await interaction.reply({ content: 'This card has expired. Run the command again to create a new one.', ephemeral: true });
    return true;
  }
  if (interaction.user.id !== state.ownerId) {
    await interaction.reply({ content: 'Only the person who created this card can change its options.', ephemeral: true });
    return true;
  }

  if (interaction.isStringSelectMenu()) {
    const value = interaction.values[0];
    if (prefix === 'prcard' && field === 'interval' && INTERVALS.some(x => x.value === value)) state.interval = value;
    if (prefix === 'lbcard') {
      if (field === 'type' && TYPES.some(x => x.value === value)) {
        state.type = value;
        state.stat = 'Wins';
        if (value === 'unrankedpractice') state.mode = 'ALL_MODES';
      }
      if (field === 'interval' && INTERVALS.some(x => x.value === value)) state.interval = value;
      const currentStats = state.type === 'unrankedpractice' ? PRACTICE_STATS : BEDWARS_STATS;
      if (field === 'stat' && currentStats.some(x => x.value === value)) state.stat = value;
      if (field === 'mode' && state.type === 'bedwars' && MODES.some(x => x.value === value)) state.mode = value;
    }
  } else if (prefix === 'lbcard') {
    if (field === 'prev') state.offset = Math.max(0, state.offset - state.limit);
    if (field === 'next') state.offset += state.limit;
  }

  try {
    await interaction.deferUpdate();
    const payload = prefix === 'prcard'
      ? await practicePayload(state, token)
      : await leaderboardPayload(state, token);
    await interaction.editReply(payload);
  } catch (error) {
    console.error('[Practice/Leaderboard] Card update failed:', error);
    await interaction.followUp({ content: `❌ Could not update the card: ${error.message}`, ephemeral: true }).catch(() => {});
  }
  return true;
}

// ===============================
// MINECRAFT GUILD CHAT REQUESTS
// ===============================

function minecraftReply(bot, message) {
  if (!bot || !bot.entity) return false;
  const safe = String(message).replace(/[\r\n]/g, ' ').slice(0, 220);
  try {
    bot.chat(`/g c ${safe}`);
    return true;
  } catch (error) {
    console.error('[Guild stats] Could not send guild chat response:', error.message);
    return false;
  }
}

function parseGuildMessage(raw) {
  let text = String(raw || '')
    .replace(/§x(?:§[0-9a-f]){6}/gi, '')
    .replace(/§[0-9a-fk-or]/gi, '')
    .replace(/^\[SERVER\]\s*/, '')
    .replace(/^Guilds\s*▏\s*/, '');
  const colon = text.indexOf(':');
  if (colon < 0) return null;
  let sender = text.slice(0, colon).trim();
  sender = sender.replace(/^(?:<[^>]+>|\[[^\]]+\])\s*/g, '').trim();
  return { sender, message: text.slice(colon + 1).trim() };
}

function parseOptionalStatsOptions(args, kind) {
  let interval = 'total';
  let mode = 'ALL_MODES';
  for (const arg of args) {
    const lower = arg.toLowerCase();
    if (INTERVALS.some(x => x.value === lower)) {
      interval = lower;
      continue;
    }
    const chosenMode = MODES.find(x => x.value.toLowerCase() === lower || x.name.toLowerCase() === lower);
    if (kind === 'bedwars' && chosenMode) {
      mode = chosenMode.value;
      continue;
    }
    return { error: arg };
  }
  return { interval, mode };
}

async function handleGuildStatsRequest(rawMessage, bot) {
  const parsed = parseGuildMessage(rawMessage);
  if (!parsed) return false;
  const match = parsed.message.match(/^\.(bedwars|practice)(?:\s+|$)(.*)$/i);
  if (!match) return false;

  const kind = match[1].toLowerCase();
  const args = match[2].trim().split(/\s+/).filter(Boolean);
  const ign = args.shift();
  if (!ign || !/^[A-Za-z0-9_]{1,16}$/.test(ign)) {
    // Keep the usage reply short: long guild-chat replies can be rejected by
    // server chat filters. Missing/invalid player names should never trigger an API request.
    const usage = kind === 'bedwars'
      ? 'Use: .bedwars playername [total/weekly/monthly/yearly] [all_modes/solo/doubles/triples/quads]'
      : 'Use: .practice playername [total/weekly/monthly/yearly]';
    minecraftReply(bot, usage);
    return true;
  }

  const options = parseOptionalStatsOptions(args, kind);
  if (options.error) {
    minecraftReply(bot, `Unknown option "${options.error}". Use intervals: total, weekly, monthly, yearly${kind === 'bedwars' ? '; modes: all_modes, solo, doubles, triples, quads' : ''}.`);
    return true;
  }

  try {
    if (kind === 'bedwars') {
      const data = await bedwarsStats.getStats(ign, options.interval, options.mode);
      const fkdr = data.finalDeaths > 0 ? (data.finalKills / data.finalDeaths).toFixed(2) : (data.finalKills > 0 ? Number(data.finalKills).toFixed(2) : '0.00');
      const wlr = data.losses > 0 ? (data.wins / data.losses).toFixed(2) : (data.wins > 0 ? Number(data.wins).toFixed(2) : '0.00');
      minecraftReply(bot, `${data.ign} | Lvl:${data.bedwarsLevel} | W:${fmt(data.wins)} | K:${fmt(data.kills)} | FK:${fmt(data.finalKills)} | FKDR:${fkdr} | WLR:${wlr} | HWS:${fmt(data.winstreak)}`);
    } else {
      const data = await getPracticeStats(ign, options.interval);
      minecraftReply(bot, `${data.ign} PRACTICE | W:${fmt(data.wins.value)} | K:${fmt(data.kills.value)} | L:${fmt(data.losses.value)} | WLR:${ratio(data.wins.value, data.losses.value)} | HWS:${fmt(data.winstreak.value)} | Hits:${fmt(data.hitsDealt.value)}/${fmt(data.hitsTaken.value)} | Void:${fmt(data.voidKills.value)} | Bow:${fmt(data.bowKills.value)}`);
    }
  } catch (error) {
    const response = /404/i.test(error.message)
      ? `Could not find stats for ${ign}.`
      : `Stats lookup failed for ${ign}: ${error.message}`;
    minecraftReply(bot, response);
  }
  return true;
}

// ===============================
// DISCORD HANDLERS
// ===============================

function setupPracticeStats(client) {
  client.on('interactionCreate', async interaction => {
    try {
      if (await handleCardInteraction(interaction)) return;
      if (!interaction.isChatInputCommand()) return;
      if (!['practice', 'leaderboard'].includes(interaction.commandName)) return;

      const accessRoleId = process.env.DISCORD_ACCESS_ROLE_ID || config.discord?.accessRoleId;
      if (!accessRoleId || !interaction.member?.roles?.cache?.has(accessRoleId)) {
        await interaction.reply({ content: '❌ You do not have permission to use this command.', ephemeral: true });
        return;
      }

      await interaction.deferReply();

      if (interaction.commandName === 'practice') {
        const state = {
          kind: 'practice',
          ownerId: interaction.user.id,
          ign: interaction.options.getString('player'),
          interval: interaction.options.getString('interval') || 'total'
        };
        const token = storeView(state);
        await interaction.editReply(await practicePayload(state, token));
        return;
      }

      const type = interaction.options.getString('type');
      const stat = interaction.options.getString('stat');
      const validStats = type === 'unrankedpractice' ? PRACTICE_STATS : BEDWARS_STATS;
      const state = {
        kind: 'leaderboard',
        ownerId: interaction.user.id,
        type,
        interval: interaction.options.getString('interval') || 'total',
        stat: validStats.some(x => x.value === stat) ? stat : 'Wins',
        mode: interaction.options.getString('mode') || 'ALL_MODES',
        offset: interaction.options.getInteger('offset') || 0,
        limit: interaction.options.getInteger('limit') || 10
      };
      if (state.type === 'unrankedpractice') state.mode = 'ALL_MODES';
      const token = storeView(state);
      await interaction.editReply(await leaderboardPayload(state, token));
    } catch (error) {
      console.error('[Practice/Leaderboard] Command failed:', error);
      const response = `❌ ${error.message || 'Could not load stats.'}`;
      if (interaction.deferred || interaction.replied) {
        await interaction.editReply({ content: response, files: [], attachments: [], components: [] }).catch(() => {});
      } else {
        await interaction.reply({ content: response, ephemeral: true }).catch(() => {});
      }
    }
  });
}

module.exports = {
  setupPracticeStats,
  commands: [practiceCommand, leaderboardCommand],
  getPracticeStats,
  getGlobalLeaderboard,
  handleGuildStatsRequest
};
