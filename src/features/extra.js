'use strict';
// Moderation cases and mass actions, lockdown/panic, utility and community extras.
const { SlashCommandBuilder, PermissionFlagsBits: P, ChannelType } = require('discord.js');
const { store } = require('../utils/store');
const { cfg, embed, say, staffLevel, isStaff, logCard } = require('../utils/ui');
const { parseDuration } = require('./duration');

const cases = () => { const d = store('cases').data; d.next ||= 1; d.list ||= []; return d; };
const saveCases = () => store('cases').save();
const IDS = /\d{15,21}/g;
const admin = m => m?.permissions?.has(P.Administrator);
const mod = m => isStaff(m) || m?.permissions?.has(P.ModerateMembers);
const when = ms => `<t:${Math.floor(ms / 1000)}:d>`;
const opt = (o, n, d, req = true) => o.setName(n).setDescription(d).setRequired(req);

function addCase(interaction, userId, type, reason) {
  const d = cases();
  const row = { id: d.next++, user: userId, type, reason: reason || 'No reason', by: interaction.user.id, at: Date.now(), hidden: false };
  d.list.push(row); saveCases();
  return row;
}
async function log(client, interaction, row, tone = 'warning') {
  await logCard(client, cfg().warnings.logChannelId, {
    author: `MODERATION • ${row.type.toUpperCase()}`, title: `Case #${row.id}: ${row.type}`, description: `<@${row.user}> (${row.user})`, tone,
    fields: [['🛠 By', `<@${row.by}>`], ['📝 Reason', row.reason, false]]
  });
}
// A moderator cannot act on the owner, themselves, a bot-equal role, or an equal/higher rank.
function blocked(interaction, member) {
  if (!member) return null;
  if (member.id === interaction.user.id) return 'You cannot act on yourself.';
  if (member.id === interaction.guild.ownerId) return 'You cannot act on the server owner.';
  if (staffLevel(member) >= 0 && staffLevel(member) >= staffLevel(interaction.member)) return 'You cannot act on an equal or higher rank.';
  if (interaction.guild.ownerId !== interaction.user.id && member.roles.highest.position >= interaction.member.roles.highest.position) return 'You cannot act on an equal or higher role.';
  return null;
}
const ids = text => [...new Set(String(text).match(IDS) || [])];
const fail = (i, t) => say(i, `❌ ${t}`);

