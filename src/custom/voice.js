'use strict';
// Voice: /music and /tts, played by an audio server (Lavalink v4 or NodeLink v3). Guide: docs/voice-addon.md. Turn off with voice: { enabled: false } in config.js.
let mod = { commands: [] };
try {
  require.resolve('ws');
  if (require('./voice/settings').get().enabled === false) console.log('[Voice] Disabled in config.js.');
  else mod = require('./voice/commands');
} catch (error) { console.warn(`[Voice] Could not load: ${error.message}`); }
module.exports = mod;
