const {
  REST,
  Routes,
  SlashCommandBuilder,
  AttachmentBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder
} = require('discord.js');

const { createCanvas, loadImage } = require('@napi-rs/canvas');
const path = require('path');
const crypto = require('crypto');
const config = require('../../config');

const activeBedwarsViews = new Map();

const API = 'https://stats.pika-network.net/api';

// ===============================
// SLASH COMMAND
// ===============================

const command = new SlashCommandBuilder()
  .setName('bedwars')
  .setDescription('Generate Bedwars stats image')
  .addStringOption(o =>
    o.setName('player')
      .setDescription('Minecraft IGN')
      .setRequired(true))
  .addStringOption(o =>
    o.setName('interval')
      .setDescription('Stats period (can also be changed on the card)')
      .setRequired(false)
      .addChoices(
        { name: 'Total', value: 'total' },
        { name: 'Weekly', value: 'weekly' },
        { name: 'Monthly', value: 'monthly' },
        { name: 'Yearly', value: 'yearly' }
      ))
  .addStringOption(o =>
    o.setName('mode')
      .setDescription('Bedwars mode (can also be changed on the card)')
      .setRequired(false)
      .addChoices(
        { name: 'All Modes', value: 'ALL_MODES' },
        { name: 'Solo', value: 'SOLO' },
        { name: 'Doubles', value: 'DOUBLES' },
        { name: 'Triples', value: 'TRIPLES' },
        { name: 'Quads', value: 'QUADS' }
      ));

// ===============================
// API
// ===============================

async function fetchAPI(url) {
  const apiKey = process.env.PIKA_API_KEY?.trim();
  if (!apiKey) throw new Error('PIKA_API_KEY is missing from .env');

  const res = await fetch(url, {
    headers: {
      'X-Api-Key': apiKey,
      'User-Agent': 'ObsidianBot/1.0'
    }
  });

  if (!res.ok) {
    throw new Error(`API Error: ${res.status}`);
  }

  return res.json();
}

async function getStats(ign, interval, mode) {
  const url = new URL(
    `${API}/profile/${encodeURIComponent(ign)}/leaderboard`
  );

  url.searchParams.set('type', 'bedwars');
  url.searchParams.set('interval', interval);
  url.searchParams.set('mode', mode);

  const [profile, stats] = await Promise.all([
    fetchAPI(`${API}/profile/${encodeURIComponent(ign)}`),
    fetchAPI(url.toString())
  ]);

  // Get stat value and global place
  const get = (...names) => {
    for (const name of names) {
      const entries = stats[name]?.entries;

      const entry = entries?.find(
        e => e.id?.toLowerCase() === ign.toLowerCase()
      ) || entries?.[0];

      if (entry) {
        return {
          value: Number(entry.value) || 0,
          place: Number(entry.place) || null
        };
      }
    }

    return {
      value: 0,
      place: null
    };
  };

  const wins = get('Wins');
  const losses = get('Losses');
  const kills = get('Kills');
  const deaths = get('Deaths');
  const finalKills = get('Final kills');
  const finalDeaths = get('Final deaths');
  const beds = get('Beds destroyed');
  const games = get('Games played');
  const winstreak = get('Highest winstreak reached');

  // Exact level from PikaNetwork profile API
  const bedwarsLevel = profile.rank?.level ?? '—';

  return {
    ign: profile.username || ign,
    profile,
    bedwarsLevel,

    wins: wins.value,
    winsPlace: wins.place,

    losses: losses.value,
    lossesPlace: losses.place,

    kills: kills.value,
    killsPlace: kills.place,

    deaths: deaths.value,
    deathsPlace: deaths.place,

    finalKills: finalKills.value,
    finalKillsPlace: finalKills.place,

    finalDeaths: finalDeaths.value,
    finalDeathsPlace: finalDeaths.place,

    beds: beds.value,
    bedsPlace: beds.place,

    games: games.value,
    gamesPlace: games.place,

    winstreak: winstreak.value,
    winstreakPlace: winstreak.place
  };
}

