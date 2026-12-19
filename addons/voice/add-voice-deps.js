'use strict';
// The voice add-on no longer needs extra packages (it uses `ws`, which the bot already has).
// Run this once to remove the packages that older versions of the add-on added:   node add-voice-deps.js
const fs = require('node:fs'); const path = require('node:path'); const { spawnSync } = require('node:child_process');
const file = path.join(process.cwd(), 'package.json');
if (!fs.existsSync(file)) { console.error('Run this from the bot folder (the one that holds package.json).'); process.exit(1); }
const pkg = JSON.parse(fs.readFileSync(file, 'utf8')); pkg.dependencies ||= {};
const old = ['@discordjs/voice', 'opusscript', 'libsodium-wrappers', 'ffmpeg-static', 'prism-media', 'play-dl', 'sodium-native', '@discordjs/opus'];
const gone = old.filter(k => k in pkg.dependencies); old.forEach(k => delete pkg.dependencies[k]);
if (!pkg.dependencies.ws) pkg.dependencies.ws = '^8.22.0';
fs.writeFileSync(file, JSON.stringify(pkg, null, 2) + '\n');
console.log(gone.length ? `Removed from package.json: ${gone.join(', ')}` : 'Nothing to remove, package.json is already clean.');
if (!process.argv.includes('--no-install')) {
  const r = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install', '--no-audit', '--no-fund'], { stdio: 'inherit' });
  if (r.status !== 0) { console.error('npm install failed. Run npm install yourself.'); process.exit(1); }
}
console.log('Done. Restart the bot.');
