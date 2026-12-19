'use strict';
// Where tracks come from. No keys needed: direct audio links and radio streams are played as they are; YouTube, SoundCloud and other
// sites go through yt-dlp. Everything is turned into 48 kHz audio by ffmpeg.
const { createAudioResource, StreamType } = require('@discordjs/voice');
const { Readable } = require('node:stream');
const settings = require('./settings'); const yt = require('./ytdlp'); const { assertPublicUrl } = require('./util');

const AUDIO_EXT = /\.(mp3|ogg|oga|opus|aac|m4a|wav|flac|webm|m3u8?|pls)$/i;
const YT_HOST = /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/i;
const track = (t, by) => ({ kind: 'site', url: t.url, title: t.title, author: t.author, duration: t.duration, thumb: t.thumb, by });

async function direct(u, by) {
  const head = await fetch(u, { method: 'HEAD', redirect: 'follow', signal: AbortSignal.timeout(8000) }).catch(() => null);
  const type = String(head?.headers.get('content-type') || '').toLowerCase();
  const isAudio = type.startsWith('audio/') || type.includes('ogg') || type.includes('mpegurl') || type === 'application/octet-stream' || AUDIO_EXT.test(u.pathname);
  if (!isAudio && !(head === null && !type)) return null; // a web page: let yt-dlp try it
  const file = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || '').replace(/\.[a-z0-9]{2,4}$/i, '');
  return { kind: 'url', url: u.href, title: file || u.hostname, author: u.hostname, duration: null, thumb: null, by };
}

// Returns an array of tracks for a link or a search phrase.
async function resolve(query, by) {
  const cfg = settings.get(); query = query.trim();
  if (!/^https?:\/\//i.test(query)) return [(await search(query, by, 1))[0]];
  const u = await assertPublicUrl(query);
  if (YT_HOST.test(u.hostname) && !cfg.youtube) throw new Error('YouTube links are turned off here. Use SoundCloud, a direct audio link or a radio stream.');
  if (!YT_HOST.test(u.hostname) && !/soundcloud\.com$/i.test(u.hostname)) { const d = await direct(u, by); if (d) return [d]; }
  return (await yt.info(u.href, { limit: cfg.maxQueue })).map(t => track(t, by));
}
async function search(query, by, limit = 5) {
  const cfg = settings.get(); const src = cfg.youtube && cfg.searchSource !== 'soundcloud' ? 'ytsearch' : 'scsearch';
  return (await yt.info(`${src}${limit}:${query}`, { limit })).map(t => track(t, by));
}

const FF = ['-analyzeduration', '0', '-loglevel', '0', '-f', 's16le', '-ar', '48000', '-ac', '2'];
// Turns a track into something the voice player can play. Volume is adjustable because the audio is raw PCM.
async function toResource(t, volume) {
  const { FFmpeg } = require('prism-media'); let ff; let kill = () => {};
  if (t.kind === 'tts') ff = Readable.from(t.buffers).pipe(new FFmpeg({ args: FF }));
  else if (t.kind === 'url') ff = new FFmpeg({ args: ['-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5', '-protocol_whitelist', 'http,https,tcp,tls,crypto', '-i', t.url, ...FF] });
  else { const s = await yt.stream(t.url); kill = s.kill; ff = s.stream.pipe(new FFmpeg({ args: FF })); }
  ff.once('close', kill); ff.once('error', kill);
  const res = createAudioResource(ff, { inputType: StreamType.Raw, inlineVolume: true });
  res.volume.setVolume(volume / 100);
  return res;
}
module.exports = { resolve, search, toResource };