// ===============================
// HELPERS
// ===============================

const fmt = n => Number(n).toLocaleString('en-US');

const ratio = (a, b) =>
  b > 0 ? (a / b).toFixed(2) : (a > 0 ? a.toFixed(2) : '0.00');

function rounded(ctx, x, y, w, h, r, color) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = '#48406c';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

// ===============================
// RANDOM LOCAL BACKGROUND
// ===============================

let lastBackgroundIndex = -1;

async function drawRandomBackground(ctx, width, height) {
  let index;

  do {
    index = Math.floor(Math.random() * 5) + 1;
  } while (index === lastBackgroundIndex);

  lastBackgroundIndex = index;

  const imagePath = path.join(
    __dirname,
    '..', '..', 'assets',
    'bg',
    `${index}.jpg`
  );

  try {
    const background = await loadImage(imagePath);

    // Draw background with blur
    ctx.save();
    ctx.filter = 'blur(8px)';

    ctx.drawImage(
      background,
      -15,
      -15,
      width + 30,
      height + 30
    );

    ctx.restore();

    // Lighter overlay so scenery remains visible
    ctx.fillStyle = 'rgba(5, 5, 15, 0.28)';
    ctx.fillRect(0, 0, width, height);

    // Purple tint
    ctx.fillStyle = 'rgba(50, 20, 100, 0.10)';
    ctx.fillRect(0, 0, width, height);

    console.log(`🖼️ Background selected: ${index}.jpg`);

  } catch (err) {
    console.error('Background loading error:', err.message);

    ctx.fillStyle = '#101020';
    ctx.fillRect(0, 0, width, height);
  }
}

// ===============================
// TEXT HELPER
// ===============================

function drawText(
  ctx,
  text,
  x,
  y,
  size,
  color,
  weight = '600',
  align = 'center'
) {
  ctx.font = `${weight} ${size}px Arial`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.fillText(String(text), x, y);
}

// ===============================
// CARD GENERATOR
// ===============================

