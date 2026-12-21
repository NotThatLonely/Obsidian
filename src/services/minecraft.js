require('dotenv').config();
const settings = require('../utils/settings');
settings.applyEnvironment();
const startupConfig = settings.getConfig();

const mineflayer = require('mineflayer');
const readline = require('readline');
const discord = require('../discord/dc');
const createGuildExtractor = require('../minecraft/guild');
const createGuildInfo = require('../minecraft/guildinfo');
const createGuildHistory = require('../minecraft/guildhistory');
const guildContribution = require('../minecraft/guildcontribution');

const HOST = startupConfig.minecraft.host;
const PORT = Number(startupConfig.minecraft.port || 25565);
const USERNAME = String(process.env.MC_USERNAME || startupConfig.minecraft.username || '').trim();
const PASSWORD = process.env.MC_LOGIN_PASSWORD || '';
const AUTO_RECONNECT = startupConfig.minecraft.autoReconnect === true;
const RECONNECT_DELAY = Number(startupConfig.minecraft.reconnectDelayMs || 5000);
const DEBUG_CHAT = startupConfig.minecraft.debugChat === true;
const LOBBY_CONFIG = startupConfig.minecraft.lobbySelector || {};
const link = require('../features/link');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

let bot;
let sharedClient;
let reconnectTimer;
let connectedAt = 0;
let quickDrops = 0;
let loggedIn = false;
let shuttingDown = false;
let started = false;
let lobbyRefreshTimer = null;
let lobbyCycleBusy = false;

async function runLobbySelectorCycle(reason = 'scheduled refresh') {
  if (lobbyCycleBusy || !LOBBY_CONFIG.enabled || !bot || !bot.entity || !loggedIn || shuttingDown) return;
  lobbyCycleBusy = true;
  const activeBot = bot;
  try {
    const serverCommand = String(startupConfig.minecraft.targetServerCommand || 'server bedwars').replace(/^\/+/, '');
    activeBot.chat(`/${serverCommand}`);
    await delay(Math.max(1000, Number(LOBBY_CONFIG.waitAfterServerMs || 5000)));
    if (bot !== activeBot || !activeBot.entity || shuttingDown) return;

    if (activeBot.currentWindow) {
      try { activeBot.closeWindow(activeBot.currentWindow); } catch (_) {}
      await delay(250);
    }
    const selectorCommand = String(LOBBY_CONFIG.command || 'lobbyselector').replace(/^\/+/, '');
    const slot = Math.max(0, Math.min(53, Number(LOBBY_CONFIG.slot ?? 10)));
    const waitForWindowMs = Math.max(1000, Number(LOBBY_CONFIG.waitForWindowMs || 12000));

    const windowPromise = new Promise(resolve => {
      let settled = false;
      const done = window => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        activeBot.removeListener('windowOpen', onOpen);
        resolve(window || null);
      };
      const onOpen = window => done(window);
      const timeout = setTimeout(() => done(null), waitForWindowMs);
      // Require a newly opened selector window; an unrelated stale chest must not be clicked.
      activeBot.on('windowOpen', onOpen);
    });

    activeBot.chat(`/${selectorCommand}`);
    let window = await windowPromise;
    if (bot !== activeBot || !activeBot.entity || shuttingDown) return;
    window = window || activeBot.currentWindow;
    if (!window) throw new Error(`No lobby selector window opened after /${selectorCommand}.`);
    const topSize = Number(window.inventoryStart ?? window.slots?.length ?? 0);
    if (topSize && slot >= topSize) throw new Error(`Configured slot ${slot} is outside the opened selector (${topSize} container slots).`);
    await activeBot.clickWindow(slot, 0, 0);
    await delay(Math.max(250, Number(LOBBY_CONFIG.afterClickMs || 1200)));
    if (bot === activeBot && activeBot.currentWindow) {
      try { activeBot.closeWindow(activeBot.currentWindow); } catch (_) {}
    }
    console.log(`🧭 Lobby selector cycle completed (${reason}); clicked slot ${slot} (item #${slot + 1}).`);
  } catch (error) {
    console.warn(`[Lobby selector] ${error.message}`);
    if (bot === activeBot && activeBot.currentWindow) {
      try { activeBot.closeWindow(activeBot.currentWindow); } catch (_) {}
    }
  } finally {
    lobbyCycleBusy = false;
  }
}

