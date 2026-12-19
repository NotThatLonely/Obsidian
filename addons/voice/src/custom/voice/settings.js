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
  youtube: true,         // YouTube links and searches. Can break when YouTube changes and may go against its terms
  searchSource: 'youtube', // what plain words search: 'youtube' or 'soundcloud'
  ytdlpPath: '',         // path to yt-dlp, empty = look in PATH and data/bin
  ytdlpAutoDownload: true, // download yt-dlp from GitHub (checksum checked) when it is missing
  ytdlpArgs: [],         // extra yt-dlp options, for example ['--cookies', 'data/cookies.txt']
  ttsMaxChars: 600,
  ttsCooldownSeconds: 5
};
function get() {
  let user = {};
  try { user = require('../../utils/settings').getConfig().voice || {}; } catch { /* use defaults */ }
  return { ...DEFAULTS, ...user };
}
module.exports = { DEFAULTS, get };