async function generateCard(d, interval, mode) {
  const canvas = createCanvas(1000, 570);
  const ctx = canvas.getContext('2d');

  // Random background from assets/bg
  await drawRandomBackground(ctx, 1000, 570);

  // Outer card - transparent
  rounded(
    ctx,
    8, 8, 984, 554, 22,
    'rgba(13, 13, 32, 0.30)'
  );

  // Header - transparent
  rounded(
    ctx,
    20, 20, 625, 70, 15,
    'rgba(23, 23, 41, 0.55)'
  );

  drawText(ctx, 'PIKANETWORK', 42, 47, 15, '#9b7bff', '700', 'left');
  drawText(ctx, d.ign, 42, 76, 29, '#f5d742', '700', 'left');

  // Stats with API global places
  const tiles = [
    ['Wins', fmt(d.wins), d.winsPlace, '#48e36d'],
    ['Losses', fmt(d.losses), d.lossesPlace, '#ff555d'],
    ['WLR', ratio(d.wins, d.losses), null, '#f5d742'],

    ['Kills', fmt(d.kills), d.killsPlace, '#48e36d'],
    ['Deaths', fmt(d.deaths), d.deathsPlace, '#ff555d'],
    ['KDR', ratio(d.kills, d.deaths), null, '#f5d742'],

    ['Final Kills', fmt(d.finalKills), d.finalKillsPlace, '#48e36d'],
    ['Final Deaths', fmt(d.finalDeaths), d.finalDeathsPlace, '#ff555d'],
    ['FKDR', ratio(d.finalKills, d.finalDeaths), null, '#f5d742'],

    ['Beds Broken', fmt(d.beds), d.bedsPlace, '#48e36d'],
    ['Games Played', fmt(d.games), d.gamesPlace, '#ff555d'],
    ['Winstreak', fmt(d.winstreak), d.winstreakPlace, '#f5d742']
  ];

  tiles.forEach((t, i) => {
    const x = 22 + (i % 3) * 208;
    const y = 108 + Math.floor(i / 3) * 108;

    // Transparent stat tile
    rounded(
      ctx,
      x, y, 194, 96, 13,
      'rgba(25, 26, 44, 0.55)'
    );

    drawText(ctx, t[0], x + 97, y + 26, 18, t[3], '700');
    drawText(ctx, t[1], x + 97, y + 60, 25, '#f4f3ff', '700');

    const placeText = t[2]
      ? `Global #${fmt(t[2])}`
      : 'No global place';

    drawText(ctx, placeText, x + 97, y + 81, 11, '#a9a8bd');
  });

  // Player information panel - transparent
  rounded(
    ctx,
    660, 20, 320, 530, 18,
    'rgba(23, 23, 41, 0.55)'
  );

  drawText(ctx, 'BEDWARS', 820, 52, 22, '#f5d742', '700');

  // Minecraft face avatar - original centered position
  try {
    const avatar = await loadImage(
      `https://mc-heads.net/avatar/${encodeURIComponent(d.ign)}/128`
    );

    ctx.save();

    ctx.beginPath();
    ctx.roundRect(748, 70, 144, 144, 18);
    ctx.clip();

    ctx.drawImage(
      avatar,
      748,
      70,
      144,
      144
    );

    ctx.restore();

  } catch {
    rounded(ctx, 752, 88, 136, 136, 20, '#292344');

    drawText(
      ctx,
      d.ign.slice(0, 2).toUpperCase(),
      820,
      169,
      48,
      '#f5d742'
    );
  }

  const profile = d.profile;
  const clan = profile.clan;

  const lastSeen = profile.lastSeen
    ? new Date(profile.lastSeen).toLocaleString()
    : 'Unknown';

  // Bedwars level - golden yellow, plain text
  drawText(
    ctx,
    `LEVEL ${d.bedwarsLevel}`,
    820,
    258,
    22,
    '#f5d742',
    '700'
  );

  // Information
  drawText(ctx, 'INFORMATION', 820, 298, 23, '#f4f3ff', '700');
  drawText(ctx, `Last seen: ${lastSeen}`, 820, 334, 14, '#bcb8d0');

  drawText(ctx, 'GUILD', 820, 387, 22, '#f4f3ff', '700');

  // Remove unsupported symbols and Minecraft formatting from guild name
  const guildName = (clan?.name || 'No Guild')
    .replace(/§[0-9a-fk-or]/gi, '')
    .replace(/[^\x20-\x7E]/g, '')
    .trim() || 'No Guild';

  drawText(
    ctx,
    guildName,
    820,
    417,
    19,
    '#f5d742',
    '700'
  );

  drawText(
    ctx,
    `Guild level: ${clan?.leveling?.level ?? '—'}`,
    820,
    447,
    16,
    '#d9d5ed'
  );

  drawText(ctx, `${interval} | ${mode}`, 820, 490, 14, '#a9a8bd');
  drawText(ctx, 'stats.pika-network.net', 820, 526, 13, '#8e83ad');

  return canvas.toBuffer('image/png');
}

// ===============================
// INTERACTIVE CARD MENUS
// ===============================

const CARD_INTERVALS = [
  { label: 'Total', value: 'total' },
  { label: 'Weekly', value: 'weekly' },
  { label: 'Monthly', value: 'monthly' },
  { label: 'Yearly', value: 'yearly' }
];
const CARD_MODES = [
  { label: 'All Modes', value: 'ALL_MODES' },
  { label: 'Solo', value: 'SOLO' },
  { label: 'Doubles', value: 'DOUBLES' },
  { label: 'Triples', value: 'TRIPLES' },
  { label: 'Quads', value: 'QUADS' }
];

