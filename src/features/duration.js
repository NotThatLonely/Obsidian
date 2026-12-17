'use strict';
const ms = require('ms');
// "90m", "2h", "3d", "1h 30m" -> milliseconds, or null.
function parseDuration(input) {
  const parts = String(input || '').trim().toLowerCase().match(/\d+\s*[smhdw]/g);
  if (!parts || parts.join('').replace(/\s/g, '') !== String(input).trim().toLowerCase().replace(/\s/g, '')) return null;
  return parts.reduce((sum, p) => sum + ms(p.replace(/\s/g, '')), 0);
}
module.exports = { parseDuration };
