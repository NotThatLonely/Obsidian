'use strict';

/**
 * OBSIDIAN CONFIGURATION
 * ========================
 * Keep ordinary settings here, not in .env. This file intentionally contains
 * no Discord token, Minecraft password, or dashboard password.
 *
 * minecraft.host/port/username: account and server connection details.
 * minecraft.auth/version: Mineflayer authentication mode and protocol version.
 * minecraft.autoReconnect/reconnectDelayMs/debugChat: connection behavior.
 * minecraft.lobbySelector: after login, send /server bedwars, open /lobbyselector
 * every 15 minutes, click zero-based slot 10 (the 11th item), then close.
 * Set enabled=false to disable this automation.
 *
 * discord: Discord application/server and channel/role IDs; DISCORD_TOKEN stays
 * in .env. guild: Pika guild owner, staff/member roles, API interval, chat bridge.
 * bot.prefix: prefix commands. logging: event logger toggles.
 * addons.autoMod: defaults; blocked terms and current state live in
 * data/legacy-addons/automod.json. addons.xp: XP values and rank-role thresholds.
 * Set each threshold's Discord role ID. 'highest' keeps only the highest unlocked
 * milestone role; 'all' keeps all unlocked roles. Blank IDs skip that milestone.
 * addons.invites.logChannelId: invite join/leave embed channel.
 * giveaways: defaults; each giveaway can override optional requirements.
 * colors/emojis: shared presentation defaults.
 *
 * Keep backups of data/; all bot data remains local JSON.
 */