function scheduleLobbyRefresh() {
  clearInterval(lobbyRefreshTimer);
  lobbyRefreshTimer = null;
  if (!LOBBY_CONFIG.enabled) return;
  const minutes = Math.max(1, Number(LOBBY_CONFIG.refreshMinutes || 15));
  lobbyRefreshTimer = setInterval(() => {
    runLobbySelectorCycle(`every ${minutes} minutes`).catch(error => console.warn('[Lobby selector]', error.message));
  }, minutes * 60 * 1000);
  if (lobbyRefreshTimer.unref) lobbyRefreshTimer.unref();
}

function startBot() {
  if (!USERNAME) { console.error('❌ MC_USERNAME is not set. Put the bot\'s Minecraft name in .env (MC_USERNAME=...). Minecraft login skipped.'); return; }
  if (shuttingDown) return;
  clearInterval(lobbyRefreshTimer);
  lobbyRefreshTimer = null;
  lobbyCycleBusy = false;
  loggedIn = false;

  console.log('');
  console.log('================================');
  console.log('⛏ Starting Minecraft Bot');
  console.log(`🌐 Server: ${HOST}:${PORT}`);
  console.log(`👤 Username: ${USERNAME}`);
  console.log(`🐛 Chat Debug: ${DEBUG_CHAT ? 'ON' : 'OFF'}`);
  console.log(`🔄 Auto Reconnect: ${AUTO_RECONNECT ? 'ON' : 'OFF'}`);
  console.log('================================');

  bot = mineflayer.createBot({
    host: HOST,
    port: PORT,
    username: USERNAME,
    auth: process.env.MC_AUTH || 'offline',
    version: process.env.MC_VERSION || false
  });

  bot.guildExtractor = createGuildExtractor(bot);
  bot.guildInfo = createGuildInfo(bot);
  bot.guildHistory = createGuildHistory(bot);
  bot.guildContribution = guildContribution;

  bot.once('spawn', () => {
    connectedAt = Date.now();
    console.log('✅ Minecraft bot joined!');

    const finishLogin = async () => {
      if (!bot || !bot.entity || shuttingDown) return;
      loggedIn = true;
      console.log('✅ Minecraft login sequence completed.');
      await runLobbySelectorCycle('login');
      scheduleLobbyRefresh();
      console.log('Type !help for commands');
    };

    if (PASSWORD) {
      const loginCommand = String(startupConfig.minecraft.loginCommand || 'login').replace(/^\/+/, '');
      console.log('🔐 Sending login command...');
      setTimeout(() => {
        if (!bot || !bot.entity || shuttingDown) return;
        bot.chat(`/${loginCommand} ${PASSWORD}`);
        console.log('🔑 Login command sent.');
        setTimeout(() => finishLogin().catch(error => console.error('[Minecraft login]', error.message)), 3000);
      }, 2000);
    } else {
      finishLogin().catch(error => console.error('[Minecraft login]', error.message));
    }
  });

  // ======================================================
  // MINECRAFT SERVER MESSAGES
  // ======================================================

  bot.on('message', async (jsonMsg) => {
    const message = jsonMsg.toString();

    // Console debug
    if (DEBUG_CHAT) {
      console.log(`[SERVER] ${message}`);
    }

    // Account link codes arrive as private messages.
    if (sharedClient && !message.includes('Guilds ▏')) {
      link.onMinecraftMessage(sharedClient, message).catch(error => console.warn('[Link]', error.message));
    }

    // Forward guild messages to Discord embeds
    if (message.includes('Guilds ▏')) {
      const cleanMessage = message.replace(
        /§[0-9a-fk-or]/gi,
        ''
      );

      // Ignore messages written by our own Minecraft account, based on the
      // sender header only (not the message body, because a stats request may
      // legitimately ask for a player whose IGN contains the bot's name).
      const header = cleanMessage.includes(':')
        ? cleanMessage.slice(0, cleanMessage.indexOf(':'))
        : cleanMessage;
      const senderName = header
        .replace(/^.*?Guilds\s*▏\s*/i, '')
        .replace(/^(?:<[^>]+>\s*)?(?:\[[^\]]+\]\s*)*/, '')
        .trim()
        .match(/[A-Za-z0-9_]{1,16}$/)?.[0];
      const ownName = String(bot.username || '').toLowerCase();
      const ownMessage = String(senderName || '').toLowerCase() === ownName;

      // Handle requested stats inside guild chat in-game. A handled .bedwars
      // or .practice request is intentionally not forwarded to the Discord chat channel.
      if (!ownMessage) {
        let statsRequestHandled = false;
        try {
          statsRequestHandled = await discord.handleGuildStatsRequest(message, bot);
        } catch (error) {
          console.error('[Guild stats request]', error.message);
        }
        if (!statsRequestHandled) discord.sendGuildMessage(message);
      }

      discord.sendGuildDeposit(message);
      discord.sendGuildLevelUp(message);
    }
  });

  // ======================================================
  // PLAYER CHAT
  // ======================================================

  bot.on('chat', (username, message) => {
    if (DEBUG_CHAT) {
      console.log(`[CHAT] ${username}: ${message}`);
    }
  });

  // ======================================================
  // MINECRAFT ERROR
  // ======================================================

  bot.on('error', (err) => {
    console.log('❌ Minecraft error:', err.message);
  });

  // ======================================================
  // KICKED
  // ======================================================

  bot.on('kicked', (reason) => {
    console.log('🚫 Bot kicked:', typeof reason === 'string' ? reason : JSON.stringify(reason));
  });

  // ======================================================
  // DISCONNECTED
  // ======================================================

  bot.on('end', (reason) => {
    loggedIn = false;

    console.log(
      '🔴 Minecraft disconnected:',
      reason || 'Unknown'
    );

    if (AUTO_RECONNECT && !shuttingDown) {
      clearTimeout(reconnectTimer);

      // Back off after quick repeated drops so a kick loop does not hammer the server.
      const aliveMs = connectedAt ? Date.now() - connectedAt : 0;
      connectedAt = 0;
      quickDrops = aliveMs < 120_000 ? quickDrops + 1 : 0;
      const wait = Math.min(RECONNECT_DELAY * 2 ** Math.min(quickDrops - 1 < 0 ? 0 : quickDrops - 1, 4), 60_000);
      console.log(`🔄 Reconnecting in ${wait}ms...`);
      reconnectTimer = setTimeout(() => {
        startBot();
      }, wait);
    }
  });

  // ======================================================
  // DEATH
  // ======================================================

  bot.on('death', () => {
    console.log('💀 Bot died.');
  });

  // ======================================================
  // RESPAWN
  // ======================================================

  bot.on('respawn', () => {
    console.log('♻️ Bot respawned.');
  });
}

