'use strict';
// Google Translate text to speech: unofficial endpoint, no key. Each request takes about 200 characters, so long text is split.
const LANGS = { en: 'English', hi: 'Hindi', bn: 'Bengali', ta: 'Tamil', te: 'Telugu', mr: 'Marathi', gu: 'Gujarati', kn: 'Kannada', ml: 'Malayalam', pa: 'Punjabi', ur: 'Urdu', ne: 'Nepali',
  es: 'Spanish', fr: 'French', de: 'German', it: 'Italian', pt: 'Portuguese', ru: 'Russian', ja: 'Japanese', ko: 'Korean', 'zh-CN': 'Chinese (Simplified)', 'zh-TW': 'Chinese (Traditional)',
  ar: 'Arabic', tr: 'Turkish', nl: 'Dutch', pl: 'Polish', id: 'Indonesian', th: 'Thai', vi: 'Vietnamese', sv: 'Swedish', el: 'Greek', he: 'Hebrew', uk: 'Ukrainian', cs: 'Czech',
  ro: 'Romanian', hu: 'Hungarian', fi: 'Finnish', da: 'Danish', no: 'Norwegian', fil: 'Filipino' };
const MAX = 190;

function split(text) {
  const out = []; let rest = String(text).replace(/\s+/g, ' ').trim();
  while (rest.length > MAX) {
    let cut = Math.max(...['. ', '! ', '? ', '। ', ', ', '; ', ': '].map(p => rest.lastIndexOf(p, MAX)));
    if (cut < MAX * 0.4) cut = rest.lastIndexOf(' ', MAX);
    if (cut < 1) cut = MAX; else cut += 1;
    out.push(rest.slice(0, cut).trim()); rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}
async function fetchChunk(chunk, lang) {
  const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${encodeURIComponent(lang)}&q=${encodeURIComponent(chunk)}`;
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36', Referer: 'https://translate.google.com/' }, signal: AbortSignal.timeout(10_000) });
  if (res.status === 429) throw new Error('Google is rate limiting text to speech right now. Try again in a minute.');
  if (!res.ok) throw new Error(`Google text to speech failed (${res.status}).`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 200) throw new Error('Google returned no audio for that text.');
  return buf;
}
async function speak(text, lang) {
  if (!LANGS[lang]) throw new Error('Unknown language. Pick one from the list.');
  const parts = split(text); const buffers = [];
  for (const p of parts) buffers.push(await fetchChunk(p, lang)); // one at a time, gentler on Google
  return buffers;
}
module.exports = { LANGS, split, speak };