// ------------------------------------------------------------------ /moderation
const MS = { mute: 'Muted', forcemute: 'Muted (by ID)' };
async function moderation(interaction, client) {
  const sub = interaction.options.getSubcommand();
  const g = interaction.guild;
  const user = interaction.options.getUser('user');
  const reason = interaction.options.getString('reason') || 'No reason';
  await interaction.deferReply({ flags: 64 });
  const reply = t => interaction.editReply({ content: t, allowedMentions: { parse: [] } });
  const target = user ? await g.members.fetch(user.id).catch(() => null) : null;
  const needMember = () => { if (!target) throw new Error('That user is not in this server. Use the force variant with their ID.'); const b = blocked(interaction, target); if (b) throw new Error(b); };

  switch (sub) {
    case 'warn': {
      if (user.bot) throw new Error('You cannot warn a bot.'); needMember();
      const row = addCase(interaction, user.id, 'Warn', reason);
      await user.send(`⚠️ You were warned in **${g.name}**: ${reason}`).catch(() => {});
      await log(client, interaction, row); return reply(`✅ Case #${row.id}: warned ${user}.`);
    }
    case 'mute': {
      needMember();
      const ms = parseDuration(interaction.options.getString('duration'));
      if (!ms) throw new Error('Use a duration such as 30m, 2h or 1d.');
      if (ms > 28 * 86400_000) throw new Error('Mutes cannot be longer than 28 days.');
      if (!target.moderatable) throw new Error('I cannot mute that member (check role order).');
      await target.timeout(ms, reason);
      const row = addCase(interaction, user.id, 'Mute', `${reason} (${interaction.options.getString('duration')})`);
      await log(client, interaction, row); return reply(`✅ Case #${row.id}: muted ${user} until <t:${Math.floor((Date.now() + ms) / 1000)}:f>.`);
    }
    case 'unmute': {
      needMember(); await target.timeout(null, reason);
      const row = addCase(interaction, user.id, 'Unmute', reason); await log(client, interaction, row, 'success');
      return reply(`✅ Case #${row.id}: unmuted ${user}.`);
    }
    case 'kick': {
      needMember(); if (!target.kickable) throw new Error('I cannot kick that member (check role order).');
      await user.send(`You were kicked from **${g.name}**: ${reason}`).catch(() => {});
      await target.kick(reason); const row = addCase(interaction, user.id, 'Kick', reason); await log(client, interaction, row);
      return reply(`✅ Case #${row.id}: kicked ${user}.`);
    }
    case 'ban': {
      if (target) { needMember(); if (!target.bannable) throw new Error('I cannot ban that member (check role order).'); }
      await user.send(`You were banned from **${g.name}**: ${reason}`).catch(() => {});
      await g.members.ban(user.id, { reason, deleteMessageSeconds: 0 }); const row = addCase(interaction, user.id, 'Ban', reason); await log(client, interaction, row, 'danger');
      return reply(`✅ Case #${row.id}: banned ${user}.`);
    }
    case 'unban': case 'forceunban': {
      const id = ids(interaction.options.getString('id'))[0]; if (!id) throw new Error('Give a valid user ID.');
      await g.bans.remove(id, reason); const row = addCase(interaction, id, 'Unban', reason); await log(client, interaction, row, 'success');
      return reply(`✅ Case #${row.id}: unbanned <@${id}>.`);
    }
    case 'forceban': {
      const id = ids(interaction.options.getString('id'))[0]; if (!id) throw new Error('Give a valid user ID.');
      const m = await g.members.fetch(id).catch(() => null); if (m) { const b = blocked(interaction, m); if (b) throw new Error(b); }
      await g.members.ban(id, { reason }); const row = addCase(interaction, id, 'Ban', `${reason} (by ID)`); await log(client, interaction, row, 'danger');
      return reply(`✅ Case #${row.id}: banned <@${id}>.`);
    }
    case 'forcemute': {
      const id = ids(interaction.options.getString('id'))[0]; if (!id) throw new Error('Give a valid user ID.');
      const ms = parseDuration(interaction.options.getString('duration')); if (!ms || ms > 28 * 86400_000) throw new Error('Use a duration up to 28d.');
      const m = await g.members.fetch(id).catch(() => null);
      if (m) { const b = blocked(interaction, m); if (b) throw new Error(b); await m.timeout(ms, reason); }
      else { const p = store('pendingmutes'); p.data[id] = { until: Date.now() + ms, reason }; p.save(); }
      const row = addCase(interaction, id, 'Mute', `${reason} (by ID)`); await log(client, interaction, row);
      return reply(`✅ Case #${row.id}: ${m ? 'muted' : 'will mute on join'} <@${id}>.`);
    }
    case 'forceunmute': {
      const id = ids(interaction.options.getString('id'))[0]; if (!id) throw new Error('Give a valid user ID.');
      const m = await g.members.fetch(id).catch(() => null); if (m) await m.timeout(null, reason);
      const p = store('pendingmutes'); delete p.data[id]; p.save();
      const row = addCase(interaction, id, 'Unmute', reason); await log(client, interaction, row, 'success');
      return reply(`✅ Case #${row.id}: unmuted <@${id}>.`);
    }
    case 'note': {
      const row = addCase(interaction, user.id, 'Note', reason); return reply(`📝 Case #${row.id}: note added for ${user}.`);
    }
    case 'addcase': {
      const row = addCase(interaction, user.id, interaction.options.getString('type'), reason); await log(client, interaction, row);
      return reply(`✅ Case #${row.id} added for ${user}.`);
    }
    case 'case': case 'deletecase': case 'hidecase': case 'unhidecase': case 'update': {
      const d = cases(); const id = interaction.options.getInteger('id'); const row = d.list.find(c => c.id === id);
      if (!row) throw new Error('No case with that number.');
      if (sub === 'case') return interaction.editReply({ embeds: [caseEmbed(row)], allowedMentions: { parse: [] } });
      if (sub === 'deletecase') d.list.splice(d.list.indexOf(row), 1);
      if (sub === 'hidecase') row.hidden = true;
      if (sub === 'unhidecase') row.hidden = false;
      if (sub === 'update') row.reason = interaction.options.getString('reason');
      saveCases(); return reply(`✅ Case #${id} ${sub === 'update' ? 'updated' : sub.replace('case', '') + 'd'}.`.replace('hided', 'hidden').replace('unhided', 'unhidden'));
    }
    case 'cases': {
      const list = cases().list.filter(c => c.user === user.id && (!c.hidden || mod(interaction.member)));
      if (!list.length) return reply(`${user.username} has no cases.`);
      return interaction.editReply({ embeds: [embed(`Cases for ${user.username} (${list.length})`, list.slice(-15).reverse().map(lineOf).join('\n'), 'warning')], allowedMentions: { parse: [] } });
    }
    case 'view-cases': {
      const list = cases().list; if (!list.length) return reply('No cases yet.');
      return interaction.editReply({ embeds: [embed(`Latest cases (${list.length} total)`, list.slice(-15).reverse().map(c => `${lineOf(c)} <@${c.user}>`).join('\n'), 'warning')], allowedMentions: { parse: [] } });
    }
    case 'view-bans': {
      const bans = await g.bans.fetch(); if (!bans.size) return reply('Nobody is banned.');
      return interaction.editReply({ embeds: [embed(`Banned users (${bans.size})`, [...bans.values()].slice(0, 25).map(b => `**${b.user.username}** (${b.user.id}): ${(b.reason || 'No reason').slice(0, 80)}`).join('\n'), 'danger')] });
    }
    case 'view-mutes': {
      const members = await g.members.fetch(); const now = Date.now();
      const muted = [...members.values()].filter(m => m.communicationDisabledUntilTimestamp > now);
      const pending = Object.entries(store('pendingmutes').data).filter(([, v]) => v.until > now);
      if (!muted.length && !pending.length) return reply('Nobody is muted.');
      const lines = [...muted.slice(0, 25).map(m => `${m} until <t:${Math.floor(m.communicationDisabledUntilTimestamp / 1000)}:R>`), ...pending.slice(0, 10).map(([id, v]) => `<@${id}> (not in server) until <t:${Math.floor(v.until / 1000)}:R>`)];
      return interaction.editReply({ embeds: [embed(`Active mutes (${muted.length + pending.length})`, lines.join('\n'))], allowedMentions: { parse: [] } });
    }
    case 'clear-mutes': {
      const p = store('pendingmutes'); let n = 0;
      for (const [id, v] of Object.entries(p.data)) if (v.until <= Date.now()) { delete p.data[id]; n++; }
      p.save(); return reply(`✅ Cleared ${n} expired mute record(s). Discord removes expired timeouts by itself.`);
    }
    case 'massban': case 'massmute': case 'massunban': {
      const list = ids(interaction.options.getString('users')); if (!list.length) throw new Error('Paste user IDs or mentions.');
      if (list.length > 25) throw new Error('At most 25 users at a time.');
      const ms = sub === 'massmute' ? parseDuration(interaction.options.getString('duration')) : 0;
      if (sub === 'massmute' && (!ms || ms > 28 * 86400_000)) throw new Error('Use a duration up to 28d.');
      let ok = 0; const bad = [];
      for (const id of list) {
        try {
          const m = await g.members.fetch(id).catch(() => null);
          if (m) { const b = blocked(interaction, m); if (b) throw new Error(b); }
          if (sub === 'massban') await g.members.ban(id, { reason });
          else if (sub === 'massunban') await g.bans.remove(id, reason);
          else { if (!m) throw new Error('not in server'); await m.timeout(ms, reason); }
          addCase(interaction, id, sub === 'massban' ? 'Ban' : sub === 'massunban' ? 'Unban' : 'Mute', `${reason} (mass)`); ok++;
        } catch (e) { bad.push(`${id}: ${e.message}`); }
      }
      await logCard(client, cfg().warnings.logChannelId, { author: `MODERATION • ${sub.toUpperCase()}`, title: `${sub}: ${ok}/${list.length}`, description: reason, fields: [['🛠 By', `<@${interaction.user.id}>`]] });
      return reply(`✅ Done for ${ok}/${list.length}.${bad.length ? `\n${bad.slice(0, 8).join('\n')}` : ''}`);
    }
    default: throw new Error('Unknown subcommand.');
  }
}
const lineOf = c => `**#${c.id}** ${c.type}${c.hidden ? ' (hidden)' : ''} ${when(c.at)}: ${c.reason.slice(0, 90)}`;
const caseEmbed = c => embed(`Case #${c.id}: ${c.type}`, null, 'warning').addFields(
  { name: 'User', value: `<@${c.user}> (${c.user})`, inline: true }, { name: 'By', value: `<@${c.by}>`, inline: true },
  { name: 'Date', value: `<t:${Math.floor(c.at / 1000)}:f>`, inline: true }, { name: 'Reason', value: c.reason.slice(0, 1000) });

