
'use strict';

require('dotenv').config();

// A confirmed /backup restore is applied before anything reads data/.
require('./src/utils/backup').applyPending();

const settings = require('./src/utils/settings');
settings.applyEnvironment();

const config = settings.getConfig();
const fs = require('node:fs');
const path = require('node:path');

const {
  Client,
  GatewayIntentBits,
  Partials,
  Collection,
  ActivityType
} = require('discord.js');

const { LegacyLocalAddons } = require('./src/discord/legacy-addons');
const { PanelLink } = require('./src/services/panelLink');
const minecraft = require('./src/services/minecraft');
const features = require('./src/features');


const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.GuildInvites,
    GatewayIntentBits.GuildModeration,
    GatewayIntentBits.GuildVoiceStates
  ],
  partials: [
    Partials.Message,
    Partials.Channel,
    Partials.Reaction,
    Partials.User
  ]
});

client.commands = new Collection();

let shuttingDown = false;

function loadCommands(dir) {
  if (!fs.existsSync(dir)) return;

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      loadCommands(fullPath);
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      try {
        const command = require(fullPath);

        if (command.name && typeof command.execute === 'function') {
          client.commands.set(command.name, command);
          console.log(`[Command Loaded] ${config.bot.prefix}${command.name}`);
        }
      } catch (error) {
        console.error(`[Command Load Error] ${fullPath}:`, error);
      }
    }
  }
}

function loadEvents() {
  const eventsPath = path.join(__dirname, 'src', 'events');

  if (!fs.existsSync(eventsPath)) return;

  for (const file of fs.readdirSync(eventsPath).filter(name => name.endsWith('.js'))) {
    try {
      const event = require(path.join(eventsPath, file));

      if (event.once) {
        client.once(event.name, (...args) => event.execute(...args));
      } else {
        client.on(event.name, (...args) => event.execute(client, ...args));
      }

      console.log(`[Event Loaded] ${event.name}`);
    } catch (error) {
      console.error(`[Event Load Error] ${file}:`, error);
    }
  }
}

const addonOptions = {
  dataDir: path.join(__dirname, 'data', 'legacy-addons'),
  adminRoleIds: config.bot.strangeAccessRoleId
    ? [config.bot.strangeAccessRoleId]
    : [],
  levelUpChannelId: config.addons.xp.levelUpChannelId || '',
  inviteLogsChannelId: config.addons.invites.logChannelId || '',
  trackInviteLeaves: config.addons.invites.trackLeaves !== false,
  xpCooldownSeconds: config.addons.xp.xpCooldownSeconds,
  xpMin: config.addons.xp.xpMin,
  xpMax: config.addons.xp.xpMax,
  timeoutMinutes: config.addons.autoMod.timeoutMinutes,
  spamMessageCount: config.addons.autoMod.spamMessageCount,
  spamWindowSeconds: config.addons.autoMod.spamWindowSeconds,
  rankRoles: config.addons.xp.rankRoles,
  rankRoleMode: config.addons.xp.rankRoleMode,
  xpEnabled: config.addons.xp.enabled,
  invitesEnabled: config.addons.invites.enabled,
  reactionRolesEnabled: config.addons.reactionRoles.enabled,
  funCommandsEnabled: config.addons.funCommands.enabled
};

const legacyAddons = new LegacyLocalAddons(client, addonOptions);
legacyAddons.applyRuntimeConfig(config);
client.legacyAddons = legacyAddons;


// Central Obsidian web panel connection (outbound WebSocket).
const panelLink = new PanelLink(client, { addons: legacyAddons });
client.panelLink = panelLink;

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

process.on('uncaughtException', error => {
  console.error('Uncaught Exception thrown:', error);
});

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;

  console.log(`[Shutdown] ${signal || 'Stopping'}...`);


  panelLink.stop();


  await legacyAddons.flush().catch(error => {
    console.warn('[XP] Final save failed:', error.message);
  });

  try {
    minecraft.stop();
  } catch (error) {
    console.warn('[Minecraft] Stop failed:', error.message);
  }

  try {
    client.destroy();
  } catch (_) {}
}

async function start() {
  if (!process.env.DISCORD_TOKEN ||
      process.env.DISCORD_TOKEN === 'your_bot_token_here') {
    throw new Error(
      'DISCORD_TOKEN is missing from .env. Copy .env.example to .env and enter your token.'
    );
  }

  // =====================================================
  // EXISTING BOT STARTUP
  // =====================================================

  loadCommands(path.join(__dirname, 'src', 'commands'));

  // AutoMod starts before prefix commands.
  await legacyAddons.start();

  // Apply documented settings after persistent feature state loads.
  legacyAddons.applyRuntimeConfig(settings.getConfig());

  loadEvents();

  features.start(client);

  // Attach Minecraft to the shared Discord client.
  minecraft.start(client);

  await client.login(process.env.DISCORD_TOKEN);

  panelLink.start();

  console.log('[Legacy] Unified Discord + Mineflayer startup complete.');
}

if (require.main === module) {
  process.once('SIGINT', () => {
    shutdown('SIGINT').finally(() => process.exit(0));
  });

  process.once('SIGTERM', () => {
    shutdown('SIGTERM').finally(() => process.exit(0));
  });

  start().catch(async error => {
    console.error('[Legacy Startup Error]', error.stack || error.message);

    await shutdown('Startup failed').catch(() => {});

    process.exit(1);
  });
}

module.exports = {
  client,
  legacyAddons,
  start,
  shutdown
};
