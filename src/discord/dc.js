const {
  Client,
  GatewayIntentBits,
  EmbedBuilder,
  ActivityType
} = require('discord.js');

const gstats = require('../stats/gstats');
const stats = require('../stats/stats');
const practiceStats = require('../stats/practice');
const strange = require('./strange');
const slash = require('../slash');
const logs = require('./logs');
const welcome = require('./welcome');
const guildban = require('../features/guildban');

let client;
let ownsClient = false;
let callbacks = {};

// ======================================================
// GUILD MEMBER API MONITOR
// ======================================================

const GUILD_MEMBER_CHECK_INTERVAL =
  Number(process.env.GUILD_MEMBER_CHECK_INTERVAL) || 60000;

let guildMemberCheckTimer = null;
let cachedGuildMembers = null;

// ======================================================
// RANDOM PASTEL COLOR
// ======================================================

function randomPastelColor() {
  const r = Math.floor(Math.random() * 76) + 180;
  const g = Math.floor(Math.random() * 76) + 180;
  const b = Math.floor(Math.random() * 76) + 180;

  return (r << 16) | (g << 8) | b;
}

// ======================================================
// PARSE MINECRAFT GUILD MESSAGE
// ======================================================

function parseMinecraftMessage(rawMessage) {
  let text = String(rawMessage)
    .replace(/§x(?:§[0-9a-f]){6}/gi, '')
    .replace(/§[0-9a-fk-or]/gi, '');

  text = text.replace(/^\[SERVER\]\s*/, '');
  text = text.replace(/^Guilds\s*▏\s*/, '');

  const separator = text.indexOf(':');

  if (separator === -1) return null;

  let username = text.slice(0, separator).trim();
  const message = text.slice(separator + 1).trim();

  username = username
    .replace(/^(?:<[^>]+>|\[[^\]]+\])\s*/g, '')
    .trim();

  if (!username || !message) return null;

  return {
    username,
    message
  };
}

// ======================================================
// PIKA GUILD API
// ======================================================

function getGuildApiUrl() {
  const owner = process.env.GUILD_OWNER?.trim();

  if (!owner) return null;

  return `https://stats.pika-network.net/api/profile/${encodeURIComponent(
    owner
  )}`;
}

async function fetchGuildData() {
  const url = getGuildApiUrl();

  if (!url) {
    console.log('❌ GUILD_OWNER is missing from .env');
    return null;
  }

  try {
    const apiKey = process.env.PIKA_API_KEY?.trim();
    if (!apiKey) {
      console.error('❌ PIKA_API_KEY is missing from .env');
      return null;
    }

    const response = await fetch(url, {
      headers: {
        'X-Api-Key': apiKey,
        'User-Agent': 'ObsidianBot/1.0'
      }
    });

    if (!response.ok) {
      console.error(
        `❌ Pika API returned HTTP ${response.status}`
      );

      return null;
    }

    const data = await response.json();

    if (
      !data ||
      !data.clan ||
      !Array.isArray(data.clan.members)
    ) {
      console.error(
        '❌ Pika API returned invalid guild/member data.'
      );

      return null;
    }

    return {
      guildName:
        data.clan.name ||
        data.clan.tag ||
        'Unknown Guild',

      guildTag:
        data.clan.tag || '',

      owner:
        data.clan.owner?.username ||
        process.env.GUILD_OWNER,

      members: data.clan.members
    };
  } catch (error) {
    console.error(
      '❌ Failed to fetch Pika guild API:',
      error.message
    );

    return null;
  }
}

// ======================================================
// SEND GUILD MEMBER JOIN / LEAVE LOG
// ======================================================

