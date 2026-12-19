'use strict';
// Where tracks come from. The audio server (Lavalink or NodeLink) resolves links and searches; direct audio links and radio streams work too.
const settings = require('./settings'); const { getNode } = require('./lavalink'); const { assertPublicUrl } = require('./util');

const YT_HOST = /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com|music\.youtube\.com)$/i;
const toTrack = (t, by) => ({ kind: 'site', encoded: t.encoded, url: t.info.uri, title: t.info.title || 'Unknown', author: t.info.author || '',
  duration: t.info.isStream ? null : Math.round(t.info.length / 1000), thumb: t.info.artworkUrl || null, by });
const need = () => { const n = global.__voiceClient && getNode(global.__voiceClient); if (!n) throw new Error('The voice add-on is still starting.'); return n; };

async function resolve(query, by) {
  const cfg = settings.get(); query = query.trim();
  if (!/^https?:\/\//i.test(query)) return (await search(query, by, 1)).slice(0, 1);
  const u = await assertPublicUrl(query);
  if (YT_HOST.test(u.hostname) && !cfg.youtube) throw new Error('YouTube links are turned off here. Use SoundCloud, a direct audio link or a radio stream.');
  const found = await need().load(u.href);
  if (!found.length) throw new Error('Nothing found for that link.');
  return found.slice(0, cfg.maxQueue).map(t => toTrack(t, by));
}
async function search(query, by, limit = 5) {
  const cfg = settings.get(); const prefix = cfg.youtube && cfg.searchSource !== 'soundcloud' ? 'ytsearch' : 'scsearch';
  const found = await need().load(`${prefix}:${query}`);
  if (!found.length) throw new Error('Nothing found for that.');
  return found.slice(0, limit).map(t => toTrack(t, by));
}
// Text to speech: Google Translate voice URLs, played by the audio server like any link.
async function ttsTracks(urls, title, by) {
  const out = [];
  for (const u of urls) { const f = await need().load(u); if (!f[0]) throw new Error('The audio server could not load the speech.'); out.push({ ...toTrack(f[0], by), kind: 'tts', title, url: null, author: '', duration: null }); }
  return out;
}
module.exports = { resolve, search, ttsTracks };