function bedwarsComponents(token, state) {
  return [
    new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(`bwcard:${token}:interval`)
        .setPlaceholder(`Interval: ${state.interval}`)
        .addOptions(CARD_INTERVALS.map(option => ({
          label: option.label,
          value: option.value,
          default: option.value === state.interval
        })))
    ),
    new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(`bwcard:${token}:mode`)
        .setPlaceholder(`Mode: ${state.mode}`)
        .addOptions(CARD_MODES.map(option => ({
          label: option.label,
          value: option.value,
          default: option.value === state.mode
        })))
    )
  ];
}

function pruneBedwarsViews() {
  const now = Date.now();
  for (const [token, state] of activeBedwarsViews) {
    if (now - state.createdAt > 6 * 60 * 60 * 1000) activeBedwarsViews.delete(token);
  }
  while (activeBedwarsViews.size > 500) activeBedwarsViews.delete(activeBedwarsViews.keys().next().value);
}

async function handleBedwarsCardInteraction(interaction) {
  if (!interaction.isStringSelectMenu() || !interaction.customId.startsWith('bwcard:')) return false;
  const [, token, field] = interaction.customId.split(':');
  const state = activeBedwarsViews.get(token);
  if (!state) {
    await interaction.reply({ content: 'This Bedwars card has expired. Run /bedwars again.', ephemeral: true });
    return true;
  }
  if (interaction.user.id !== state.ownerId) {
    await interaction.reply({ content: 'Only the person who created this card can change its options.', ephemeral: true });
    return true;
  }

  const value = interaction.values[0];
  if (field === 'interval' && CARD_INTERVALS.some(x => x.value === value)) state.interval = value;
  if (field === 'mode' && CARD_MODES.some(x => x.value === value)) state.mode = value;

  try {
    await interaction.deferUpdate();
    const data = await getStats(state.ign, state.interval, state.mode);
    const image = await generateCard(data, state.interval, state.mode);
    await interaction.editReply({
      files: [new AttachmentBuilder(image, { name: `${state.ign}-bedwars.png` })],
      attachments: [],
      components: bedwarsComponents(token, state)
    });
  } catch (error) {
    console.error('Bedwars card update failed:', error);
    await interaction.followUp({ content: `❌ Could not update this card: ${error.message}`, ephemeral: true }).catch(() => {});
  }
  return true;
}

// ===============================
// DISCORD HANDLER
// ===============================

function setupStats(client) {
  client.on('interactionCreate', async interaction => {
    try {
      if (await handleBedwarsCardInteraction(interaction)) return;
      if (!interaction.isChatInputCommand()) return;
      if (interaction.commandName !== 'bedwars') return;

      const accessRoleId = process.env.DISCORD_ACCESS_ROLE_ID || config.discord?.accessRoleId;
      if (!accessRoleId || !interaction.member?.roles?.cache?.has(accessRoleId)) {
        await interaction.reply({ content: '❌ You do not have permission to use this command.', ephemeral: true });
        return;
      }

      await interaction.deferReply();

      const ign = interaction.options.getString('player');
      const interval = interaction.options.getString('interval') || 'total';
      const mode = interaction.options.getString('mode') || 'ALL_MODES';
      pruneBedwarsViews();
      const token = crypto.randomBytes(5).toString('hex');
      const state = { ownerId: interaction.user.id, ign, interval, mode, createdAt: Date.now() };
      activeBedwarsViews.set(token, state);

      const data = await getStats(ign, interval, mode);
      const image = await generateCard(data, interval, mode);
      const attachment = new AttachmentBuilder(image, { name: `${ign}-bedwars.png` });

      await interaction.editReply({
        files: [attachment],
        components: bedwarsComponents(token, state)
      });
    } catch (error) {
      console.error(error);
      const response = `Error: ${error.message}`;
      if (interaction.deferred || interaction.replied) {
        await interaction.editReply({ content: response, files: [], attachments: [], components: [] }).catch(() => {});
      } else {
        await interaction.reply({ content: response, ephemeral: true }).catch(() => {});
      }
    }
  });
}

// ===============================
// EXPORTS
// ===============================

module.exports = {
  setupStats,
  command,
  getStats
};