async function sendGuildMemberLog(
  guildName,
  username,
  joined,
  previousCount,
  currentCount,
  joinDate = null
) {
  if (!client || !client.isReady()) return;

  const channelId =
    process.env.JOIN_LEAVE_CHANNEL_ID;

  if (!channelId) {
    console.log(
      '❌ Missing JOIN_LEAVE_CHANNEL_ID in .env'
    );

    return;
  }

  try {
    const channel =
      await client.channels.fetch(channelId);

    if (!channel || !channel.isTextBased()) {
      console.log(
        '❌ Join/leave channel was not found.'
      );

      return;
    }

    // Use the actual Pika join date when available.
    // For leaves, use the time the API detected the leave.
    let eventTimestamp =
      Math.floor(Date.now() / 1000);


if (joined && joinDate) {
  let dateString = String(joinDate).trim();

  // Treat timezone-less API dates as UTC.
  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(dateString);

  if (!hasTimezone) {
    dateString += 'Z';
  }

  const parsedDate = new Date(dateString).getTime();
  const now = Date.now();

  if (
    Number.isFinite(parsedDate) &&
    parsedDate <= now
  ) {
    eventTimestamp = Math.floor(parsedDate / 1000);
  }
}


    const profileURL =
      `https://stats.pika-network.net/player/${encodeURIComponent(
        username
      )}`;

    const headURL =
      `https://mc-heads.net/avatar/${encodeURIComponent(
        username
      )}?format=webp&width=128&height=128`;

    const embed = new EmbedBuilder()
      .setColor(
        joined
          ? 0x57F287
          : 0xED4245
      )

      .setAuthor({
        name:
          `${guildName} Guild Logs | PikaNetwork`
      })

      .setTitle(
        `${joined ? '🟢' : '🔴'} ${username} ${
          joined
            ? 'joined the guild!'
            : 'left the guild.'
        }`
      )

      .setURL(profileURL)

      .setThumbnail(headURL)

      .addFields({
        name:
          joined
            ? '📅 Joined:'
            : '📅 Left:',

        value:
          `<t:${eventTimestamp}:R> <t:${eventTimestamp}:f>`,

        inline: false
      });

    const memberChange =
      joined
        ? '+1'
        : '-1';

    embed.addFields({
      name:
        `👥 Guild Members ${memberChange}`,

      value:
        Number.isFinite(previousCount) &&
        Number.isFinite(currentCount)
          ? `\`${previousCount} → ${currentCount}\``
          : '`Unknown`',

      inline: false
    });

    await channel.send({
      embeds: [embed],

      allowedMentions: {
        parse: []
      }
    });

    console.log(
      `📢 Guild member ${
        joined
          ? 'joined'
          : 'left'
      }: ${username}`
    );
  } catch (error) {
    console.error(
      '❌ Guild member log error:',
      error.message
    );
  }
}

// ======================================================
// CHECK GUILD MEMBERS THROUGH PIKA API
// ======================================================

async function checkGuildMembers() {
  const guildData =
    await fetchGuildData();

  // NEVER replace cache with an empty list
  // if the API fails.
  if (!guildData) return;

  const {
    guildName,
    members
  } = guildData;

  const currentMembers =
    new Map();

  for (const member of members) {
    const username =
      member?.user?.username;

    if (!username) continue;

    currentMembers.set(
      username.toLowerCase(),
      {
        username,
        joinDate:
          member.joinDate || null
      }
    );
  }

  // First successful API request:
  // initialize cache only.
  if (!cachedGuildMembers) {
    cachedGuildMembers =
      currentMembers;

    console.log(
      `📋 ${guildName} member cache initialized: ${currentMembers.size} members`
    );

    return;
  }

  const previousCount =
    cachedGuildMembers.size;

  const currentCount =
    currentMembers.size;

  // ==================================================
  // NEW MEMBERS
  // ==================================================

  for (const [
    key,
    member
  ] of currentMembers) {
    if (!cachedGuildMembers.has(key)) {
      await sendGuildMemberLog(
        guildName,
        member.username,
        true,
        previousCount,
        currentCount,
        member.joinDate
      );
    }
  }

  // ==================================================
  // MEMBERS WHO LEFT
  // ==================================================

  for (const [
    key,
    member
  ] of cachedGuildMembers) {
    if (!currentMembers.has(key)) {
      await sendGuildMemberLog(
        guildName,
        member.username,
        false,
        previousCount,
        currentCount,
        null
      );
    }
  }

  // Update cache only after successful comparison.
  cachedGuildMembers =
    currentMembers;
}

// ======================================================
// START GUILD MEMBER MONITOR
// ======================================================

