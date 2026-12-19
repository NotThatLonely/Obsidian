'use strict';
// Adds the voice add-on's packages to package.json and installs them.
//   node add-voice-deps.js            normal install (host must already have ffmpeg)
//   node add-voice-deps.js --ffmpeg   also bundle ffmpeg (adds about 70 MB, use when the host has none)
//   node add-voice-deps.js --no-install   only edit package.json (hosts that install on start)
//   node add-voice-deps.js --remove   take the packages out again
const fs = require('node:fs'); const path = require('node:path'); const { spawnSync } = require('node:child_process');
const file = path.join(process.cwd(), 'package.json');
if (!fs.existsSync(file)) { console.error('Run this from the bot folder (the one that holds package.json).'); process.exit(1); }
const pkg = JSON.parse(fs.readFileSync(file, 'utf8')); pkg.dependencies ||= {};
const deps = { '@discordjs/voice': '^0.19.2', opusscript: '^0.0.8', 'libsodium-wrappers': '^0.8.4' };
if (process.argv.includes('--ffmpeg')) deps['ffmpeg-static'] = '^5.3.0';
const remove = process.argv.includes('--remove');
delete pkg.dependencies['play-dl']; // older versions of this add-on used it
for (const [k, v] of Object.entries(deps)) remove ? delete pkg.dependencies[k] : (pkg.dependencies[k] = v);
if (remove) delete pkg.dependencies['ffmpeg-static'];
fs.writeFileSync(file, JSON.stringify(pkg, null, 2) + '\n');
console.log(remove ? 'Removed the voice packages from package.json.' : `Added to package.json: ${Object.keys(deps).join(', ')}`);
if (!process.argv.includes('--no-install')) {
  const r = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install', '--no-audit', '--no-fund'], { stdio: 'inherit' });
  if (r.status !== 0) { console.error('npm install failed. Run npm install yourself, or restart the bot if your host installs on start.'); process.exit(1); }
}
console.log('Done. Restart the bot.');