function modBuilder() {
  const b = new SlashCommandBuilder().setName('moderation').setDescription('Moderation tools and cases').setDefaultMemberPermissions(P.ModerateMembers);
  const sub = (name, desc, fn) => b.addSubcommand(s => { s.setName(name).setDescription(desc); fn?.(s); return s; });
  const user = s => s.addUserOption(o => opt(o, 'user', 'Member'));
  const reason = s => s.addStringOption(o => opt(o, 'reason', 'Reason', false).setMaxLength(400));
  const dur = s => s.addStringOption(o => opt(o, 'duration', 'e.g. 30m, 2h, 1d'));
  const id = s => s.addStringOption(o => opt(o, 'id', 'User ID'));
  const num = s => s.addIntegerOption(o => opt(o, 'id', 'Case number').setMinValue(1));
  sub('warn', 'Warn a user', s => { user(s); reason(s); });
  sub('mute', 'Mute (timeout) a user', s => { user(s); dur(s); reason(s); });
  sub('unmute', 'Unmute a user', s => { user(s); reason(s); });
  sub('kick', 'Kick a user from the server', s => { user(s); reason(s); });
  sub('ban', 'Ban a user from the server', s => { user(s); reason(s); });
  sub('unban', 'Unban a user', s => { id(s); reason(s); });
  sub('forceban', 'Ban a user not in the server by ID', s => { id(s); reason(s); });
  sub('forcemute', 'Mute a user not in the server by ID', s => { id(s); dur(s); reason(s); });
  sub('forceunmute', 'Unmute a user not in the server by ID', s => { id(s); reason(s); });
  sub('note', 'Add a note to a user', s => { user(s); s.addStringOption(o => opt(o, 'reason', 'Note').setMaxLength(400)); });
  sub('case', 'View a specific case', num);
  sub('cases', 'List cases for a user', user);
  sub('addcase', 'Manually add a case to a user', s => { user(s); s.addStringOption(o => opt(o, 'type', 'Case type (Warn, Mute, Ban, ...)').setMaxLength(20)); s.addStringOption(o => opt(o, 'reason', 'Reason').setMaxLength(400)); });
  sub('deletecase', 'Delete a case', num);
  sub('hidecase', 'Hide a case from public view', num);
  sub('unhidecase', 'Unhide a case', num);
  sub('update', "Update a case's reason", s => { num(s); s.addStringOption(o => opt(o, 'reason', 'New reason').setMaxLength(400)); });
  sub('massban', 'Ban multiple users at once', s => { s.addStringOption(o => opt(o, 'users', 'IDs or mentions, up to 25')); reason(s); });
  sub('massmute', 'Mute multiple users at once', s => { s.addStringOption(o => opt(o, 'users', 'IDs or mentions, up to 25')); dur(s); reason(s); });
  sub('massunban', 'Unban multiple users at once', s => { s.addStringOption(o => opt(o, 'users', 'IDs, up to 25')); reason(s); });
  sub('view-mutes', 'List all active mutes');
  sub('view-bans', 'List all banned users');
  sub('view-cases', 'View the latest moderation cases');
  sub('clear-mutes', 'Clear expired mute records');
  return b;
}