async function startGuildMemberMonitor() {
  if (!process.env.GUILD_OWNER) {
    console.log(
      '⚠️ Guild member monitor disabled: GUILD_OWNER is missing.'
    );

    return;
  }

  if (!process.env.JOIN_LEAVE_CHANNEL_ID) {
    console.log(
      '⚠️ Guild member monitor disabled: JOIN_LEAVE_CHANNEL_ID is missing.'
    );

    return;
  }

  console.log(
    `🔎 Guild member monitor started for ${process.env.GUILD_OWNER}`
  );

  console.log(
    `⏱️ Guild member check interval: ${GUILD_MEMBER_CHECK_INTERVAL}ms`
  );

  await checkGuildMembers();

  if (guildMemberCheckTimer) {
    clearInterval(
      guildMemberCheckTimer
    );
  }

  guildMemberCheckTimer =
    setInterval(
      checkGuildMembers,
      GUILD_MEMBER_CHECK_INTERVAL
    );
}

// ======================================================
// START DISCORD
// ======================================================

function start(options) {
  callbacks = options;

  if (
    process.env.DISCORD_ENABLED !== 'true'
  ) {
    console.log(
      'Discord integration disabled.'
    );

    return;
  }

  if (!process.env.DISCORD_TOKEN) {
    console.log(
      'Missing Discord token.'
    );

    return;
  }

  ownsClient = !options.client;
  client = options.client || new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildModeration,
      GatewayIntentBits.GuildVoiceStates,
      GatewayIntentBits.GuildMessageReactions,
      GatewayIntentBits.GuildInvites
    ]
  });

  // ==================================================
  // MINECRAFT COMMAND BRIDGE
  // ==================================================

  client.sendMinecraftCommand =
    command =>
      callbacks.sendCommand(command);

  client.guildCommandContext = {
    getBot: () =>
      callbacks.getBot?.(),

    isLoggedIn: () =>
      callbacks.isLoggedIn?.(),

    sendCommand: command =>
      callbacks.sendCommand(command)
  };

  // ==================================================
  // MODULE SETUP
  // ==================================================

  gstats.setupGuildStats(client);
  stats.setupStats(client);
  practiceStats.setupPracticeStats(client);

  // Prefix/slash routing is centralized in src/events so commands are not handled twice.

  logs.setupLogs(client);
  welcome.setupWelcome(client);

  // ==================================================
  // DISCORD READY
  // ==================================================

  client.once(
    'ready',
    async () => {
      console.log(
        `✅ Discord connected as ${client.user.tag}`
      );

      client.user.setPresence({
        activities: [
          {
            name:
              'Made with ❤️ by NotThatLonely',

            type:
              ActivityType.Custom
          }
        ],

        status: 'online'
      });

      console.log(
        '💖 Custom status set!'
      );

      // Register slash commands.
      slash
        .registerSlashCommands(client)
        .then(() => {
          console.log(
            '✅ All slash commands registered!'
          );
        })
        .catch(err => {
          console.error(
            'Slash command registration error:',
            err
          );
        });

      // Start Pika API guild monitor.
      await startGuildMemberMonitor();
    }
  );

  // ==================================================
  // DISCORD MESSAGE CREATE
  // ==================================================

  client.on(
    'messageCreate',
    async message => {
      if (message.author.bot) return;
      // The shared preflight is created by src/events/messageCreate before this
      // legacy listener runs. Await it to stop moderation-removed messages from
      // also executing privileged !g or chat-bridge actions.
      if (message.__legacyPreflight) {
        const moderated = await message.__legacyPreflight.catch(() => false);
        if (moderated || message.deleted) return;
      }

      // =================================================
      // GUILD CHAT BRIDGE
      // =================================================

      if (
        process.env.GUILD_CHAT_BRIDGE === 'true' &&
        message.channelId ===
          process.env.GUILD_CHAT_BRIDGE_CHANNEL_ID
      ) {
        const content =
          message.content.trim();

        const username =
          message.member?.displayName ||
          message.author.username;

        if (!content) return;

        const safeMessage =
          content
            .replace(/[\r\n]/g, ' ')
            .slice(0, 180);

        if (
          !callbacks.sendCommand(
            `/g c [${username}: ${safeMessage}]`
          )
        ) {
          return message.reply(
            '❌ Minecraft bot is not ready.'
          );
        }

        return;
      }

      // =================================================
      // COMMAND CHANNEL
      // =================================================

      const commandChannelId =
        process.env.DISCORD_COMMAND_CHANNEL_ID;

      const isGuildCommand =
        /^!g\s+(invite|kick)\b/i.test(
          message.content.trim()
        );

      if (
        commandChannelId &&
        message.channel.id !== commandChannelId &&
        !isGuildCommand
      ) {
        return;
      }

      // =================================================
      // ACCESS ROLE
      // =================================================

      const accessRoleId =
        process.env.DISCORD_ACCESS_ROLE_ID;

      if (
        !accessRoleId ||
        !message.member ||
        !message.member.roles.cache.has(
          accessRoleId
        )
      ) {
        return;
      }

      const content =
        message.content.trim();

      // =================================================
      // !g COMMANDS
      // =================================================

      if (
        content
          .toLowerCase()
          .startsWith('!g ')
      ) {
        const args =
          content.split(/\s+/);

        const action =
          args[1]?.toLowerCase();

        const username =
          args[2];

        const guildRoleId =
          process.env.GUILD_COMMAND_ROLE_ID;

        if (
          !guildRoleId ||
          !message.member.roles.cache.has(
            guildRoleId
          )
        ) {
          return message.reply(
            '❌ You do not have permission to use guild commands.'
          );
        }

        if (
          !['invite', 'kick'].includes(
            action
          ) ||
          !username
        ) {
          return message.reply(
            '❌ Usage: !g invite Username or !g kick Username'
          );
        }

        if (
          !/^[A-Za-z0-9_]{1,16}$/.test(
            username
          )
        ) {
          return message.reply(
            '❌ Invalid Minecraft username.'
          );
        }

        if (action === 'invite' && guildban.find(username)) {
          return message.reply(`❌ **${username}** is guild-banned.`);
        }

        const command =
          `/g ${action} ${username}`;

        if (
          !callbacks.sendCommand(
            command
          )
        ) {
          return message.reply(
            '❌ Minecraft bot is not ready.'
          );
        }

        return message.reply(
          `✅ Sent \`${command}\` to Minecraft.`
        );
      }

      // =================================================
      // !helpmc
      // =================================================

      if (
        content === '!helpmc'
      ) {
        return message.reply(
          [
            '**Minecraft Bot Commands**',
            '!helpmc — Show commands',
            '!status — Check bot status',
            '!say <message> — Send Minecraft chat',
            '!cmd <command> — Execute Minecraft command'
          ].join('\n')
        );
      }

      // =================================================
      // !status
      // =================================================

      if (
        content === '!status'
      ) {
        const status =
          callbacks.getStatus();

        const embed =
          new EmbedBuilder()
            .setColor(
              randomPastelColor()
            )

            .setTitle(
              '⛏ Minecraft Bot Status'
            )

            .addFields(
              {
                name:
                  'Connection',

                value:
                  status.online
                    ? '🟢 Online'
                    : '🔴 Offline',

                inline: true
              },

              {
                name:
                  'Logged In',

                value:
                  status.loggedIn
                    ? 'Yes'
                    : 'No',

                inline: true
              },

              {
                name:
                  'Username',

                value:
                  status.username ||
                  'Unknown',

                inline: true
              },

              {
                name:
                  'Auto Reconnect',

                value:
                  process.env.AUTO_RECONNECT ===
                  'true'
                    ? 'Enabled'
                    : 'Disabled',

                inline: true
              },

              {
                name:
                  'Reconnect Delay',

                value:
                  `${process.env.RECONNECT_DELAY || 5000}ms`,

                inline: true
              },

              {
                name:
                  'Chat Debug',

                value:
                  process.env.DEBUG_CHAT ===
                  'true'
                    ? 'ON'
                    : 'OFF',

                inline: true
              }
            )

            .setTimestamp();

        return message.reply({
          embeds: [embed]
        });
      }

      // =================================================
      // !say
      // =================================================

      if (
        content.startsWith('!say ')
      ) {
        const text =
          content
            .slice(5)
            .trim();

        if (!text) return;

        if (
          !callbacks.sendChat(text)
        ) {
          return message.reply(
            '❌ Minecraft bot is not ready.'
          );
        }

        return message.reply(
          '💬 Message sent to Minecraft.'
        );
      }

      // =================================================
      // !cmd
      // =================================================

      if (
        content.startsWith('!cmd ')
      ) {
        const command =
          content
            .slice(5)
            .trim();

        if (!command) return;

        if (
          !callbacks.sendCommand(
            command
          )
        ) {
          return message.reply(
            '❌ Minecraft bot is not ready.'
          );
        }

        return message.reply(
          '➡️ Command sent to Minecraft.'
        );
      }
    }
  );

  if (ownsClient) {
    client.login(process.env.DISCORD_TOKEN).catch(error => console.error('Discord login failed:', error.message));
  }
}

