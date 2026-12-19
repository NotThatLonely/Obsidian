'use strict';
// Voice add-on settings. Put overrides in config.js under "voice": { djRoleId: '123', skipRatio: 0.5, ... }
const DEFAULTS = {
  enabled: true,
  djRoleId: '',          // members with this role control the player; empty = everyone is a DJ
  skipRatio: 0.55,       // share of listeners that must vote to skip when the member is not a DJ
  defaultVolume: 50,     // 0 to 150
  maxQueue: 100,
  maxMinutes: 0,         // longest track allowed in minutes, 0 = no limit (only known for SoundCloud/YouTube tracks)
  idleLeaveSeconds: 120, // leave after the queue has been empty this long
  aloneLeaveSeconds: 60, // leave after everyone else left the voice channel
  youtube: false,        // experimental, may break at any time and may go against YouTube's terms
  ttsMaxChars: 600,
  ttsCooldownSeconds: 5
};
function get() {
  let user = {};
  try { user = require('../../utils/settings').getConfig().voice || {}; } catch { /* use defaults */ }
  return { ...DEFAULTS, ...user };
}
module.exports = { DEFAULTS, get };
