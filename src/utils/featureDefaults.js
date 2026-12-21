'use strict';
// Defaults for settings that older config.js files do not have. Edit config.js, not this file.
module.exports = {
  minecraft: { guildGui: { guildInfoSlot: 19, membersSlot: 28, contributionSlot: 40, contributionModeSlot: 48, bankTransactionsSlot: 34, firstTransactionSlot: 31, membersLeaderSlot: 13, membersNextPageSlot: 52, guildTreeSlot: 25, guildShopSlot: 32, alchemistSlot: 33, treeScrollUpSlot: 8, treeScrollDownSlot: 17 }, chat: { enabled: true, prefix: '.', discordInvite: '', colored: true, colorChar: '&', cooldownSeconds: 3, maxLineLength: 90, lineDelayMs: 900, commands: { help: true, ping: true, status: true, discord: true, bedwars: true, practice: true, guild: true, punishment: true } } },
  link: { enabled: true, whisperPattern: '', rankRoles: { VIP: '', ELITE: '', TITAN: '' } },
  guildBan: { logChannelId: '' },
  staff: { rankRoleIds: [], logChannelId: '' },
  warnings: { logChannelId: '', timeoutAt: 0, timeoutMinutes: 60, kickAt: 0 },
  trap: { enabled: false, channelId: '', action: 'softban', logChannelId: '', message: 'Do not post in this channel. Anyone who does is removed automatically.' },
  community: { reportChannelId: '', bugChannelId: '', suggestChannelId: '', birthdayChannelId: '' },
  counting: { enabled: true, channelId: '', resetOnMistake: false },
  voice: { enabled: true, searchSource: 'youtube', nodes: [
      { host: 'lavalink.nazha.online',        port: 443,  password: 'nazhafreelava',                  secure: true  },
      { host: 'lavalink-v4.triniumhost.com',  port: 443,  password: 'free',                           secure: true  },
      { host: 'lavalinkv4.serenetia.com',     port: 443,  password: 'https://dsc.gg/ajidevserver',    secure: true  },
      { host: 'lava-v4.millohost.my.id',      port: 443,  password: 'https://discord.gg/mjS5J2K3ep',  secure: true  },
      { host: 'lava4.millohost.my.id',        port: 443,  password: 'https://discord.gg/mjS5J2K3ep',  secure: true  },
      { host: 'free-lava.heavencloud.in',     port: 4000, password: 'heavencloud.in',                 secure: false },
      { host: 'lavalink.jirayu.net',          port: 443,  password: 'youshallnotpass',                secure: true  },
    ] },
  counters: { memberChannelId: '', onlineChannelId: '', memberName: '👥 Members: {count}', onlineName: '🟢 Online: {count}' }
};
