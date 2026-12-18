'use strict';
// PikaNetwork API helpers (same key as the stats commands).
const settings = require('./settings');

const API = 'https://stats.pika-network.net/api';

async function pikaGet(pathname) {
  const key = process.env.PIKA_API_KEY?.trim();
  if (!key) throw new Error('PIKA_API_KEY is missing from .env');
  const res = await fetch(`${API}${pathname}`, {
    headers: { 'X-Api-Key': key, 'User-Agent': 'ObsidianBot/1.0' },
    signal: AbortSignal.timeout(10_000)
  });
  if (!res.ok) throw new Error(res.status === 404 || res.status === 400 ? 'Not found on PikaNetwork.' : `PikaNetwork API returned HTTP ${res.status}.`);
  return res.json();
}

const getProfile = ign => pikaGet(`/profile/${encodeURIComponent(ign)}`);
const getRecap = id => pikaGet(`/recaps/${encodeURIComponent(id)}`);

// Server ranks on a profile, as plain names.
function rankNames(profile) {
  const list = Array.isArray(profile?.ranks) ? profile.ranks : [];
  const names = list.map(r => typeof r === 'string' ? r : r?.displayName || r?.name || r?.rankDisplay);
  names.push(profile?.rank?.rankDisplay);
  return [...new Set(names.filter(Boolean).map(n => String(n).replace(/§[0-9a-fk-or]/gi, '').replace(/[\[\]]/g, '').trim()).filter(Boolean))];
}

// Only these ranks are shown, highest first. Anything else counts as Unranked.
const SHOWN_RANKS = ['TITAN', 'ELITE', 'VIP'];
function displayRank(profile) {
  const text = rankNames(profile).join(' ').replace(/&[0-9a-fk-or]/gi, '').toUpperCase();
  const found = SHOWN_RANKS.find(r => text.includes(r));
  return found ? found.charAt(0) + found.slice(1).toLowerCase() : 'Unranked';
}

let guildCache = { name: null, at: 0, owner: '' };
// The guild name always comes from the configured owner's Pika profile.
async function getGuildName() {
  const owner = settings.getConfig().guild.owner;
  if (guildCache.name && guildCache.owner === owner && Date.now() - guildCache.at < 600_000) return guildCache.name;
  try {
    const clan = (await getProfile(owner)).clan;
    if (clan?.name) guildCache = { name: clan.name, at: Date.now(), owner };
  } catch { /* keep the last known name */ }
  return guildCache.owner === owner && guildCache.name ? guildCache.name : 'Guild';
}

module.exports = { pikaGet, getProfile, getRecap, rankNames, displayRank, SHOWN_RANKS, getGuildName };
