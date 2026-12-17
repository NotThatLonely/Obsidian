'use strict';
// Defaults for settings that older config.js files do not have. Edit config.js, not this file.
module.exports = {
  link: { enabled: true, whisperPattern: '', rankRoles: { VIP: '', ELITE: '', TITAN: '', CHAMPION: '' } },
  guildBan: { logChannelId: '' },
  staff: { rankRoleIds: [], logChannelId: '' },
  warnings: { logChannelId: '', timeoutAt: 0, timeoutMinutes: 60, kickAt: 0 },
  trap: { enabled: false, channelId: '', action: 'softban', logChannelId: '', message: 'Do not post in this channel. Anyone who does is removed automatically.' },
  community: { reportChannelId: '', bugChannelId: '', suggestChannelId: '' },
  counters: { memberChannelId: '', onlineChannelId: '', memberName: '👥 Members: {count}', onlineName: '🟢 Online: {count}' }
};