// ======================================================
// SEND MINECRAFT CHAT
// ======================================================

function sendMinecraftChat(message) {
  if (!bot || !bot.entity || !loggedIn) {
    return false;
  }

  bot.chat(message);

  return true;
}

// ======================================================
// SEND MINECRAFT COMMAND
// ======================================================

function sendMinecraftCommand(command) {
  if (!bot || !bot.entity || !loggedIn) {
    return false;
  }

  bot.chat(
    command.startsWith('/')
      ? command
      : `/${command}`
  );

  return true;
}

// ======================================================
// DISCORD INTEGRATION
// ======================================================

function startMinecraft(sharedDiscordClient) {
  if (started) return;
  started = true;
  shuttingDown = false;
  sharedClient = sharedDiscordClient;
  discord.start({
    client: sharedDiscordClient,
    sendChat: sendMinecraftChat,
    sendCommand: sendMinecraftCommand,
    getBot: () => bot,
    isLoggedIn: () => loggedIn,
    getStatus: () => ({
      online: !!(bot && bot.entity),
      connected: !!(bot && bot._client),
      loggedIn,
      username: USERNAME
    })
  });
  showHelp();
  startBot();
}

// ======================================================
// CONSOLE COMMANDS
// ======================================================

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

// ======================================================
// HELP
// ======================================================

function showHelp() {
  console.log('');
  console.log('========== BOT COMMANDS ==========');
  console.log('!help             Show commands');
  console.log('!status           Check status');
  console.log('!cmd /spawn       Minecraft command');
  console.log('!say hello        Send chat');
  console.log('!kill             Stop bot');
  console.log('=================================');
  console.log('');
}

// ======================================================
// STATUS
// ======================================================

function showStatus() {
  console.log('');
  console.log('========== BOT STATUS ==========');

  console.log(
    'Minecraft:',
    bot && bot.entity
      ? '🟢 Online'
      : '🔴 Offline'
  );

  console.log(
    'Logged in:',
    loggedIn
      ? 'Yes'
      : 'No'
  );

  console.log(
    'Username:',
    USERNAME
  );

  console.log(
    'Auto Reconnect:',
    AUTO_RECONNECT
      ? '🟢 Enabled'
      : '🔴 Disabled'
  );

  console.log(
    `Reconnect Delay: ${RECONNECT_DELAY}ms (${RECONNECT_DELAY / 1000}s)`
  );

  console.log(
    'Chat Debug:',
    DEBUG_CHAT
      ? 'ON'
      : 'OFF'
  );

  console.log('================================');
  console.log('');
}

