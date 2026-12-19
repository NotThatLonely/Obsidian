'use strict';
// yt-dlp does the work for YouTube, SoundCloud and many other sites. It is a public open source program (github.com/yt-dlp/yt-dlp).
// The add-on uses yt-dlp from the settings path, from the system PATH, or from data/bin. If none exists and ytdlpAutoDownload is on,
// it downloads the official release for this system and checks it against the SHA-256 list published with that release.
const { spawn, execFile } = require('node:child_process'); const fs = require('node:fs'); const path = require('node:path'); const crypto = require('node:crypto');
const settings = require('./settings');

const DIR = path.join(process.cwd(), 'data', 'bin');
const ASSETS = { 'linux-x64': 'yt-dlp_linux', 'linux-arm64': 'yt-dlp_linux_aarch64', 'win32-x64': 'yt-dlp.exe', 'darwin-x64': 'yt-dlp_macos', 'darwin-arm64': 'yt-dlp_macos' };
const asset = () => ASSETS[`${process.platform}-${process.arch}`];
const localPath = () => path.join(DIR, process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
const BASE = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/';

let bin = null; let installing = null; let jsFlag = [];
const works = b => new Promise(r => execFile(b, ['--version'], { timeout: 20_000 }, e => r(!e)));

async function install() {
  const name = asset(); if (!name) throw new Error(`There is no yt-dlp download for ${process.platform}/${process.arch}. Install it yourself and set voice.ytdlpPath.`);
  console.log(`[Voice] Downloading yt-dlp (${name}) from GitHub…`);
  const sums = await (await fetch(BASE + 'SHA2-256SUMS', { signal: AbortSignal.timeout(30_000) })).text();
  const expected = sums.split('\n').map(l => l.trim().split(/\s+/)).find(p => p[1] === name || p[1] === `*${name}`)?.[0];
  if (!expected) throw new Error('Could not read the yt-dlp checksum list, so I did not install it.');
  const res = await fetch(BASE + name, { redirect: 'follow', signal: AbortSignal.timeout(180_000) });
  if (!res.ok) throw new Error(`yt-dlp download failed (${res.status}).`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (crypto.createHash('sha256').update(buf).digest('hex') !== expected.toLowerCase()) throw new Error('The yt-dlp download did not match its checksum, so I deleted it.');
  fs.mkdirSync(DIR, { recursive: true }); const tmp = localPath() + '.part';
  fs.writeFileSync(tmp, buf, { mode: 0o755 }); fs.renameSync(tmp, localPath());
  if (!(await works(localPath()))) throw new Error('yt-dlp was downloaded but does not run on this system. Install it yourself and set voice.ytdlpPath.');
  console.log('[Voice] yt-dlp installed in data/bin.');
  return localPath();
}
async function binary() {
  if (bin) return bin;
  const cfg = settings.get();
  for (const c of [cfg.ytdlpPath, localPath(), 'yt-dlp']) if (c && (c === 'yt-dlp' || fs.existsSync(c)) && await works(c)) { bin = c; break; }
  if (!bin) {
    if (!cfg.ytdlpAutoDownload) throw new Error('yt-dlp is not installed. Install it, or set voice.ytdlpAutoDownload to true.');
    bin = await (installing ||= install().finally(() => { installing = null; }));
  }
  // The downloaded copy refreshes itself weekly, because sites change often and old versions stop working.
  if (bin === localPath() && Date.now() - fs.statSync(bin).mtimeMs > 7 * 864e5) { execFile(bin, ['-U'], { timeout: 120_000 }, () => { try { fs.utimesSync(bin, new Date(), new Date()); } catch { /* ignore */ } }); }
  // YouTube needs a JavaScript runtime for its checks. The bot already runs Node, so offer that when this yt-dlp supports the option.
  jsFlag = await new Promise(r => execFile(bin, ['--help'], { maxBuffer: 8e6, timeout: 20_000 }, (e, out) => r(/--js-runtimes/.test(String(out)) ? ['--js-runtimes', 'node'] : [])));
  return bin;
}
const friendly = text => {
  const t = String(text);
  if (/sign in to confirm|not a bot|cookies/i.test(t)) return 'YouTube asked for a login check for that video. Try another link, or try again later.';
  if (/private video|members-only|premium|login required/i.test(t)) return 'That video is private or restricted.';
  if (/unavailable|removed|not available|geo|country/i.test(t)) return 'That video is not available here.';
  if (/unsupported url/i.test(t)) return 'That link is not a supported page or audio stream.';
  if (/429|too many requests/i.test(t)) return 'The site is rate limiting me. Try again in a minute.';
  if (/HTTP Error 404|404/.test(t)) return 'The site returned “not found” for that track.';
  return (t.split('\n').filter(l => /ERROR/.test(l)).pop() || t.trim().split('\n').pop() || 'yt-dlp failed.').replace(/^ERROR:\s*(\[[^\]]+\]\s*)?/, '').slice(0, 200);
};
const extra = () => (settings.get().ytdlpArgs || []).map(String);

// Reads track details for a link or a search such as "ytsearch5:words". Returns plain objects.
async function info(target, { limit = 100 } = {}) {
  const b = await binary(); const single = /[?&]v=|youtu\.be\//.test(target);
  const args = ['--dump-json', '--flat-playlist', '--no-warnings', '--ignore-errors', '--playlist-end', String(limit), ...(single ? ['--no-playlist'] : []), ...jsFlag, ...extra(), '--', target];
  const out = await new Promise((resolve, reject) => {
    execFile(b, args, { maxBuffer: 40e6, timeout: 60_000 }, (error, stdout, stderr) => (error && !stdout.trim()) ? reject(new Error(friendly(stderr || error.message))) : resolve(stdout));
  });
  const items = out.split('\n').filter(l => l.startsWith('{')).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const tracks = items.map(j => ({ title: j.title || j.id || 'Unknown', url: j.webpage_url || j.original_url || j.url, author: j.uploader || j.channel || '', duration: j.duration || null,
    thumb: j.thumbnail || j.thumbnails?.[j.thumbnails.length - 1]?.url || null })).filter(t => /^https?:\/\//.test(t.url || ''));
  if (!tracks.length) throw new Error('Nothing found for that.');
  return tracks;
}

// Starts yt-dlp writing the audio to stdout. Resolves once audio is flowing, so a failure becomes a clear error instead of silence.
async function stream(url) {
  const b = await binary();
  const child = spawn(b, ['-f', 'bestaudio/best', '-o', '-', '--no-playlist', '--quiet', '--no-warnings', '--no-part', ...jsFlag, ...extra(), '--', url], { stdio: ['ignore', 'pipe', 'pipe'] });
  let err = ''; child.stderr.on('data', d => { err = (err + d).slice(-4000); });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { child.kill(); reject(new Error('The site took too long to start the audio.')); }, 30_000);
    const onReadable = () => { if (child.stdout.readableLength > 0) { child.stdout.removeListener('readable', onReadable); clearTimeout(timer); resolve(); } }; // an empty 'readable' only means the stream ended; the listener must go so piping can flow
    child.stdout.on('readable', onReadable);
    child.once('error', e => { clearTimeout(timer); reject(e); });
    child.once('close', code => { clearTimeout(timer); reject(new Error(code ? friendly(err) : 'The site sent no audio for that track.')); }); // after resolve() this call does nothing
  });
  return { stream: child.stdout, kill: () => { try { child.kill(); } catch { /* already gone */ } } };
}
module.exports = { info, stream, binary, friendly };
