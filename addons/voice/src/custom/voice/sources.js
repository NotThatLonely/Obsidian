'use strict';
// Where tracks come from. No keys needed: direct audio links, internet radio, SoundCloud (through play-dl, which fetches its own public id),
// and, only when voice.youtube is true, YouTube. Everything is turned into 48 kHz audio by ffmpeg.
const { createAudioResource, StreamType } = require('@discordjs/voice');
const { Readable } = require('node:stream');
const settings = require('./settings'); const { assertPublicUrl } = require('./util');

let play = null; let scReady = null;
try { play = require('play-dl'); } catch { /* optional: SoundCloud and YouTube are off without it */ }
const soundcloud = async () => { if (!play) throw new Error('SoundCloud support is not installed (package play-dl).'); scReady ||= play.getFreeClientID().then(id => play.setToken({ soundcloud: { client_id: id } })).catch(e => { scReady = null; throw new Error('Could not reach SoundCloud.'); }); return scReady; };
const scTrack = (t, by) => ({ kind: 'soundcloud', url: t.url, title: t.name, author: t.user?.name || '', duration: t.durationInSec || null, thumb: t.thumbnail || null, by });
const ytTrack = (v, by) => ({ kind: 'youtube', url: v.url, title: v.title, author: v.channel?.name || '', duration: v.durationInSec || null, thumb: v.thumbnails?.[0]?.url || null, by });

async function direct(url, by) {
  const u = await assertPublicUrl(url);
  const head = await fetch(u, { method: 'HEAD', redirect: 'follow', signal: AbortSignal.timeout(8000) }).catch(() => null);
  const type = String(head?.headers.get('content-type') || '').toLowerCase();
  if (type.startsWith('text/') || type.includes('html') || type.startsWith('image/')) throw new Error('That link is a web page, not an audio file or stream. Use a link that ends in .mp3, .ogg and so on, or a radio stream.');
  const file = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || '').replace(/\.[a-z0-9]{2,4}$/i, '');
  return { kind: 'url', url: u.href, title: file || u.hostname, author: u.hostname, duration: null, thumb: null, by };
}

// Returns an array of tracks for a link or a search phrase.
async function resolve(query, by) {
  const cfg = settings.get(); query = query.trim();
  if (/^https?:\/\//i.test(query)) {
    if (/soundcloud\.com/i.test(new URL(query).hostname)) {
      await soundcloud();
      const kind = await play.so_validate(query);
      if (kind === 'track') return [scTrack(await play.soundcloud(query), by)];
      if (kind === 'playlist') { const pl = await play.soundcloud(query); return (await pl.all_tracks()).map(t => scTrack(t, by)); }
      throw new Error('Could not read that SoundCloud link.');
    }
    if (/(^|\.)youtube\.com$|(^|\.)youtu\.be$/i.test(new URL(query).hostname)) {
      if (!cfg.youtube || !play) throw new Error('YouTube links are turned off. Use SoundCloud, a direct audio link or a radio stream.');
      const kind = play.yt_validate(query);
      if (kind === 'video') return [ytTrack((await play.video_basic_info(query)).video_details, by)];
      if (kind === 'playlist') return (await (await play.playlist_info(query, { incomplete: true })).all_videos()).map(v => ytTrack(v, by));
      throw new Error('Could not read that YouTube link.');
    }
    return [await direct(query, by)];
  }
  return [(await search(query, by, 1))[0]];
}
async function search(query, by, limit = 5) {
  const cfg = settings.get(); let found;
  if (cfg.youtube && play) found = (await play.search(query, { source: { youtube: 'video' }, limit })).map(v => ytTrack(v, by));
  else { await soundcloud(); found = (await play.search(query, { source: { soundcloud: 'tracks' }, limit })).map(t => scTrack(t, by)); }
  if (!found.length) throw new Error('Nothing found for that search.');
  return found;
}

const FF = ['-analyzeduration', '0', '-loglevel', '0', '-f', 's16le', '-ar', '48000', '-ac', '2'];
// Turns a track into something the voice player can play. Volume is adjustable because the audio is raw PCM.
async function toResource(track, volume) {
  const { FFmpeg } = require('prism-media');
  let ff;
  if (track.kind === 'tts') ff = Readable.from(track.buffers).pipe(new FFmpeg({ args: FF }));
  else if (track.kind === 'url') ff = new FFmpeg({ args: ['-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5', '-protocol_whitelist', 'http,https,tcp,tls,crypto', '-i', track.url, ...FF] });
  else {
    if (!play) throw new Error('play-dl is not installed.');
    if (track.kind === 'soundcloud') await soundcloud();
    const s = await play.stream(track.url);
    ff = s.stream.pipe(new FFmpeg({ args: FF }));
  }
  const res = createAudioResource(ff, { inputType: StreamType.Raw, inlineVolume: true });
  res.volume.setVolume(volume / 100);
  return res;
}
module.exports = { resolve, search, toResource, hasPlayDl: () => !!play };