// Applies saved "mute by ID" records when that user joins.
async function onJoin(member) {
  const p = store('pendingmutes'); const rec = p.data[member.id];
  if (!rec) return;
  delete p.data[member.id]; p.save();
  if (rec.until > Date.now() && member.moderatable) await member.timeout(rec.until - Date.now(), rec.reason).catch(() => {});
}

// ------------------------------------------------------------------ lockdown / panic / slowmode / nick / role
const textual = c => c && [ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(c.type);
async function lockdown(interaction) {
  const channel = interaction.options.getChannel('channel') || interaction.channel;
  if (!textual(channel)) return fail(interaction, 'Pick a text channel.');
  const everyone = interaction.guild.roles.everyone;
  const locked = channel.permissionOverwrites.cache.get(everyone.id)?.deny.has(P.SendMessages);
  await channel.permissionOverwrites.edit(everyone, { SendMessages: locked ? null : false }, { reason: `Lockdown by ${interaction.user.tag}` });
  return say(interaction, locked ? `🔓 ${channel} is unlocked.` : `🔒 ${channel} is locked.`);
}
async function panic(interaction) {
  const sub = interaction.options.getSubcommand(); const g = interaction.guild; const st = store('panic');
  await interaction.deferReply({ flags: 64 });
  const everyone = g.roles.everyone;
  if (sub === 'activate') {
    if (st.data.active) return say(interaction, '❌ Panic mode is already active.');
    const saved = {};
    for (const c of g.channels.cache.values()) {
      if (!textual(c) || !c.manageable) continue;
      const ow = c.permissionOverwrites.cache.get(everyone.id);
      saved[c.id] = ow?.deny.has(P.SendMessages) ? 'deny' : ow?.allow.has(P.SendMessages) ? 'allow' : 'none';
      if (saved[c.id] !== 'deny') await c.permissionOverwrites.edit(everyone, { SendMessages: false }, { reason: 'Panic mode' }).catch(() => {});
    }
    Object.assign(st.data, { active: true, saved, verification: g.verificationLevel, by: interaction.user.id, at: Date.now() }); st.save();
    await g.setVerificationLevel(4, 'Panic mode').catch(() => {});
    return say(interaction, `🚨 Panic mode is on: ${Object.keys(saved).length} channels locked, verification set to the highest level. Use \`/panic lift\` to restore.`);
  }
  if (!st.data.active) return say(interaction, '❌ Panic mode is not active.');
  for (const [id, was] of Object.entries(st.data.saved || {})) {
    const c = g.channels.cache.get(id); if (!c) continue;
    if (was === 'deny') continue;
    await c.permissionOverwrites.edit(everyone, { SendMessages: was === 'allow' ? true : null }, { reason: 'Panic mode lifted' }).catch(() => {});
  }
  await g.setVerificationLevel(st.data.verification ?? 1, 'Panic mode lifted').catch(() => {});
  for (const k of Object.keys(st.data)) delete st.data[k]; st.save();
  return say(interaction, '✅ Panic mode lifted. Channels and verification are back to how they were.');
}
async function slowmode(interaction) {
  const channel = interaction.options.getChannel('channel') || interaction.channel;
  if (!channel?.setRateLimitPerUser) return fail(interaction, 'Pick a text channel.');
  const raw = interaction.options.getString('duration').trim();
  const sec = raw === '0' ? 0 : Math.round((parseDuration(raw) || 0) / 1000);
  if (raw !== '0' && !sec) return fail(interaction, 'Use 5s, 2m, 1h or 0 to turn it off.');
  if (sec > 21600) return fail(interaction, 'The maximum is 6 hours.');
  await channel.setRateLimitPerUser(sec, `By ${interaction.user.tag}`);
  return say(interaction, sec ? `🐢 Slowmode in ${channel} is ${sec}s.` : `✅ Slowmode in ${channel} is off.`);
}
async function nick(interaction) {
  const m = interaction.options.getMember('user'); if (!m) return fail(interaction, 'Member not found.');
  const b = blocked(interaction, m); if (b) return fail(interaction, b);
  if (!m.manageable) return fail(interaction, 'I cannot change that nickname (check role order).');
  await m.setNickname(interaction.options.getSubcommand() === 'set' ? interaction.options.getString('nickname') : null, `By ${interaction.user.tag}`);
  return say(interaction, `✅ Updated the nickname of ${m}.`);
}
async function role(interaction) {
  const sub = interaction.options.getSubcommand(); const r = interaction.options.getRole('role');
  const me = interaction.guild.members.me;
  if (!r || r.managed || r.id === interaction.guild.id || r.position >= me.roles.highest.position) return fail(interaction, 'I cannot assign that role (check role order).');
  if (interaction.guild.ownerId !== interaction.user.id && r.position >= interaction.member.roles.highest.position) return fail(interaction, 'That role is not below your highest role.');
  await interaction.deferReply({ flags: 64 });
  if (sub === 'add' || sub === 'remove') {
    const targets = (interaction.options.getString('users') ? ids(interaction.options.getString('users')) : [interaction.options.getUser('user')?.id]).filter(Boolean).slice(0, 25);
    if (!targets.length) return fail(interaction, 'Pick a user, or paste IDs in "users".');
    let ok = 0;
    for (const id of targets) { const m = await interaction.guild.members.fetch(id).catch(() => null); if (!m) continue; try { await (sub === 'add' ? m.roles.add(r) : m.roles.remove(r)); ok++; } catch { /* skip */ } }
    return say(interaction, `✅ ${sub === 'add' ? 'Added' : 'Removed'} ${r.name} for ${ok}/${targets.length} member(s).`);
  }
  const mode = interaction.options.getString('action'); const bots = sub === 'allbots';
  const members = [...(await interaction.guild.members.fetch()).values()].filter(m => m.user.bot === bots && (mode === 'add' ? !m.roles.cache.has(r.id) : m.roles.cache.has(r.id)));
  if (members.length > 2000) return fail(interaction, 'That is more than 2000 members; do it in smaller groups.');
  let ok = 0;
  for (const m of members) { try { await (mode === 'add' ? m.roles.add(r) : m.roles.remove(r)); ok++; } catch { /* skip */ } await new Promise(res => setTimeout(res, 350)); }
  return say(interaction, `✅ Done for ${ok}/${members.length} ${bots ? 'bot' : 'human'} member(s).`);
}

// ------------------------------------------------------------------ utility
async function avatar(interaction) {
  const u = interaction.options.getUser('user') || interaction.user;
  return say(interaction, '', { embeds: [embed(`${u.username}'s avatar`).setImage(u.displayAvatarURL({ size: 1024 }))] });
}
async function skin(interaction) {
  const name = interaction.options.getString('username');
  if (!/^[A-Za-z0-9_]{1,16}$/.test(name)) return fail(interaction, 'That is not a valid Minecraft username.');
  return say(interaction, '', { embeds: [embed(`${name}'s skin`).setImage(`https://mc-heads.net/body/${name}/right`).setThumbnail(`https://mc-heads.net/avatar/${name}/128`)] });
}
async function snipe(interaction) {
  const sub = interaction.options.getSubcommand(); const db = store('snipe'); const list = db.data[interaction.user.id] ||= [];
  const name = interaction.options.getString('username');
  if (sub === 'list') return say(interaction, list.length ? `🎯 Your snipe list (${list.length}):\n${list.map(n => `• ${n}`).join('\n')}` : 'Your snipe list is empty.');
  if (!/^[A-Za-z0-9_]{1,16}$/.test(name)) return fail(interaction, 'That is not a valid Minecraft username.');
  const i = list.findIndex(n => n.toLowerCase() === name.toLowerCase());
  if (sub === 'add') { if (i >= 0) return fail(interaction, 'Already on your list.'); if (list.length >= 50) return fail(interaction, 'Your list is full (50).'); list.push(name); }
  else { if (i < 0) return fail(interaction, 'Not on your list.'); list.splice(i, 1); }
  db.save(); return say(interaction, `✅ ${sub === 'add' ? 'Added' : 'Removed'} **${name}**.`);
}
async function friend(interaction) {
  await interaction.deferReply({ flags: 64 });
  let name = interaction.options.getString('username');
  if (!name) { const linked = store('links').data[interaction.user.id]; name = linked?.ign || linked?.username || (typeof linked === 'string' ? linked : null); }
  if (!name) return fail(interaction, 'Give a username, or use /link first.');
  const profile = await require('../utils/pika').getProfile(name);
  const friends = (profile.friends || []).map(f => typeof f === 'string' ? f : f?.username || f?.name).filter(Boolean);
  if (!friends.length) return say(interaction, `${profile.username || name} has no friends listed (or their list is private).`);
  return say(interaction, '', { embeds: [embed(`${profile.username || name}'s friends (${friends.length})`, friends.slice(0, 60).join(', '))] });
}
async function boosters(interaction) {
  await interaction.deferReply();
  const members = (await interaction.guild.members.fetch()).filter(m => m.premiumSince).sort((a, b) => a.premiumSinceTimestamp - b.premiumSinceTimestamp);
  const body = members.size ? [...members.values()].slice(0, 30).map(m => `${m} since ${when(m.premiumSinceTimestamp)}`).join('\n') : 'Nobody is boosting yet.';
  return interaction.editReply({ embeds: [embed(`Boosters (${members.size})`, body)], allowedMentions: { parse: [] } });
}
async function setbirthday(interaction) {
  const m = /^(\d{1,2})-(\d{1,2})$/.exec(interaction.options.getString('date').trim());
  const mo = Number(m?.[1]); const d = Number(m?.[2]);
  if (!m || mo < 1 || mo > 12 || d < 1 || d > new Date(2024, mo, 0).getDate()) return fail(interaction, 'Use MM-DD, for example 04-15.');
  const db = store('birthdays'); db.data[interaction.user.id] = `${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`; db.save();
  return say(interaction, `🎂 Birthday saved: ${db.data[interaction.user.id]}.`);
}
async function runBirthdays(client) {
  const c = cfg().community?.birthdayChannelId; if (!c) return;
  const db = store('birthdays'); const now = new Date(Date.now() + 5.5 * 3600_000); // India time
  const key = `${String(now.getUTCMonth() + 1).padStart(2, '0')}-${String(now.getUTCDate()).padStart(2, '0')}`;
  const today = now.toISOString().slice(0, 10); const state = store('birthdaystate');
  if (state.data.last === today) return;
  state.data.last = today; state.save();
  const people = Object.entries(db.data).filter(([, v]) => v === key).map(([id]) => `<@${id}>`);
  if (!people.length) return;
  const ch = await client.channels.fetch(c).catch(() => null);
  await ch?.send({ content: `🎉 Happy birthday ${people.join(', ')}!`, allowedMentions: { users: people.map(p => p.replace(/\D/g, '')) } }).catch(() => {});
}
async function media(interaction) {
  const c = cfg().community || {}; const roleId = c.mediaRoleId; const chId = c.mediaChannelId;
  if (!roleId || !chId) return fail(interaction, 'Ask an admin to set community.mediaRoleId and community.mediaChannelId in config.js.');
  const st = store('media'); const staff = admin(interaction.member) || isStaff(interaction.member);
  if (interaction.options.getBoolean('reset')) { if (!staff) return fail(interaction, 'Staff only.'); st.data.last = 0; st.save(); return say(interaction, '✅ Media ping cooldown cleared.'); }
  if (!staff && !interaction.member.roles.cache.has(roleId)) return fail(interaction, 'You need the media role.');
  const wait = (c.mediaCooldownMinutes || 60) * 60_000 - (Date.now() - (st.data.last || 0));
  if (wait > 0 && !staff) return fail(interaction, `Try again <t:${Math.floor((Date.now() + wait) / 1000)}:R>.`);
  const ch = await interaction.client.channels.fetch(chId).catch(() => null);
  if (!ch) return fail(interaction, 'Media channel not found.');
  await ch.send({ content: `<@&${roleId}> new media from ${interaction.user}!`, allowedMentions: { roles: [roleId] } });
  st.data.last = Date.now(); st.save(); return say(interaction, '✅ Pinged the media role.');
}
const credits = i => say(i, '', { embeds: [embed('Credits', 'Obsidian is made with ❤️ by **NotThatLonely**.\n[obsidian-bot.pages.dev](https://obsidian-bot.pages.dev) · [GitHub](https://github.com/NotThatLonely/Obsidian)\nInspired by Tryh4rds. PikaNetwork data comes from the public PikaNetwork API.')] });
const dashboard = i => say(i, '', { embeds: [embed('Dashboard', 'Manage this bot at https://obsidian-bot.pages.dev/app')] });
const LINKS = { main: ['Website', 'https://pika-network.net'], stats: ['Stats', 'https://stats.pika-network.net'], bans: ['Ban list', 'https://pika-network.net/bans'], store: ['Store', 'https://store.pika-network.net'] };
const pikanetwork = i => { const [n, u] = LINKS[i.options.getString('topic')] || LINKS.main; return say(i, `**${n}**: ${u}`); };

// /command disable|enable|list and /estimate
const disabled = () => { const d = store('disabled').data; d.list ||= []; return d.list; };
const isDisabled = name => disabled().includes(name);
async function command(interaction, client) {
  const sub = interaction.options.getSubcommand(); const name = interaction.options.getString('name')?.replace(/^\//, '').toLowerCase();
  const d = store('disabled'); disabled();
  if (sub === 'list') return say(interaction, d.data.list.length ? `Disabled: ${d.data.list.map(n => `\`/${n}\``).join(', ')}` : 'No commands are disabled.');
  if (['command', 'help'].includes(name)) return fail(interaction, 'That command cannot be disabled.');
  if (!require('../slash').buildCommands(client).some(c => c.name === name)) return fail(interaction, 'No such command.');
  const i = d.data.list.indexOf(name);
  if (sub === 'disable') { if (i < 0) d.data.list.push(name); } else if (i >= 0) d.data.list.splice(i, 1);
  d.save(); return say(interaction, `✅ \`/${name}\` ${sub === 'disable' ? 'disabled' : 'enabled'}.`);
}
const times = new Map();
function recordTime(name, ms) { const t = times.get(name) || { n: 0, avg: 0 }; t.avg = (t.avg * t.n + ms) / (t.n + 1); t.n++; times.set(name, t); }
async function estimate(interaction) {
  if (interaction.options.getSubcommand() === 'reset') { times.clear(); return say(interaction, '✅ Timing estimates reset.'); }
  return say(interaction, times.size ? [...times].map(([k, v]) => `\`/${k}\`: ${Math.round(v.avg)} ms avg (${v.n} runs)`).join('\n').slice(0, 1900) : 'No timings recorded yet.');
}
async function refresh(interaction) {
  for (const f of ['practice', 'gstats', 'stats']) { try { require(`../stats/${f}`).clearCache?.(); } catch { /* optional */ } }
  return say(interaction, '✅ Cached leaderboard data will be fetched fresh on the next use.');
}

