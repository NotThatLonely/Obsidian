'use strict';
// Shared replies, permission levels and log messages for the newer features.
const { EmbedBuilder, PermissionFlagsBits } = require('discord.js');
const settings = require('./settings');

const cfg = () => settings.getConfig();
// Old saved blue (#5865F2) is shown as the new gray-blue so dashboard-saved colors do not keep it.
const OLD_BLUE = '#5865f2';
const color = name => {
  const value = cfg().colors[name] || cfg().colors.primary;
  return String(value).toLowerCase() === OLD_BLUE ? '#7A8599' : value;
};

// Random soft color for the plain (primary) look, so new commands are not all gray.
function pastel() {
  const h = Math.random() * 360, l = 0.82, a = 0.55 * Math.min(l, 1 - l);
  const f = n => { const k = (n + h / 30) % 12; const v = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); return Math.round(v * 255).toString(16).padStart(2, '0'); };
  return `#${f(0)}${f(8)}${f(4)}`;
}

// Stats block plus numbered list, in the same look as the guild online card.
function card(title, { stats = [], heading = '', lines = [], footer = '', tone = 'primary' } = {}) {
  const parts = [];
  if (stats.length) parts.push(['### 📊 Statistics', ...stats.map(([k, v]) => `> **${k}:** \`${v}\``)].join('\n'));
  if (lines.length) parts.push([heading ? `**${heading}**` : '', ...lines.map((l, i) => `**${i + 1}.** ${l}`)].filter(Boolean).join('\n'));
  if (footer) parts.push(footer);
  return embed(title, parts.join('\n\n'), tone);
}

function embed(title, description, tone = 'primary') {
  const e = new EmbedBuilder().setColor(tone === 'primary' ? pastel() : color(tone)).setTitle(title).setTimestamp();
  if (description) e.setDescription(String(description).slice(0, 4000));
  return e;
}

// Ephemeral answer that works before and after deferring.
async function say(interaction, content, extra = {}) {
  const payload = { allowedMentions: { parse: [] }, ...extra, content };
  if (interaction.deferred || interaction.replied) return interaction.editReply(payload);
  return interaction.reply({ ...payload, flags: 64 });
}

const hasRole = (member, id) => !!id && !!member?.roles?.cache?.has(id);

// Position in the staff ladder. -1 = not staff. Admins sit above every staff role.
function staffLevel(member) {
  if (!member) return -1;
  const ladder = cfg().staff.rankRoleIds || [];
  if (member.guild.ownerId === member.id) return ladder.length + 1;
  if (member.permissions.has(PermissionFlagsBits.Administrator)) return ladder.length;
  let level = -1;
  ladder.forEach((id, i) => { if (hasRole(member, id)) level = i; });
  return level;
}

function isStaff(member) {
  if (!member) return false;
  return staffLevel(member) >= 0
    || member.permissions.has(PermissionFlagsBits.ModerateMembers)
    || hasRole(member, cfg().discord.accessRoleId);
}

// Same gate as /guild invite and kick.
function isGuildStaff(member) {
  return hasRole(member, cfg().discord.accessRoleId) && hasRole(member, cfg().guild.commandRoleId);
}

// Sends a log card in the same style as the guild member logs.
async function logCard(client, channelId, { author, title, description, tone = 'danger', fields = [], thumbnail }) {
  const id = channelId || cfg().guild.logChannelId;
  if (!id) return;
  try {
    const channel = await client.channels.fetch(id);
    const e = embed(title, description, tone).setAuthor({ name: author });
    if (fields.length) e.addFields(fields.map(([name, value, inline = true]) => ({ name, value: String(value || '—').slice(0, 1024), inline })));
    if (thumbnail) e.setThumbnail(thumbnail);
    await channel.send({ embeds: [e], allowedMentions: { parse: [] } });
  } catch (error) {
    console.warn(`[Log] Could not post to channel ${id}: ${error.message}`);
  }
}

module.exports = { cfg, embed, card, say, hasRole, staffLevel, isStaff, isGuildStaff, logCard };
