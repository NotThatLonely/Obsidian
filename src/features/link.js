'use strict';
// /link and /info. The player proves ownership by messaging a one-time code to the Minecraft bot.
const crypto = require('node:crypto');
const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { store } = require('../utils/store');
const { getProfile, displayRank, getGuildName } = require('../utils/pika');
const { cfg, embed, say, staffLevel } = require('../utils/ui');

const links = () => store('links');
const pending = new Map(); // code -> { userId, guildId, ign, expires }
const IGN = /^[A-Za-z0-9_]{3,16}$/;
const clean = text => String(text).replace(/§x(?:§[0-9a-f]){6}/gi, '').replace(/§[0-9a-fk-or]/gi, '').trim();

// Anchored at the start of the line so public chat cannot imitate a private message.
const WHISPERS = [
  /^\[?\(?From\s+(?:\[[^\]]{1,24}\]\s*)*([A-Za-z0-9_]{3,16})\)?\]?\s*[:»▏>]\s*(.+)$/i,
  /^\[?(?:\[[^\]]{1,24}\]\s*)*([A-Za-z0-9_]{3,16})\s*(?:->|→|➡|»)\s*(?:me|you)\]?\s*:?\s*(.+)$/i,
  /^(?:\[[^\]]{1,24}\]\s*)*([A-Za-z0-9_]{3,16})\s*(?:▶+|▷+|>>+|»+|->|→|➡)\s*(?:me|you)\s*:\s*(.+)$/i,
  /^(?:\[[^\]]{1,24}\]\s*)*([A-Za-z0-9_]{3,16}) whispers(?: to you)?:\s*(.+)$/i
];

function parseWhisper(line) {
  const custom = cfg().link.whisperPattern;
  if (custom) {
    try { const m = line.match(new RegExp(custom, 'i')); return m ? [m[1], m[2]] : null; }
    catch (error) { console.warn(`[Link] Bad link.whisperPattern: ${error.message}`); }
  }
  for (const pattern of WHISPERS) {
    const m = line.match(pattern);
    if (m) return [m[1], m[2]];
  }
  return null;
}

async function applyRankRoles(member, ign) {
  const map = cfg().link.rankRoles || {};
  const profile = await getProfile(ign);
  const owned = [displayRank(profile).toUpperCase()];
  const me = member.guild.members.me;
  const manageable = id => { const r = member.guild.roles.cache.get(id); return r && !r.managed && r.position < me.roles.highest.position; };
  const wanted = new Set(Object.entries(map).filter(([rank, id]) => id && owned.includes(rank.toUpperCase())).map(([, id]) => id));
  const all = new Set(Object.values(map).filter(Boolean));
  const add = [...wanted].filter(id => manageable(id) && !member.roles.cache.has(id));
  const remove = [...all].filter(id => !wanted.has(id) && manageable(id) && member.roles.cache.has(id));
  if (add.length) await member.roles.add(add, `Linked Minecraft account ${ign}`);
  if (remove.length) await member.roles.remove(remove, `Rank no longer held by ${ign}`);
  return { profile, roles: [...wanted] };
}

async function onMinecraftMessage(client, raw) {
  if (!pending.size) return false;
  const line = clean(raw);
  const whisper = parseWhisper(line);
  if (!whisper) {
    if ([...pending.keys()].some(code => line.includes(code))) console.log(`[Link] A code arrived in an unrecognised format. Set link.whisperPattern for this line: ${line}`);
    return false;
  }
  const [sender, text] = whisper;
  const code = text.trim().toUpperCase();
  const request = pending.get(code);
  if (!request || request.expires < Date.now() || request.ign.toLowerCase() !== sender.toLowerCase()) return false;
  pending.delete(code);

  const db = links();
  // One Minecraft name belongs to one Discord account: the newest proof wins.
  for (const [userId, link] of Object.entries(db.data)) {
    if (link.ign.toLowerCase() === sender.toLowerCase()) delete db.data[userId];
  }
  db.data[request.userId] = { ign: sender, at: Date.now() };
  db.save();

  try {
    const guild = await client.guilds.fetch(request.guildId);
    const member = await guild.members.fetch(request.userId);
    const { profile } = await applyRankRoles(member, sender);
    const card = await linkCard(request.userId, sender, Date.now(), profile);
    let shown = false;
    if (request.interaction) shown = await request.interaction.editReply({ content: '', embeds: [card], allowedMentions: { parse: [] } }).then(() => true).catch(() => false);
    if (!shown) await member.send({ embeds: [card] }).catch(() => {});
  } catch (error) {
    console.warn(`[Link] Linked ${sender}, but the follow-up failed: ${error.message}`);
    if (request.interaction) request.interaction.editReply({ content: `✅ Linked to **${sender}**.` }).catch(() => {});
  }
  return true;
}

