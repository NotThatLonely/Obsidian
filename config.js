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
    "guildChatChannelId": "",
    "commandChannelId": "",
    "guildBankChannelId": "",
    "accessRoleId": "", // Moderator role: members with it can use moderation and staff commands
    "guildLevelChannelId": "",
    "joinLeaveChannelId": "",
    "logChannelId": "",
    "welcomeChannelId": "",
    "leaveChannelId": "",
    "guildMemberCheckIntervalMs": 60000
  },
  "guild": {
    "owner": "YOUR_GUILD_OWNER_USERNAME",
    "commandRoleId": "",
    "memberRoleId": "",
    "removeRoleId": "",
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
    "rankRoles": { "VIP": "", "ELITE": "", "TITAN": "", "CHAMPION": "" }
  },
  "guildBan": { "logChannelId": "" },
  "staff": {
    // Staff role IDs from LOWEST to HIGHEST rank.
    "rankRoleIds": [],
    "logChannelId": ""
  },
  "warnings": {
    "logChannelId": "",
    // 0 turns the automatic action off.
    "timeoutAt": 0,
    "timeoutMinutes": 60,
    "kickAt": 0
  },
  "trap": {
    "enabled": false,
    "channelId": "",
    "action": "softban",
    "logChannelId": "",
    "message": "Do not post in this channel. Anyone who does is removed automatically."
  },
  "community": {
    "reportChannelId": "",
    "bugChannelId": "",
    "suggestChannelId": ""
  },
  "counters": {
    "memberChannelId": "",
    "onlineChannelId": "",
    "memberName": "👥 Members: {count}",
    "onlineName": "🟢 Online: {count}"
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
  }
};