// /messages and /xpadmin use the XP add-on's records
const levels = (client, guildId, userId) => client.legacyAddons?.getLevelRecord(guildId, userId);
async function messages(interaction, client) {
  const add = client.legacyAddons; if (!add) return fail(interaction, 'The XP add-on is off.');
  const sub = interaction.options.getSubcommand(); const u = interaction.options.getUser('user') || interaction.user;
  const rec = levels(client, interaction.guildId, u.id);
  if (sub === 'view') return say(interaction, `💬 ${u.username} has sent **${Number(rec.messages || 0).toLocaleString('en-US')}** messages.`);
  if (!admin(interaction.member)) return fail(interaction, 'Administrator only.');
  const n = interaction.options.getInteger('amount');
  if (sub === 'set') rec.messages = n; else if (sub === 'remove') rec.messages = Math.max(0, (rec.messages || 0) - n); else rec.messages = 0;
  await add.files.levels.save(); return say(interaction, `✅ ${u.username} now has ${rec.messages} messages.`);
}
async function xpadmin(interaction, client) {
  const add = client.legacyAddons; if (!add) return fail(interaction, 'The XP add-on is off.');
  const sub = interaction.options.getSubcommand();
  if (sub === 'reset-server') { add.levels[interaction.guildId] = {}; await add.files.levels.save(); return say(interaction, '✅ Reset all XP in this server.'); }
  const u = interaction.options.getUser('user'); const rec = levels(client, interaction.guildId, u.id); const n = interaction.options.getInteger('amount') || 0;
  if (sub === 'add') rec.xp = (rec.xp || 0) + n; else if (sub === 'remove') rec.xp = Math.max(0, (rec.xp || 0) - n); else if (sub === 'set') rec.xp = n; else rec.xp = 0;
  await add.files.levels.save(); return say(interaction, `✅ ${u.username} now has ${rec.xp} XP (level ${add.getLevel(rec.xp).level}).`);
}
const rank = (i, client) => client.legacyAddons ? client.legacyAddons.commandRank(i) : fail(i, 'The XP add-on is off.');