// The card shown after linking and by /info.
async function linkCard(userId, ign, at, profile) {
  profile = profile || await getProfile(ign);
  const guildName = await getGuildName().catch(() => null);
  const e = embed('✅ Link Status', [
    `**Discord:** <@${userId}>`,
    `**Username:** \`${ign}\``,
    `**Rank:** ${displayRank(profile)}`,
    `**Bedwars Level:** \`${profile.rank?.level ?? '—'}\``,
    `**Linked Since:** <t:${Math.floor(at / 1000)}:R>`
  ].join('\n'), 'primary').setThumbnail(`https://mc-heads.net/avatar/${encodeURIComponent(ign)}/128`);
  e.setTimestamp(null);
  if (guildName) e.setFooter({ text: `${guildName} Guild` });
  return e;
}

async function link(interaction) {
  if (!cfg().link.enabled) return say(interaction, 'Linking is turned off.');
  const ign = interaction.options.getString('username').trim();
  if (!IGN.test(ign)) return say(interaction, '❌ Enter a valid Minecraft username.');
  for (const [code, request] of pending) {
    if (request.userId === interaction.user.id || request.expires < Date.now()) pending.delete(code);
  }
  const code = crypto.randomBytes(4).toString('hex').toUpperCase();
  pending.set(code, { userId: interaction.user.id, guildId: interaction.guildId, ign, interaction, expires: Date.now() + 600_000 });
  const botName = cfg().minecraft.username;
  return say(interaction, `Join PikaNetwork as **${ign}** and send this within 10 minutes:\n\`\`\`/msg ${botName} ${code}\`\`\`**Important:** the bot sits in **Bedwars Lobby 1**, so join Bedwars lobby 1 first, then send the message. I will DM you once it is verified.`);
}

async function info(interaction) {
  await interaction.deferReply();
  const user = interaction.options.getUser('member') || interaction.user;
  const member = await interaction.guild.members.fetch(user.id).catch(() => null);
  const linked = links().data[user.id];
  const level = staffLevel(member);
  const ladder = cfg().staff.rankRoleIds;
  const staffRole = level >= 0 && ladder[Math.min(level, ladder.length - 1)];
  if (!linked) return interaction.editReply({ embeds: [embed(`Info: ${user.username}`, 'Not linked. Use `/link`.').setThumbnail(user.displayAvatarURL({ size: 128 }))], allowedMentions: { parse: [] } });
  let e;
  try {
    const profile = member ? (await applyRankRoles(member, linked.ign)).profile : await getProfile(linked.ign);
    e = await linkCard(user.id, linked.ign, linked.at, profile);
  } catch (error) {
    e = embed('Link Status', `**Discord:** <@${user.id}>\n**Username:** \`${linked.ign}\`\nCould not load PikaNetwork data: ${error.message}`);
  }
  if (staffRole && member.roles.cache.has(staffRole)) e.addFields({ name: 'Staff rank', value: `<@&${staffRole}>` });
  return interaction.editReply({ embeds: [e], allowedMentions: { parse: [] } });
}

async function unlink(interaction) {
  const target = interaction.options.getUser('member');
  const isMod = interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) || staffLevel(interaction.member) >= 0;
  if (target && target.id !== interaction.user.id && !isMod) return say(interaction, '❌ Only staff can unlink other members.');
  const user = target || interaction.user;
  const db = links();
  const current = db.data[user.id];
  if (!current) return say(interaction, user.id === interaction.user.id ? 'You are not linked.' : `${user.username} is not linked.`);
  delete db.data[user.id];
  db.save();
  const member = await interaction.guild.members.fetch(user.id).catch(() => null);
  const me = interaction.guild.members.me;
  const ids = Object.values(cfg().link.rankRoles || {}).filter(id => id && member?.roles.cache.has(id) && interaction.guild.roles.cache.get(id)?.position < me.roles.highest.position);
  if (ids.length) await member.roles.remove(ids, 'Account unlinked').catch(() => {});
  return say(interaction, `✅ Unlinked **${current.ign}** from ${user.username}.${ids.length ? ' Rank roles removed.' : ''}`);
}

module.exports = {
  onMinecraftMessage,
  parseWhisper,
  commands: [
    { category: 'Minecraft', data: new SlashCommandBuilder().setName('link').setDescription('Link your Minecraft account')
      .addStringOption(o => o.setName('username').setDescription('Your Minecraft username').setRequired(true)), execute: link },
    { category: 'Minecraft', data: new SlashCommandBuilder().setName('info').setDescription('Show linked account and ranks')
      .addUserOption(o => o.setName('member').setDescription('Member to look up')), execute: info },
    { category: 'Minecraft', data: new SlashCommandBuilder().setName('unlink').setDescription('Remove your Minecraft link')
      .addUserOption(o => o.setName('member').setDescription('Staff only: member to unlink')), execute: unlink }
  ]
};
