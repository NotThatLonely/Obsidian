'use strict';
// Voice add-on settings. Put overrides in config.js under "voice": { djRoleId: '123', skipRatio: 0.5, ... }
const DEFAULTS = {
  enabled: true,
  djRoleId: '',          // members with this role control the player; empty = everyone is a DJ
  skipRatio: 0.55,       // share of listeners that must vote to skip when the member is not a DJ
  defaultVolume: 50,     // 0 to 150
  maxQueue: 100,
  maxMinutes: 0,         // longest track allowed in minutes, 0 = no limit (only known for site tracks)
  idleLeaveSeconds: 120, // leave after the queue has been empty this long
  aloneLeaveSeconds: 60, // leave after everyone else left the voice channel
  youtube: true,         // YouTube links and searches. Depends on your audio server; YouTube may ask for a login check on some IPs
  searchSource: 'youtube', // what plain words search: 'youtube' or 'soundcloud'
  lavalink: { host: '127.0.0.1', port: 2333, password: 'youshallnotpass', secure: false }, // your Lavalink v4 or NodeLink v3 server
  nodes: [
    { host: 'lavalink.nazha.online',        port: 443,  password: 'nazhafreelava',                  secure: true  },
    { host: 'lavalink-v4.triniumhost.com',  port: 443,  password: 'free',                           secure: true  },
    { host: 'lavalinkv4.serenetia.com',     port: 443,  password: 'https://dsc.gg/ajidevserver',    secure: true  },
    { host: 'lava-v4.millohost.my.id',      port: 443,  password: 'https://discord.gg/mjS5J2K3ep',  secure: true  },
    { host: 'lava4.millohost.my.id',        port: 443,  password: 'https://discord.gg/mjS5J2K3ep',  secure: true  },
    { host: 'free-lava.heavencloud.in',     port: 4000, password: 'heavencloud.in',                 secure: false },
    { host: 'lavalink.jirayu.net',          port: 443,  password: 'youshallnotpass',                secure: true  },
  ], // free public audio servers, tried in order if one fails. Replace with your own in config.js

  ttsMaxChars: 600,
  ttsCooldownSeconds: 5
};
function get() {
  let user = {};
  try { user = require('../../utils/settings').getConfig().voice || {}; } catch { /* use defaults */ }
  return { ...DEFAULTS, ...user, lavalink: { ...DEFAULTS.lavalink, ...(user.lavalink || {}) } };
}
module.exports = { DEFAULTS, get };