// /signup
async function signup(interaction) {
  const sub = interaction.options.getSubcommand(); const db = store('signup'); const d = db.data; d.regs ||= {}; if (d.open === undefined) d.open = true;
  if (sub === 'register') {
    if (!d.open) return fail(interaction, 'Signups are closed.');
    if (d.regs[interaction.user.id]) return fail(interaction, 'You are already registered.');
    const duo = interaction.options.getUser('duo'); const ign = interaction.options.getString('username'); const duoIgn = interaction.options.getString('duo_username');
    if (duo.id === interaction.user.id || duo.bot) return fail(interaction, 'Pick a different person as your duo.');
    if (d.regs[duo.id] || Object.values(d.regs).some(r => r.duo === duo.id)) return fail(interaction, 'That person is already registered.');
    for (const n of [ign, duoIgn]) if (!/^[A-Za-z0-9_]{1,16}$/.test(n)) return fail(interaction, 'Usernames must be valid Minecraft names.');
    d.regs[interaction.user.id] = { duo: duo.id, ign, duoIgn, at: Date.now() }; db.save();
    return say(interaction, `✅ Registered ${ign} and ${duoIgn}.`);
  }
  if (sub === 'list') return say(interaction, Object.values(d.regs).length ? Object.entries(d.regs).map(([id, r]) => `<@${id}> ${r.ign} + <@${r.duo}> ${r.duoIgn}`).join('\n').slice(0, 1900) : 'Nobody has registered.');
  if (sub === 'remove') { const u = interaction.options.getUser('user'); const key = d.regs[u.id] ? u.id : Object.keys(d.regs).find(k => d.regs[k].duo === u.id); if (!key) return fail(interaction, 'No registration found.'); delete d.regs[key]; }
  if (sub === 'close') d.open = false; if (sub === 'open') d.open = true; if (sub === 'reset') d.regs = {};
  db.save(); return say(interaction, `✅ Signups ${sub === 'close' ? 'closed' : sub === 'open' ? 'open' : sub === 'reset' ? 'reset' : 'updated'}.`);
}