// Recognize .bedwars / .practice requests from Minecraft guild chat. These are
// answered in-game and must not be echoed as ordinary guild-chat embeds.
async function handleGuildStatsRequest(rawMessage, bot) {
  return require('../minecraft/chatcommands').handle(rawMessage, bot || callbacks.getBot?.(), { client });
}

// ======================================================
// SEND MINECRAFT GUILD CHAT TO DISCORD
// ======================================================

async function sendGuildMessage(
  rawMessage
) {
  if (!client || !client.isReady())
    return;

  const channelId =
    process.env.DISCORD_GUILD_CHANNEL_ID;

  if (!channelId) return;

  const parsed =
    parseMinecraftMessage(
      rawMessage
    );

  if (!parsed) {
    console.log(
      'Could not parse guild message:',
      rawMessage
    );

    return;
  }

  const {
    username,
    message
  } = parsed;

  const avatarURL =
    `https://mc-heads.net/avatar/${encodeURIComponent(
      username
    )}/64`;

  const embed =
    new EmbedBuilder()
      .setColor(
        randomPastelColor()
      )

      .setAuthor({
        name: username,
        iconURL: avatarURL
      })

      .setDescription(message);

  try {
    const channel =
      await client.channels.fetch(
        channelId
      );

    if (
      channel &&
      channel.isTextBased()
    ) {
      await channel.send({
        embeds: [embed],

        allowedMentions: {
          parse: []
        }
      });
    }
  } catch (err) {
    console.error(
      'Discord embed error:',
      err.message
    );
  }
}

