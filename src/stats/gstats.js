const {
  REST,
  Routes,
  SlashCommandBuilder,
  EmbedBuilder
} = require('discord.js');

require('dotenv').config();

const API = 'https://stats.pika-network.net/api';

const command = new SlashCommandBuilder()
  .setName('guildtop')
  .setDescription('Show guild leaderboard')
  .addStringOption(o =>
    o.setName('type')
      .setDescription('Gamemode')
      .setRequired(true)
      .addChoices(
        { name: 'Bedwars', value: 'bedwars' }
      ))
  .addStringOption(o =>
    o.setName('interval')
      .setDescription('Stats interval')
      .setRequired(true)
      .addChoices(
        { name: 'Weekly', value: 'weekly' },
        { name: 'Monthly', value: 'monthly' },
        { name: 'Yearly', value: 'yearly' },
        { name: 'Total', value: 'total' }
      ))
  .addStringOption(o =>
    o.setName('stat')
      .setDescription('Leaderboard stat')
      .setRequired(true)
      .addChoices(
        { name: 'Wins', value: 'Wins' },
        { name: 'Kills', value: 'Kills' },
        { name: 'Final kills', value: 'Final kills' },
        { name: 'Beds destroyed', value: 'Beds destroyed' },
        { name: 'Games played', value: 'Games played' },
        { name: 'Highest winstreak', value: 'Highest winstreak reached' }
      ))
  .addStringOption(o =>
    o.setName('mode')
      .setDescription('Game mode')
      .setRequired(false)
      .addChoices(
        { name: 'All modes', value: 'ALL_MODES' },
        { name: 'Solo', value: 'SOLO' },
        { name: 'Doubles', value: 'DOUBLES' },
        { name: 'Triples', value: 'TRIPLES' },
        { name: 'Quads', value: 'QUADS' }
      ));

async function register(extraCommands = []) {
  const rest = new REST({ version: '10' })
    .setToken(process.env.DISCORD_TOKEN);

  const commands = [
    command.toJSON(),
    ...extraCommands
  ];

  const registered = await rest.put(
    Routes.applicationGuildCommands(
      process.env.CLIENT_ID,
      process.env.GUILD_ID
    ),
    { body: commands }
  );

  console.log('✅ Slash commands registered:');

  registered.forEach(cmd => {
    console.log(`- /${cmd.name}`);
  });
}

async function fetchAPI(url) {
  const apiKey = process.env.PIKA_API_KEY?.trim();
  if (!apiKey) throw new Error('PIKA_API_KEY is missing from .env');

  const res = await fetch(url, {
    headers: {
      'X-Api-Key': apiKey,
      'User-Agent': 'ObsidianBot/1.0'
    }
  });

  if (res.status === 429) {
    await new Promise(r => setTimeout(r, 3000));
    return fetchAPI(url);
  }

  if (!res.ok) {
    throw new Error(`API Error: ${res.status}`);
  }

  return res.json();
}

async function getGuild(ign) {
  const profile = await fetchAPI(
    `${API}/profile/${encodeURIComponent(ign)}`
  );

  if (!profile.clan) {
    throw new Error('Guild not found.');
  }

  const members = profile.clan.members.map(
    m => m.user.username
  );

  if (profile.clan.owner?.username) {
    members.push(profile.clan.owner.username);
  }

  return {
    name: profile.clan.name,
    tag: profile.clan.tag,
    members: [...new Set(members)]
  };
}

async function getStats(ign, type, interval, mode, stat) {
  const url = new URL(
    `${API}/profile/${encodeURIComponent(ign)}/leaderboard`
  );

  url.searchParams.set('type', type);
  url.searchParams.set('interval', interval);
  url.searchParams.set('mode', mode);

  const data = await fetchAPI(url.toString());

  const entry = data[stat]?.entries?.find(
    e => e.id.toLowerCase() === ign.toLowerCase()
  ) || data[stat]?.entries?.[0];

  if (!entry) return null;

  return {
    ign,
    value: Number(entry.value)
  };
}