module.exports = {
  "minecraft": {
    "host": "play.pika-network.net",
    "port": 25565,
    "username": "YOUR_MINECRAFT_BOT_USERNAME",
    "auth": "offline",
    "version": "1.8.9",
    "autoReconnect": true,
    "reconnectDelayMs": 5000,
    "debugChat": false,
    "loginCommand": "login",
    "targetServerCommand": "server bedwars",
    "chat": {
      "enabled": true,
      "prefix": ".", // guild chat commands start with this: .help .bedwars .practice .guild ...
      "discordInvite": "", // shown by .discord, for example https://discord.gg/yourcode
      "colored": true, // colored replies in game. Needs a rank that may use color codes in guild chat
      "colorChar": "&", // character that starts a color code. Try "\u00a7" if "&" shows up as text
      "cooldownSeconds": 3, // per player, stops spam
      "maxLineLength": 90, // PikaNetwork drops the connection for chat lines over 100 characters
      "lineDelayMs": 900, // pause between lines of one reply
      "commands": { "help": true, "ping": true, "status": true, "discord": true, "bedwars": true, "practice": true, "guild": true, "punishment": true }
    },
    "guildGui": { // ADVANCED. Slots of the in-game /g menu. These are the working defaults: only change one if PikaNetwork moves a button, then test with /guildgui test
      "guildInfoSlot": 19,
      "membersSlot": 28,
      "contributionSlot": 40,
      "contributionModeSlot": 48,
      "bankTransactionsSlot": 34,
      "firstTransactionSlot": 31,
      "membersLeaderSlot": 13,
      "membersNextPageSlot": 52,
      "guildTreeSlot": 25,
      "guildShopSlot": 32,
      "alchemistSlot": 33,
      "treeScrollUpSlot": 8,
      "treeScrollDownSlot": 17
    },
    "lobbySelector": {
      "enabled": true,
      "command": "lobbyselector",
      "slot": 10,
      "refreshMinutes": 15,
      "waitAfterServerMs": 5000,
      "waitForWindowMs": 12000,
      "afterClickMs": 1200
    }
  },
  "discord": {
    "enabled": true,
    "clientId": "YOUR_DISCORD_APPLICATION_ID",
    "guildId": "YOUR_DISCORD_SERVER_ID",
    "guildChatChannelId": "", // channel for the Minecraft guild chat bridge
    "commandChannelId": "", // optional: channel where bot commands are allowed
    "guildBankChannelId": "", // channel for guild bank / transaction posts
    "accessRoleId": "", // Moderator role: members with it can use moderation and staff commands
    "guildLevelChannelId": "", // guild level-up announcements
    "joinLeaveChannelId": "", // guild member join/leave cards
    "logChannelId": "", // moderation and event logs, also the fallback for report/bug/staff logs
    "welcomeChannelId": "",
    "leaveChannelId": "",
    "guildMemberCheckIntervalMs": 60000
  },
  "guild": {
    "owner": "YOUR_GUILD_OWNER_USERNAME",
    "commandRoleId": "", // role allowed to run /guild invite, kick, accept, remove
    "memberRoleId": "", // role given to members of your Pika guild
    "removeRoleId": "", // role given to people who left or were removed
    "logChannelId": "",
    "chatBridgeEnabled": true,
    "chatBridgeChannelId": ""
  },
  "bot": {
    "prefix": "!",
    "strangeAccessRoleId": ""
  },
  "logging": {
    "messageDelete": true,
    "messageEdit": true,
    "memberJoin": true,
    "memberLeave": true,
    "bans": true,
    "voice": true,
    "roleUpdate": true
  },
  "addons": {
    "autoMod": {
      "enabled": true,
      "antiSpam": true,
      "antiMassMention": true,
      "maxMentions": 5,
      "timeoutMinutes": 10,
      "spamMessageCount": 6,
      "spamWindowSeconds": 7,
      "exemptRoleIds": [],
      "exemptChannelIds": []
    },
    "xp": {
      "enabled": true,
      "levelUpChannelId": "",
      "xpCooldownSeconds": 60,
      "xpMin": 15,
      "xpMax": 25,
      "rankRoles": {
        "5": "",
        "10": "",
        "15": "",
        "20": "",
        "25": "",
        "30": "",
        "40": "",
        "50": "",
        "75": "",
        "100": ""
      },
      "rankRoleMode": "highest"
    },
    "invites": {
      "enabled": true,
      "logChannelId": "",
      "trackLeaves": true
    },
    "reactionRoles": {
      "enabled": true
    },
          "autorole": {
      "enabled": true,
      "roleIds": []
    },
    "funCommands": {
      "enabled": true
    }
  },
  "giveaways": {
    "defaultDurationMinutes": 10,
    "defaultWinners": 1,
    "maxBonusEntries": 20
  },
  "link": {
    "enabled": true,
    // Optional custom regex for the server's private-message line. Group 1 = sender, group 2 = text.
    "whisperPattern": "",
    // PikaNetwork server rank -> Discord role ID. Add any rank name you need.
    "rankRoles": { "VIP": "", "ELITE": "", "TITAN": "" }
  },
  "guildBan": { "logChannelId": "" },
  "staff": {
    // Staff role IDs from LOWEST to HIGHEST rank.
    "rankRoleIds": [],
    "logChannelId": ""
  },
  "warnings": {
    "logChannelId": "",
    // Automatic actions by warning count. Set to 0 to turn one off.
    "timeoutAt": 3, // timeout at 3 warnings
    "timeoutMinutes": 60, // timeout length
    "kickAt": 5 // kick at 5 warnings
  },
  "trap": {
    "enabled": false, // turn on after you create a honeypot channel
    "channelId": "",
    "action": "softban", // softban (removes the last 24h of messages) or kick
    "logChannelId": "",
    "message": "Do not post in this channel. Anyone who does is removed automatically."
  },
  "community": {
    "reportChannelId": "",
    "birthdayChannelId": "",
    "mediaRoleId": "",
    "mediaChannelId": "",
    "mediaCooldownMinutes": 60,
    "bugChannelId": "",
    "suggestChannelId": ""
  },
  "counters": {
    "memberChannelId": "",
    "onlineChannelId": "",
    "memberName": "👥 Members: {count}",
    "onlineName": "🟢 Online: {count}"
  },
  "counting": {
    "enabled": true,
    "channelId": "", // counting channel: count up one number at a time, never the same person twice in a row
    "resetOnMistake": false // true = a wrong number resets to 0, false = the wrong message is just deleted
  },
  "colors": {
    "primary": "#7A8599",
    "success": "#57F287",
    "warning": "#FEE75C",
    "danger": "#ED4245",
    "giveaway": "#EB459E",
    "ticket": "#3BA55D",
    "neutral": "#2F3136",
    "xp": "#8B5CF6"
  },
  "emojis": {
    "ticket": "🎫",
    "giveaway": "🎉",
    "lock": "🔒",
    "unlock": "🔓",
    "hide": "👁️‍🗨️",
    "unhide": "👁️",
    "success": "✅",
    "error": "❌",
    "loading": "⏳",
    "support": "🛡️",
    "op": "⚡"
  },
  // Voice add-on (optional, see addons/voice). Free public audio servers, tried in order. Remove the block to use the built-in list.
  "voice": {
    "nodes": [
    { host: "lavalink.nazha.online",        port: 443,  password: "nazhafreelava",                  secure: true  },
    { host: "lavalink-v4.triniumhost.com",  port: 443,  password: "free",                           secure: true  },
    { host: "lavalinkv4.serenetia.com",     port: 443,  password: "https://dsc.gg/ajidevserver",    secure: true  },
    { host: "lava-v4.millohost.my.id",      port: 443,  password: "https://discord.gg/mjS5J2K3ep",  secure: true  },
    { host: "lava4.millohost.my.id",        port: 443,  password: "https://discord.gg/mjS5J2K3ep",  secure: true  },
    { host: "free-lava.heavencloud.in",     port: 4000, password: "heavencloud.in",                 secure: false },
    { host: "lavalink.jirayu.net",          port: 443,  password: "youshallnotpass",                secure: true  },
  ],
    "searchSource": "youtube"
  }
};