// ======================================================
// GUILD BANK DEPOSIT
// ======================================================

async function sendGuildDeposit(
  rawMessage
) {
  if (!client || !client.isReady())
    return;

  const channelId =
    process.env.DISCORD_GUILD_BANK_CHANNEL_ID;

  if (!channelId) return;

  const text =
    String(rawMessage);

  const match =
    text.match(
      /Guilds\s*▏\s*(?:<[^>]+>\s*)?(?:\[[^\]]+\]\s*)?([A-Za-z0-9_]{1,16})\s+deposited\s+([\d,]+)\s*⛃\s+Guild Coins in the Guild Bank\./i
    );

  if (!match) return;

  const username =
    match[1];

  const amount =
    Number(
      match[2].replace(/,/g, '')
    );

  if (!Number.isFinite(amount))
    return;

  const avatarURL =
    `https://mc-heads.net/avatar/${encodeURIComponent(
      username
    )}/64`;

  const embed =
    new EmbedBuilder()
      .setColor(0x57F287)

      .setTitle(
        '💰 Guild Bank'
      )

      .setAuthor({
        name: username,
        iconURL: avatarURL
      })

      .setDescription(
        `**+${amount.toLocaleString(
          'en-US'
        )} Coins**`
      );

  try {
    const channel =
      await client.channels.fetch(
        channelId
      );

    if (
      channel &&
      channel.isTextBased()
    ) {
      await channel.send({
        embeds: [embed],

        allowedMentions: {
          parse: []
        }
      });
    }
  } catch (err) {
    console.error(
      'Guild Bank notification error:',
      err.message
    );
  }
}

// ======================================================
// GUILD LEVEL UP
// ======================================================

