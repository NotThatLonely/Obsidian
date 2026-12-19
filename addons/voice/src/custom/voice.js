'use strict';
// Voice add-on loader: /music and /tts. Needs an audio server (Lavalink v4 or NodeLink v3). Install guide: docs/voice-addon.md
let mod = { commands: [] };
try { require.resolve('ws'); mod = require('./voice/commands'); }
catch (error) { console.warn(`[Voice] Could not load: ${error.message}`); }
module.exports = mod;
