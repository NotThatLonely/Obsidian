'use strict';
// Voice add-on loader: /music and /tts. Does nothing (and prints one line) until its packages are installed.
// Install guide: docs/voice-addon.md
let mod = { commands: [] };
try {
  require.resolve('@discordjs/voice'); require.resolve('prism-media');
  mod = require('./voice/commands');
} catch (error) {
  if (error.code === 'MODULE_NOT_FOUND') console.warn('[Voice] Add-on files are present but its packages are missing. Run: node add-voice-deps.js (see docs/voice-addon.md). /music and /tts are off.');
  else console.warn(`[Voice] Could not load: ${error.message}`);
}
module.exports = mod;