async function sendGuildLevelUp(
  rawMessage
) {
  if (!client || !client.isReady())
    return;

  const channelId =
    process.env.DISCORD_GUILD_LEVEL_CHANNEL_ID;

  if (!channelId) return;

  const text =
    String(rawMessage);

  // ==================================================
  // DETECT LEVEL
  // ==================================================

  const levelMatch =
    text.match(
      /Congratulations!\s*Your guild leveled up to level\s+(\d+)/i
    );

  if (!levelMatch) return;

  const newLevel =
    Number(levelMatch[1]);

  const previousLevel =
    newLevel - 1;

  // ==================================================
  // KEEP REWARD PARSING
  // BUT DO NOT DISPLAY REWARDS
  // ==================================================

  const rewardsMatch =
    text.match(
      /Unlocked rewards:\s*([\s\S]*)/i
    );

  let rewards = [];

  if (rewardsMatch) {
    rewards =
      rewardsMatch[1]
        .split(/\r?\n/)
        .map(line =>
          line
            .replace(
              /§[0-9a-fk-or]/gi,
              ''
            )
            .trim()
        )
        .map(line =>
          line
            .replace(
              /^[|▏]+\s*/,
              ''
            )
            .trim()
        )
        .filter(
          line =>
            line.length > 0
        );
  }

  // Keep variable available for future
  // reward-related features.
  void rewards;

  // ==================================================
  // GET CURRENT GUILD INFORMATION
  // ==================================================

  let guildName =
    'Unknown Guild';

  let guildOwner =
    process.env.GUILD_OWNER?.trim() ||
    'Unknown';

  try {
    const guildData =
      await fetchGuildData();

    if (guildData) {
      guildName =
        guildData.guildName ||
        guildName;

      guildOwner =
        guildData.owner ||
        guildOwner;
    }
  } catch (error) {
    console.error(
      '⚠️ Could not fetch guild information for level-up:',
      error.message
    );
  }

  // ==================================================
  // PROFILE / HEAD
  // ==================================================

  const profileURL =
    `https://stats.pika-network.net/player/${encodeURIComponent(
      guildOwner
    )}`;

  const headURL =
    `https://mc-heads.net/avatar/${encodeURIComponent(
      guildOwner
    )}?format=webp&width=128&height=128`;

  // ==================================================
  // LEVEL-UP TIMESTAMP
  // ==================================================

  const timestamp =
    Math.floor(
      Date.now() / 1000
    );

  // ==================================================
  // LEVEL-UP EMBED
  // ==================================================

  const embed =
    new EmbedBuilder()
      .setColor(0xF0C75E)

      .setAuthor({
        name:
          `${guildName} Guild Logs | PikaNetwork`
      })

      .setTitle(
        `🎉 ${guildName} just leveled up!`
      )

      .setURL(profileURL)

      .setThumbnail(headURL)

      .addFields(
        {
          name:
            '📅 Level up at:',

          value:
            `<t:${timestamp}:R>\n<t:${timestamp}:F>`,

          inline: false
        },

        {
          name:
            '🎉 Guild Level',

          value:
            `\`${previousLevel} → ${newLevel}\``,

          inline: false
        }
      );

  try {
    const channel =
      await client.channels.fetch(
        channelId
      );

    if (
      channel &&
      channel.isTextBased()
    ) {
      await channel.send({
        embeds: [embed],

        allowedMentions: {
          parse: []
        }
      });
    }
  } catch (err) {
    console.error(
      'Guild Level Up notification error:',
      err.message
    );
  }
}

// ======================================================
// OPTIONAL PLAIN DISCORD MESSAGE
// ======================================================

async function sendToDiscord(
  message
) {
  if (!client || !client.isReady())
    return;

  const channelId =
    process.env.DISCORD_GUILD_CHANNEL_ID;

  if (!channelId) return;

  try {
    const channel =
      await client.channels.fetch(
        channelId
      );

    if (
      channel &&
      channel.isTextBased()
    ) {
      await channel.send({
        content: message,

        allowedMentions: {
          parse: []
        }
      });
    }
  } catch (err) {
    console.error(
      'Discord send error:',
      err.message
    );
  }
}

// ======================================================
// OLD JOIN / LEAVE COMPATIBILITY FUNCTION
// ======================================================
//
// Your current main.js may still call:
//
// discord.sendGuildMemberNotification(...)
//
// The actual join/leave system is now handled by
// the Pika API monitor above.
//
// This function intentionally does NOTHING so:
// 1. main.js does not crash
// 2. old Minecraft chat join/leave messages don't
//    create duplicate notifications
// 3. API monitoring remains the only join/leave system
// ======================================================

async function sendGuildMemberNotification() {
  return;
}

// ======================================================
// STOP
// ======================================================

function stop() {
  if (guildMemberCheckTimer) {
    clearInterval(
      guildMemberCheckTimer
    );

    guildMemberCheckTimer = null;
  }

  cachedGuildMembers = null;

  if (client && ownsClient) {
    client.destroy();
  }
}

// ======================================================
// EXPORTS
// ======================================================

module.exports = {
  start,
  sendToDiscord,
  sendGuildMessage,
  handleGuildStatsRequest,
  sendGuildDeposit,
  sendGuildLevelUp,

  // Compatibility export for old main.js.
  // Does not send old join/leave notifications.
  sendGuildMemberNotification,

  // New API-based function.
  sendGuildMemberLog,

  stop
};