// ------------------------------------------------------------------ registry
const make = (n, d) => new SlashCommandBuilder().setName(n).setDescription(d);
const ch = o => o.addChannelOption(c => c.setName('channel').setDescription('Channel (default: this one)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement));
const staffOnly = isStaff; const adminOnly = admin; const everyone = () => true;
const c = (category, data, execute, can = everyone) => ({ category, data, execute, can });
const sub = (b, name, desc, fn) => b.addSubcommand(s => { s.setName(name).setDescription(desc); fn?.(s); return s; });

const commands = [
  c('Moderation', modBuilder(), moderation, staffOnly),
  c('Moderation', ch(make('lockdown', 'Lock or unlock a channel').setDefaultMemberPermissions(P.ManageChannels)), lockdown, m => isStaff(m) || m.permissions.has(P.ManageChannels)),
  c('Moderation', (() => { const b = make('panic', 'Emergency server lockdown').setDefaultMemberPermissions(P.Administrator); sub(b, 'activate', 'Lock every text channel and raise verification'); sub(b, 'lift', 'Restore normal settings'); return b; })(), panic, adminOnly),
  c('Moderation', ch(make('slowmode', 'Set channel slowmode').setDefaultMemberPermissions(P.ManageChannels).addStringOption(o => opt(o, 'duration', '5s, 2m, 1h or 0 to disable'))), slowmode, m => isStaff(m) || m.permissions.has(P.ManageChannels)),
  c('Moderation', (() => { const b = make('nick', 'Manage nicknames').setDefaultMemberPermissions(P.ManageNicknames); sub(b, 'set', 'Set a nickname', s => { s.addUserOption(o => opt(o, 'user', 'Member')); s.addStringOption(o => opt(o, 'nickname', 'New nickname').setMaxLength(32)); }); sub(b, 'reset', 'Reset a nickname', s => s.addUserOption(o => opt(o, 'user', 'Member'))); return b; })(), nick, m => isStaff(m) || m.permissions.has(P.ManageNicknames)),
  c('Moderation', (() => { const b = make('role', 'Add or remove roles').setDefaultMemberPermissions(P.ManageRoles);
    for (const a of ['add', 'remove']) sub(b, a, `${a === 'add' ? 'Add a role to' : 'Remove a role from'} members`, s => { s.addRoleOption(o => opt(o, 'role', 'Role')); s.addUserOption(o => opt(o, 'user', 'Member', false)); s.addStringOption(o => opt(o, 'users', 'Several IDs or mentions (up to 25)', false)); });
    for (const a of ['allhumans', 'allbots']) sub(b, a, `Add or remove a role for all ${a === 'allbots' ? 'bot' : 'human'} members`, s => { s.addRoleOption(o => opt(o, 'role', 'Role')); s.addStringOption(o => opt(o, 'action', 'add or remove').addChoices({ name: 'add', value: 'add' }, { name: 'remove', value: 'remove' })); });
    return b; })(), role, m => isStaff(m) || m.permissions.has(P.ManageRoles)),
  c('Statistics', make('avatar', "View a user's avatar").addUserOption(o => opt(o, 'user', 'User', false)), avatar),
  c('Statistics', make('skin', 'Show the full skin of a player').addStringOption(o => opt(o, 'username', 'Minecraft username')), skin),
  c('Statistics', make('friend', 'Show the friend list of a PikaNetwork player').addStringOption(o => opt(o, 'username', 'Minecraft username (default: your linked account)', false)), friend),
  c('Statistics', (() => { const b = make('snipe', 'Keep a personal list of players to snipe'); sub(b, 'add', 'Add a username', s => s.addStringOption(o => opt(o, 'username', 'Minecraft username'))); sub(b, 'remove', 'Remove a username', s => s.addStringOption(o => opt(o, 'username', 'Minecraft username'))); sub(b, 'list', 'Show your list'); return b; })(), snipe),
  c('Statistics', make('rank', "View a user's level and XP").addUserOption(o => opt(o, 'member', 'Member', false)), rank),
  c('Community', make('boosters', "Show who's boosting the server"), boosters),
  c('Community', make('setbirthday', 'Set your birthday (MM-DD, no year)').addStringOption(o => opt(o, 'date', 'e.g. 04-15')), setbirthday),
  c('Community', make('media', 'Ping the media role in the media channel').addBooleanOption(o => opt(o, 'reset', 'Clear the cooldown (staff)', false)), media),
  c('Community', (() => { const b = make('messages', 'View message counts'); sub(b, 'view', 'Show a user\'s message count', s => s.addUserOption(o => opt(o, 'user', 'User', false)));
    sub(b, 'set', 'Set a count (admin)', s => { s.addUserOption(o => opt(o, 'user', 'User')); s.addIntegerOption(o => opt(o, 'amount', 'Count').setMinValue(0)); });
    sub(b, 'remove', 'Remove from a count (admin)', s => { s.addUserOption(o => opt(o, 'user', 'User')); s.addIntegerOption(o => opt(o, 'amount', 'Amount').setMinValue(1)); });
    sub(b, 'reset', 'Reset a count (admin)', s => s.addUserOption(o => opt(o, 'user', 'User'))); return b; })(), messages),
  c('Community', (() => { const b = make('xpadmin', 'Manage XP').setDefaultMemberPermissions(P.Administrator);
    for (const a of ['add', 'remove', 'set']) sub(b, a, `${a} XP`, s => { s.addUserOption(o => opt(o, 'user', 'User')); s.addIntegerOption(o => opt(o, 'amount', 'XP').setMinValue(0)); });
    sub(b, 'reset', 'Reset a user\'s XP', s => s.addUserOption(o => opt(o, 'user', 'User'))); sub(b, 'reset-server', 'Reset XP for everyone'); return b; })(), xpadmin, adminOnly),
  c('Community', (() => { const b = make('signup', 'Tournament registration'); sub(b, 'register', 'Register with your duo', s => { s.addStringOption(o => opt(o, 'username', 'Your Minecraft username')); s.addUserOption(o => opt(o, 'duo', 'Your duo')); s.addStringOption(o => opt(o, 'duo_username', "Your duo's Minecraft username")); });
    sub(b, 'list', 'List registrations (staff)'); sub(b, 'remove', "Remove a user's registration (staff)", s => s.addUserOption(o => opt(o, 'user', 'Either duo member')));
    for (const a of ['close', 'open', 'reset']) sub(b, a, `${a === 'reset' ? 'Delete all registrations' : `${a} signups`} (staff)`); return b; })(),
    (i, client) => (['register'].includes(i.options.getSubcommand()) || isStaff(i.member)) ? signup(i, client) : fail(i, 'Staff only.')),
  c('Infrastructure', (() => { const b = make('command', 'Manage which bot commands are available').setDefaultMemberPermissions(P.Administrator);
    sub(b, 'disable', 'Disable a command', s => s.addStringOption(o => opt(o, 'name', 'Command name'))); sub(b, 'enable', 'Re-enable a command', s => s.addStringOption(o => opt(o, 'name', 'Command name'))); sub(b, 'list', 'List disabled commands'); return b; })(), command, adminOnly),
  c('Infrastructure', (() => { const b = make('estimate', 'Command loading time estimates'); sub(b, 'reset', 'Reset estimates'); sub(b, 'list', 'List tracked commands'); return b; })(), estimate, staffOnly),
  c('Infrastructure', make('refresh', 'Force-refresh cached leaderboard data'), refresh, staffOnly),
  c('Infrastructure', make('credits', 'Credits and acknowledgements'), credits),
  c('Infrastructure', make('dashboard', 'Get the link to the web dashboard'), dashboard, adminOnly),
  c('Statistics', make('pikanetwork', 'PikaNetwork links').addStringOption(o => opt(o, 'topic', 'Topic').addChoices(...Object.entries(LINKS).map(([v, [n]]) => ({ name: n, value: v })))), pikanetwork)
];

module.exports = { commands, onJoin, runBirthdays, isDisabled, recordTime };
