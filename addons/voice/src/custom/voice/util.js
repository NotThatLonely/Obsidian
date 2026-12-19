'use strict';
const dns = require('node:dns').promises; const net = require('node:net');

const fmtTime = s => { if (s == null || !isFinite(s)) return 'live/unknown'; s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
  return (h ? `${h}:${String(m).padStart(2, '0')}` : `${m}`) + `:${String(x).padStart(2, '0')}`; };
const clip = (t, n) => { t = String(t || ''); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
const md = t => String(t || '').replace(/[\\`*_~|[\]()<>]/g, c => '\\' + c); // keep titles from breaking markdown

function privateIp(ip) {
  if (net.isIPv4(ip)) { const [a, b] = ip.split('.').map(Number); return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224; }
  if (net.isIPv6(ip)) { const v = ip.toLowerCase(); return v === '::1' || v === '::' || v.startsWith('fe80') || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('::ffff:'); }
  return true;
}
// Refuses links that point at this machine or a private network, so members cannot make the bot fetch internal addresses.
async function assertPublicUrl(raw) {
  let u; try { u = new URL(raw); } catch { throw new Error('That is not a valid link.'); }
  if (!/^https?:$/.test(u.protocol)) throw new Error('Only http and https links work.');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) throw new Error('That address is not allowed.');
  const ips = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true }).catch(() => { throw new Error('Could not find that website.'); })).map(a => a.address);
  if (!ips.length || ips.some(privateIp)) throw new Error('That address is not allowed.');
  return u;
}
module.exports = { fmtTime, clip, md, assertPublicUrl, privateIp };
