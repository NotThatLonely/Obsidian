'use strict';
// /link and /info. The player proves ownership by messaging a one-time code to the Minecraft bot.
const crypto = require('node:crypto');
const { SlashCommandBuilder } = require('discord.js');
const { store } = require('../utils/store');
const { getProfile, rankNames } = require('../utils/pika');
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
  const owned = rankNames(profile).map(n => n.toUpperCase());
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
    const { roles } = await applyRankRoles(member, sender);
    await member.send(`✅ Linked to **${sender}**.${roles.length ? ' Your rank roles have been updated.' : ''}`).catch(() => {});
  } catch (error) {
    console.warn(`[Link] Linked ${sender}, but rank roles failed: ${error.message}`);
  }
  return true;
}

async function link(interaction) {
  if (!cfg().link.enabled) return say(interaction, 'Linking is turned off.');
  const ign = interaction.options.getString('username').trim();
  if (!IGN.test(ign)) return say(interaction, '❌ Enter a valid Minecraft username.');
  for (const [code, request] of pending) {
    if (request.userId === interaction.user.id || request.expires < Date.now()) pending.delete(code);
  }
  const code = crypto.randomBytes(4).toString('hex').toUpperCase();
  pending.set(code, { userId: interaction.user.id, guildId: interaction.guildId, ign, expires: Date.now() + 600_000 });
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
  const e = embed(`Info: ${user.username}`).setThumbnail(user.displayAvatarURL({ size: 128 }))
    .addFields({ name: 'Linked account', value: linked ? `**${linked.ign}** (<t:${Math.floor(linked.at / 1000)}:R>)` : 'Not linked. Use `/link`.' });
  if (staffRole && member.roles.cache.has(staffRole)) e.addFields({ name: 'Staff rank', value: `<@&${staffRole}>` });
  if (linked) {
    e.setThumbnail(`https://mc-heads.net/avatar/${encodeURIComponent(linked.ign)}/128`);
    try {
      const profile = member ? (await applyRankRoles(member, linked.ign)).profile : await getProfile(linked.ign);
      e.addFields(
        { name: 'Server ranks', value: rankNames(profile).join(', ') || 'None', inline: true },
        { name: 'Network level', value: String(profile.rank?.level ?? '—'), inline: true },
        { name: 'Guild', value: profile.clan?.name || 'No guild', inline: true }
      );
    } catch (error) {
      e.addFields({ name: 'Server ranks', value: `Could not load: ${error.message}` });
    }
  }
  return interaction.editReply({ embeds: [e], allowedMentions: { parse: [] } });
}

module.exports = {
  onMinecraftMessage,
  parseWhisper,
  commands: [
    { category: 'Minecraft', data: new SlashCommandBuilder().setName('link').setDescription('Link your Minecraft account')
      .addStringOption(o => o.setName('username').setDescription('Your Minecraft username').setRequired(true)), execute: link },
    { category: 'Minecraft', data: new SlashCommandBuilder().setName('info').setDescription('Show linked account and ranks')
      .addUserOption(o => o.setName('member').setDescription('Member to look up')), execute: info }
  ]
};