function setupGuildStats(client) {
  client.on('interactionCreate', async interaction => {
    if (!interaction.isChatInputCommand()) return;
    if (interaction.commandName !== 'guildtop') return;


    await interaction.deferReply();

    try {
      // Guild owner is loaded from .env
      const owner = process.env.GUILD_OWNER;

      if (!owner) {
        return interaction.editReply(
          '❌ GUILD_OWNER is missing from .env'
        );
      }

      const type = interaction.options.getString('type');
      const interval = interaction.options.getString('interval');
      const stat = interaction.options.getString('stat');
      const mode =
        interaction.options.getString('mode') || 'ALL_MODES';

      const guild = await getGuild(owner);

      const results = await Promise.all(
        guild.members.map(async ign => {
          try {
            return await getStats(
              ign,
              type,
              interval,
              mode,
              stat
            );
          } catch {
            return null;
          }
        })
      );

      // All members, sorted by selected stat
      const players = results
        .filter(p => p && Number.isFinite(p.value))
        .sort((a, b) => b.value - a.value);

      // Clean unsupported special characters
      const cleanText = text =>
        String(text || '')
          .replace(/§[0-9a-fk-or]/gi, '')
          .replace(/[^\x20-\x7E]/g, '')
          .trim();

      const guildName = cleanText(guild.name) || 'Guild';
      const guildTag = cleanText(guild.tag);

      // Dark code-block leaderboard
      const lines = players.map((p, i) => {
        const rank = String(i + 1).padStart(2, '0');
        const name = cleanText(p.ign);

        return `${rank}. ${name} — ${p.value.toLocaleString()}`;
      });

      // Discord embed description limit is 4096 characters
      const pages = [];
      let currentPage = '';

      for (const line of lines) {
        const formattedLine = line;

        if ((currentPage + '\n' + formattedLine).length > 3900) {
          pages.push(currentPage);
          currentPage = formattedLine;
        } else {
          currentPage += (currentPage ? '\n' : '') + formattedLine;
        }
      }

      if (currentPage) {
        pages.push(currentPage);
      }

      if (!pages.length) {
        pages.push('No stats found.');
      }

      const embeds = pages.map((page, index) =>
        new EmbedBuilder()
          .setColor(0x252538)
          .setTitle(
            `🏆 ${guildName} | BEDWARS LEADERBOARD` +
            (pages.length > 1 ? ` (${index + 1}/${pages.length})` : '')
          )
          .setDescription(
            `\`\`\`text\n${page}\n\`\`\``
          )
          .addFields(
            {
              name: '🏆 Gamemode',
              value: 'BEDWARS',
              inline: true
            },
            {
              name: '📊 Stat',
              value: stat,
              inline: true
            },
            {
              name: '📅 Interval',
              value: interval.toUpperCase(),
              inline: true
            },
            {
              name: '👥 Members',
              value: `${guild.members.length}`,
              inline: true
            },
            {
              name: '✅ Ranked',
              value: `${players.length}/${guild.members.length}`,
              inline: true
            }
          )
          .setFooter({
            text: `${guildTag ? `${guildTag} | ` : ''}PikaNetwork API`
          })
          .setTimestamp()
      );

      // Discord allows up to 10 embeds per message
      for (let i = 0; i < embeds.length; i += 10) {
        await interaction.followUp({
          embeds: embeds.slice(i, i + 10)
        });
      }

      if (embeds.length > 10) {
        await interaction.editReply(
          `✅ Displayed all ${players.length} members across ${embeds.length} embeds.`
        );
      } else {
        await interaction.editReply({
          embeds: embeds.slice(0, 10)
        });
      }

    } catch (err) {
      console.error('GuildTop error:', err);

      await interaction.editReply(
        `Error: ${err.message}`
      );
    }
  });

  console.log('GuildTop handler loaded!');
}

module.exports = {
  setupGuildStats,
  register,
  command
};