// ======================================================
// CONSOLE INPUT
// ======================================================

rl.on('line', (input) => {
  const text = input.trim();

  if (!text) return;

  // ====================================================
  // GUILD CONTRIBUTION ALL
  // ====================================================

  if (
    text === '!guildcontributionall'
  ) {
    if (
      !bot ||
      !bot.entity ||
      !loggedIn
    ) {
      console.log(
        'Minecraft bot is not ready yet.'
      );

      return;
    }

    bot.guildContribution
      .inspectAll(bot)
      .catch(console.error);

    return;
  }

  // ====================================================
  // GUILD CONTRIBUTION
  // ====================================================

  if (
    text === '!guildcontribution'
  ) {
    if (
      !bot ||
      !bot.entity ||
      !loggedIn
    ) {
      console.log(
        'Minecraft bot is not ready yet.'
      );

      return;
    }

    guildContribution
      .inspect(bot)
      .catch(console.error);

    return;
  }

  // ====================================================
  // GUILD HISTORY
  // ====================================================

  if (
    input === '!guildhistory'
  ) {
    bot.guildHistory.extract();

    return;
  }

  // ====================================================
  // GUILD INFO
  // ====================================================

  if (
    input === '!guildinfo'
  ) {
    bot.guildInfo.extract();

    return;
  }

  // ====================================================
  // GUILD EXTRACT
  // ====================================================

  if (
    text === '!guildextract'
  ) {
    if (
      !bot ||
      !bot.entity ||
      !loggedIn
    ) {
      console.log(
        'Minecraft bot is not ready yet.'
      );

      return;
    }

    bot.guildExtractor.extractOnline();

    return;
  }

  // ====================================================
  // HELP
  // ====================================================

  if (
    text === '!help'
  ) {
    showHelp();

    return;
  }

  // ====================================================
  // STATUS
  // ====================================================

  if (
    text === '!status'
  ) {
    showStatus();

    return;
  }

  // ====================================================
  // KILL
  // ====================================================

  if (
    text === '!kill'
  ) {
    shutdown();

    return;
  }

  // ====================================================
  // !CMD
  // ====================================================

  if (
    text.startsWith('!cmd ')
  ) {
    const command =
      text
        .slice(5)
        .trim();

    if (
      !sendMinecraftCommand(
        command
      )
    ) {
      console.log(
        '❌ Minecraft bot is not ready.'
      );

      return;
    }

    console.log(
      '➡️ Command sent:',
      command
    );

    return;
  }

  // ====================================================
  // !SAY
  // ====================================================

  if (
    text.startsWith('!say ')
  ) {
    const message =
      text
        .slice(5)
        .trim();

    if (
      !sendMinecraftChat(
        message
      )
    ) {
      console.log(
        '❌ Minecraft bot is not ready.'
      );

      return;
    }

    console.log(
      '💬 Message sent:',
      message
    );

    return;
  }

  // ====================================================
  // UNKNOWN COMMAND
  // ====================================================

  console.log(
    '❓ Unknown command. Type !help'
  );
});

// ======================================================
// GRACEFUL SHUTDOWN
// ======================================================

function stopMinecraft() {
  if (shuttingDown) return;
  console.log('🛑 Stopping Minecraft bot...');
  shuttingDown = true;
  loggedIn = false;
  clearTimeout(reconnectTimer);
  clearInterval(lobbyRefreshTimer);
  lobbyRefreshTimer = null;
  if (bot) {
    try { bot.quit('Bot shutting down'); } catch (_) {}
  }
  discord.stop();
  if (rl) rl.close();
  console.log('✅ Minecraft bot stopped.');
}

function shutdown() {
  stopMinecraft();
  process.exit(0);
}

// Keep main.js usable for legacy deployments, but importing it from index.js
// now only exposes the Minecraft service and does not start a second Discord client.
if (require.main === module) {
  startMinecraft();
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

module.exports = {
  start: startMinecraft,
  stop: stopMinecraft,
  getBot: () => bot,
  isLoggedIn: () => loggedIn,
  sendMinecraftChat,
  sendMinecraftCommand,
};
