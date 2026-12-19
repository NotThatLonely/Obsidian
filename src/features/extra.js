'use strict';
// Moderation cases and mass actions, utility and community extras.
const { SlashCommandBuilder, PermissionFlagsBits: P, ChannelType, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { store } = require('../utils/store');
const { cfg, embed, card, say, staffLevel, isStaff, logCard } = require('../utils/ui');
const { parseDuration } = require('./duration');

const IDS = /\d{15,21}/g;
const admin = m => m?.permissions?.has(P.Administrator);
const when = ms => `<t:${Math.floor(ms / 1000)}:d>`;
const opt = (o, n, d, req = true) => o.setName(n).setDescription(d).setRequired(req);

async function log(client, interaction, userId, type, reason, tone = 'warning') {
  await logCard(client, cfg().warnings.logChannelId, {
    author: `MODERATION • ${type.toUpperCase()}`, title: type, description: `<@${userId}> (${userId})`, tone,
    fields: [['🛠 By', `<@${interaction.user.id}>`], ['📝 Reason', reason, false]]
  });
}
// A moderator cannot act on the owner, themselves, or an equal/higher rank.
function blocked(interaction, member) {
  if (!member) return null;
  if (member.id === interaction.user.id) return 'You cannot act on yourself.';
  if (member.id === interaction.guild.ownerId) return 'You cannot act on the server owner.';
  if (staffLevel(member) >= 0 && staffLevel(member) >= staffLevel(interaction.member)) return 'You cannot act on an equal or higher rank.';
  if (interaction.guild.ownerId !== interaction.user.id && member.roles.highest.position >= interaction.member.roles.highest.position) return 'You cannot act on an equal or higher role.';
  return null;
}
const ids = text => [...new Set(String(text).match(IDS) || [])];
// Public reply (everyone can see it); the default say() is only visible to the user.
const pub = (i, payload) => { const p = { allowedMentions: { parse: [] }, ...payload }; return i.deferred || i.replied ? i.editReply(p) : i.reply(p); };
const fail = (i, t) => say(i, `❌ ${t}`);

// ------------------------------------------------------------------ force / mass moderation (top-level commands)
async function moderation(interaction, client) {
  const sub = interaction.commandName;
  const g = interaction.guild;
  const reason = interaction.options.getString('reason') || 'No reason';
  await interaction.deferReply({ flags: 64 });
  const reply = t => interaction.editReply({ content: t, allowedMentions: { parse: [] } });
  const one = () => { const id = ids(interaction.options.getString('id'))[0]; if (!id) throw new Error('Give a valid user ID.'); return id; };

  switch (sub) {
    case 'forceban': {
      const id = one();
      const m = await g.members.fetch(id).catch(() => null); if (m) { const b = blocked(interaction, m); if (b) throw new Error(b); }
      await g.members.ban(id, { reason }); await log(client, interaction, id, 'Ban', `${reason} (by ID)`, 'danger');
      return reply(`✅ Banned <@${id}>.`);
    }
    case 'forcemute': {
      const id = one();
      const ms = parseDuration(interaction.options.getString('duration')); if (!ms || ms > 28 * 86400_000) throw new Error('Use a duration up to 28d.');
      const m = await g.members.fetch(id).catch(() => null);
      if (m) { const b = blocked(interaction, m); if (b) throw new Error(b); await m.timeout(ms, reason); }
      else { const p = store('pendingmutes'); p.data[id] = { until: Date.now() + ms, reason }; p.save(); }
      await log(client, interaction, id, 'Mute', `${reason} (by ID)`);
      return reply(`✅ ${m ? 'Muted' : 'Will mute on join:'} <@${id}>.`);
    }
    case 'forceunmute': {
      const id = one();
      const m = await g.members.fetch(id).catch(() => null); if (m) await m.timeout(null, reason);
      const p = store('pendingmutes'); delete p.data[id]; p.save();
      await log(client, interaction, id, 'Unmute', reason, 'success');
      return reply(`✅ Unmuted <@${id}>.`);
    }
    case 'view-bans': {
      const bans = await g.bans.fetch(); if (!bans.size) return reply('Nobody is banned.');
      return interaction.editReply({ embeds: [card('Banned Users', { stats: [['Banned', bans.size]], heading: 'Bans', lines: [...bans.values()].slice(0, 25).map(b => `\`${b.user.username}\` \u2014 ${(b.reason || 'No reason').slice(0, 80)}`) })] });
    }
    case 'view-mutes': {
      const members = await g.members.fetch(); const now = Date.now();
      const muted = [...members.values()].filter(m => m.communicationDisabledUntilTimestamp > now);
      const pending = Object.entries(store('pendingmutes').data).filter(([, v]) => v.until > now);
      if (!muted.length && !pending.length) return reply('Nobody is muted.');
      const lines = [...muted.slice(0, 25).map(m => `${m} \u2014 until <t:${Math.floor(m.communicationDisabledUntilTimestamp / 1000)}:R>`), ...pending.slice(0, 10).map(([id, v]) => `<@${id}> (not in server) \u2014 until <t:${Math.floor(v.until / 1000)}:R>`)];
      return interaction.editReply({ embeds: [card('Active Mutes', { stats: [['Muted', muted.length + pending.length]], heading: 'Muted Members', lines })], allowedMentions: { parse: [] } });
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
          ok++;
        } catch (e) { bad.push(`${id}: ${e.message}`); }
      }
      await logCard(client, cfg().warnings.logChannelId, { author: `MODERATION • ${sub.toUpperCase()}`, title: `${sub}: ${ok}/${list.length}`, description: reason, fields: [['🛠 By', `<@${interaction.user.id}>`]] });
      return reply(`✅ Done for ${ok}/${list.length}.${bad.length ? `\n${bad.slice(0, 8).join('\n')}` : ''}`);
    }
    default: throw new Error('Unknown command.');
  }
}
const modCommand = (name, desc, perm, fn) => {
  const b = new SlashCommandBuilder().setName(name).setDescription(desc).setDefaultMemberPermissions(perm); fn?.(b); return b;
};
const idOpt = b => b.addStringOption(o => opt(o, 'id', 'User ID'));
const reasonOpt = b => b.addStringOption(o => opt(o, 'reason', 'Reason', false).setMaxLength(400));
const durOpt = b => b.addStringOption(o => opt(o, 'duration', 'e.g. 30m, 2h, 1d'));
const usersOpt = (b, d) => b.addStringOption(o => opt(o, 'users', d));
const modBuilders = [
  modCommand('forceban', 'Ban a user who is not in the server by ID', P.BanMembers, b => { idOpt(b); reasonOpt(b); }),
  modCommand('forcemute', 'Mute a user not in the server by ID', P.ModerateMembers, b => { idOpt(b); durOpt(b); reasonOpt(b); }),
  modCommand('forceunmute', 'Unmute a user not in the server by ID', P.ModerateMembers, b => { idOpt(b); reasonOpt(b); }),
  modCommand('massban', 'Ban multiple users at once', P.BanMembers, b => { usersOpt(b, 'IDs or mentions, up to 25'); reasonOpt(b); }),
  modCommand('massmute', 'Mute multiple users at once', P.ModerateMembers, b => { usersOpt(b, 'IDs or mentions, up to 25'); durOpt(b); reasonOpt(b); }),
  modCommand('massunban', 'Unban multiple users at once', P.BanMembers, b => { usersOpt(b, 'IDs, up to 25'); reasonOpt(b); }),
  modCommand('view-mutes', 'List all active mutes', P.ModerateMembers),
  modCommand('view-bans', 'List all banned users', P.BanMembers),
  modCommand('clear-mutes', 'Clear expired mute records', P.ModerateMembers)
];

// Applies saved "mute by ID" records when that user joins.
async function onJoin(member) {
  const p = store('pendingmutes'); const rec = p.data[member.id];
  if (!rec) return;
  delete p.data[member.id]; p.save();
  if (rec.until > Date.now() && member.moderatable) await member.timeout(rec.until - Date.now(), rec.reason).catch(() => {});
}

// ------------------------------------------------------------------ slowmode / nick / role
const textual = c => c && [ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(c.type);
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
  return pub(interaction, { embeds: [embed(`${u.username}'s avatar`).setImage(u.displayAvatarURL({ size: 1024 }))] });
}
async function skin(interaction) {
  const name = interaction.options.getString('username');
  if (!/^[A-Za-z0-9_]{1,16}$/.test(name)) return fail(interaction, 'That is not a valid Minecraft username.');
  return pub(interaction, { embeds: [embed(`${name}'s skin`).setImage(`https://mc-heads.net/body/${name}/right`).setThumbnail(`https://mc-heads.net/avatar/${name}/128`)] });
}
async function snipe(interaction) {
  const sub = interaction.options.getSubcommand(); const db = store('snipe'); const list = db.data[interaction.user.id] ||= [];
  const name = interaction.options.getString('username');
  if (sub === 'list') return list.length ? say(interaction, '', { embeds: [card('Snipe List', { stats: [['Players', list.length]], heading: 'Targets', lines: list.map(n => `\`${n}\``) })] }) : say(interaction, 'Your snipe list is empty.');
  if (!/^[A-Za-z0-9_]{1,16}$/.test(name)) return fail(interaction, 'That is not a valid Minecraft username.');
  const i = list.findIndex(n => n.toLowerCase() === name.toLowerCase());
  if (sub === 'add') { if (i >= 0) return fail(interaction, 'Already on your list.'); if (list.length >= 50) return fail(interaction, 'Your list is full (50).'); list.push(name); }
  else { if (i < 0) return fail(interaction, 'Not on your list.'); list.splice(i, 1); }
  db.save(); return say(interaction, `✅ ${sub === 'add' ? 'Added' : 'Removed'} **${name}**.`);
}
async function friend(interaction) {
  await interaction.deferReply();
  let name = interaction.options.getString('username');
  if (!name) { const linked = store('links').data[interaction.user.id]; name = linked?.ign || linked?.username || (typeof linked === 'string' ? linked : null); }
  if (!name) return fail(interaction, 'Give a username, or use /link first.');
  const profile = await require('../utils/pika').getProfile(name);
  const friends = (profile.friends || []).map(f => typeof f === 'string' ? f : f?.username || f?.name).filter(Boolean);
  const shown = profile.username || name;
  if (!friends.length) return fail(interaction, `${shown} has no friends listed (or their list is private).`);
  // Every name sits in a code span so characters like _ are never read as italic/bold.
  const PER = 15; const pages = Math.ceil(friends.length / PER); let page = 0;
  const render = () => card(`Friends - ${shown}`, { stats: [['Total Friends', friends.length]], heading: 'Friend List', lines: friends.slice(page * PER, page * PER + PER).map((f, k) => `\`${f}\``), footer: `Page ${page + 1}/${pages}` })
    .setThumbnail(`https://mc-heads.net/avatar/${encodeURIComponent(shown)}/128`);
  const row = off => new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('ob:ack:fr_prev').setLabel('Previous').setStyle(ButtonStyle.Secondary).setDisabled(off || page === 0),
    new ButtonBuilder().setCustomId('ob:ack:fr_next').setLabel('Next').setStyle(ButtonStyle.Primary).setDisabled(off || page >= pages - 1));
  if (pages === 1) return interaction.editReply({ embeds: [render()] });
  const msg = await interaction.editReply({ embeds: [render()], components: [row(false)] });
  const col = msg.createMessageComponentCollector({ time: 300_000, filter: b => b.user.id === interaction.user.id });
  col.on('collect', async b => { page += b.customId.endsWith('next') ? 1 : -1; await b.update({ embeds: [render()], components: [row(false)] }).catch(() => {}); });
  col.on('end', () => interaction.editReply({ components: [row(true)] }).catch(() => {}));
}
async function boosters(interaction) {
  await interaction.deferReply();
  const members = (await interaction.guild.members.fetch()).filter(m => m.premiumSince).sort((a, b) => a.premiumSinceTimestamp - b.premiumSinceTimestamp);
  const e = card('Server Boosters', { stats: [['Boosters', members.size], ['Boost Level', `Tier ${interaction.guild.premiumTier}`], ['Boosts', interaction.guild.premiumSubscriptionCount || 0]],
    heading: members.size ? 'Boosting Members' : '', lines: [...members.values()].slice(0, 30).map(m => `${m} \u2014 since ${when(m.premiumSinceTimestamp)}`), footer: members.size ? '' : 'Nobody is boosting yet.' });
  return interaction.editReply({ embeds: [e], allowedMentions: { parse: [] } });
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
const credits = i => pub(i, { embeds: [embed('Credits', 'Obsidian is made with ❤️ by **NotThatLonely**.\n[obsidian-bot.pages.dev](https://obsidian-bot.pages.dev) · [GitHub](https://github.com/NotThatLonely/Obsidian)\nInspired by Tryh4rds. PikaNetwork data comes from the public PikaNetwork API.')] });
const dashboard = i => say(i, '', { embeds: [embed('Dashboard', 'Manage this bot at https://obsidian-bot.pages.dev/app')] });
const LINKS = { main: ['Website', 'https://pika-network.net'], stats: ['Stats', 'https://stats.pika-network.net'], bans: ['Ban list', 'https://pika-network.net/bans'], store: ['Store', 'https://store.pika-network.net'] };
const pikanetwork = i => { const [n, u] = LINKS[i.options.getString('topic')] || LINKS.main; return pub(i, { content: `**${n}**: ${u}` }); };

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

// /messages and /xpadmin use the XP add-on's records
const levels = (client, guildId, userId) => client.legacyAddons?.getLevelRecord(guildId, userId);
// Asks the admin to confirm before something affects every member. Returns true when confirmed.
async function confirm(interaction, text) {
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('ob:ack:yes').setLabel('Confirm').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('ob:ack:no').setLabel('Cancel').setStyle(ButtonStyle.Secondary));
  const msg = await interaction.reply({ content: `⚠️ ${text}`, components: [row], flags: 64, withResponse: true }).then(r => r.resource?.message || r);
  try {
    const click = await msg.awaitMessageComponent({ filter: i => i.user.id === interaction.user.id, time: 30_000 });
    await click.update({ components: [] });
    return click.customId === 'ob:ack:yes';
  } catch { await interaction.editReply({ content: '⌛ Timed out, nothing changed.', components: [] }).catch(() => {}); return false; }
}

// Shared by /messages and /xpadmin: add, remove, set or reset one field for one member or for everyone.
async function adjust(interaction, client, field, label) {
  const add = client.legacyAddons; if (!add) return fail(interaction, 'The XP add-on is off.');
  const sub = interaction.options.getSubcommand(); const all = interaction.options.getBoolean('all');
  const n = interaction.options.getInteger('amount') || 0;
  const apply = rec => { const v = Number(rec[field]) || 0; rec[field] = sub === 'add' ? v + n : sub === 'remove' ? Math.max(0, v - n) : sub === 'set' ? n : 0; };
  const verb = { add: `add ${n} ${label} to`, remove: `remove ${n} ${label} from`, set: `set ${label} to ${n} for`, reset: `reset ${label} for` }[sub];
  if (all) {
    const ok = await confirm(interaction, `This will ${verb} **everyone** who has a record in this server. It cannot be undone.`);
    if (!ok) return interaction.deferred || interaction.replied ? interaction.editReply({ content: 'Cancelled.', components: [] }).catch(() => {}) : null;
    const g = add.levels[interaction.guildId] || {};
    let count = 0; for (const rec of Object.values(g)) { apply(rec); count++; }
    await add.files.levels.save();
    return interaction.editReply({ content: `✅ Updated ${label} for ${count} member(s).`, components: [] });
  }
  const u = interaction.options.getUser('user');
  if (!u) return fail(interaction, 'Pick a user, or set all to true.');
  const rec = levels(client, interaction.guildId, u.id); apply(rec);
  await add.files.levels.save();
  return say(interaction, field === 'xp' ? `✅ ${u.username} now has ${rec.xp} XP (level ${add.getLevel(rec.xp).level}).` : `✅ ${u.username} now has ${rec.messages} messages.`);
}
async function messages(interaction, client) {
  const add = client.legacyAddons; if (!add) return fail(interaction, 'The XP add-on is off.');
  const sub = interaction.options.getSubcommand();
  if (sub === 'view') {
    const u = interaction.options.getUser('user') || interaction.user; const rec = levels(client, interaction.guildId, u.id);
    return pub(interaction, { embeds: [card(`Messages - ${u.username}`, { stats: [['Messages', Number(rec.messages || 0).toLocaleString('en-US')]] }).setThumbnail(u.displayAvatarURL())] });
  }
  if (!admin(interaction.member)) return fail(interaction, 'Administrator only.');
  return adjust(interaction, client, 'messages', 'messages');
}
const messageBoard = (i, client) => client.legacyAddons ? client.legacyAddons.levelBoard(i, 'messages', '💬 Message Leaderboard', 'messages') : fail(i, 'The XP add-on is off.');
const xpadmin = (interaction, client) => adjust(interaction, client, 'xp', 'XP');

// /signup: teams of 1 to 4 players. The person registering is player 1 (required); players 2-4 are optional.
const MC = /^[A-Za-z0-9_]{1,16}$/;
function teams(d) { // old duo records become team records
  d.regs ||= {};
  for (const [k, r] of Object.entries(d.regs)) if (!r.players) d.regs[k] = { players: [{ id: k, ign: r.ign }, { id: r.duo, ign: r.duoIgn }], at: r.at };
  return d.regs;
}
async function signup(interaction) {
  const sub = interaction.options.getSubcommand(); const db = store('signup'); const d = db.data; if (d.open === undefined) d.open = true;
  const regs = teams(d); const find = id => Object.keys(regs).find(k => regs[k].players.some(p => p.id === id));
  if (sub === 'register') {
    if (!d.open) return fail(interaction, 'Signups are closed.');
    if (find(interaction.user.id)) return fail(interaction, 'You are already in a team.');
    const players = [{ id: interaction.user.id, ign: interaction.options.getString('username') }];
    for (let n = 2; n <= 4; n++) {
      const u = interaction.options.getUser(`member${n}`); const ign = interaction.options.getString(`username${n}`);
      if (!u && !ign) continue;
      if (!u || !ign) return fail(interaction, `Player ${n} needs both the member and their Minecraft username.`);
      if (u.bot) return fail(interaction, `Player ${n} cannot be a bot.`);
      if (players.some(p => p.id === u.id)) return fail(interaction, `Player ${n} is already in your team.`);
      if (find(u.id)) return fail(interaction, `${u.username} is already in a team.`);
      players.push({ id: u.id, ign });
    }
    for (const p of players) if (!MC.test(p.ign)) return fail(interaction, `"${p.ign}" is not a valid Minecraft username.`);
    if (new Set(players.map(p => p.ign.toLowerCase())).size !== players.length) return fail(interaction, 'Each player needs a different Minecraft username.');
    regs[interaction.user.id] = { players, at: Date.now() }; db.save();
    return say(interaction, `✅ Team registered: ${players.map(p => `\`${p.ign}\``).join(', ')}.`);
  }
  if (sub === 'list') {
    const n = Object.keys(regs).length;
    return n ? say(interaction, '', { embeds: [card('Tournament Signups', { stats: [['Teams', n], ['Signups', d.open ? 'Open' : 'Closed']], heading: 'Teams', lines: Object.values(regs).slice(0, 40).map(r => r.players.map(p => `\`${p.ign}\``).join(' + ')) })] }) : say(interaction, 'Nobody has registered.');
  }
  if (sub === 'remove') { const u = interaction.options.getUser('user'); const key = find(u.id); if (!key) return fail(interaction, 'No registration found.'); delete regs[key]; }
  if (sub === 'close') d.open = false; if (sub === 'open') d.open = true; if (sub === 'reset') d.regs = {};
  db.save(); return say(interaction, `✅ Signups ${sub === 'close' ? 'closed' : sub === 'open' ? 'open' : sub === 'reset' ? 'reset' : 'updated'}.`);
}

// ------------------------------------------------------------------ registry
// ------------------------------------------------------------------ /punishments (same data as the in-game ban list)
async function punishments(interaction) {
  const ign = interaction.options.getString('username').trim();
  if (!/^[A-Za-z0-9_]{1,16}$/.test(ign)) return fail(interaction, 'That is not a valid Minecraft username.');
  await interaction.deferReply();
  let rows;
  try { rows = await require('../minecraft/chatcommands').fetchPunishments(ign); }
  catch { return interaction.editReply({ embeds: [embed('Punishments', `❌ Could not load the PikaNetwork ban list for **${ign}** right now. Try again in a minute.`, 'danger')] }); }
  if (!rows.length) return interaction.editReply({ embeds: [embed(`Punishments: ${ign}`, '✅ No bans or mutes found.', 'success')] });
  const active = rows.filter(r => r.active);
  const line = r => `${r.active ? '🔴' : '⚪'} **${r.type}** by ${r.staff} · issued ${r.issued} ago${r.lifts ? ` · ${r.lifts}` : ''}\n> ${r.reason.slice(0, 120)}`;
  const e = embed(`Punishments: ${ign}`, `${active.length ? `🔴 **${active.length} active**` : '✅ **Nothing active**'} · ${rows.length} total`, active.length ? 'danger' : 'success');
  e.addFields({ name: 'Latest', value: rows.slice(0, 8).map(line).join('\n').slice(0, 1024) });
  e.setFooter({ text: 'Source: pika-network.net/bans' });
  return interaction.editReply({ embeds: [e] });
}

const make = (n, d) => new SlashCommandBuilder().setName(n).setDescription(d);
const ch = o => o.addChannelOption(c => c.setName('channel').setDescription('Channel (default: this one)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement));
const staffOnly = isStaff; const adminOnly = admin; const everyone = () => true;
const c = (category, data, execute, can = everyone) => ({ category, data, execute, can });
const sub = (b, name, desc, fn) => b.addSubcommand(s => { s.setName(name).setDescription(desc); fn?.(s); return s; });

const commands = [
  ...modBuilders.map(b => c('Moderation', b, moderation, staffOnly)),
  c('Moderation', ch(make('slowmode', 'Set channel slowmode').setDefaultMemberPermissions(P.ManageChannels).addStringOption(o => opt(o, 'duration', '5s, 2m, 1h or 0 to disable'))), slowmode, m => isStaff(m) || m.permissions.has(P.ManageChannels)),
  c('Moderation', (() => { const b = make('nick', 'Manage nicknames').setDefaultMemberPermissions(P.ManageNicknames); sub(b, 'set', 'Set a nickname', s => { s.addUserOption(o => opt(o, 'user', 'Member')); s.addStringOption(o => opt(o, 'nickname', 'New nickname').setMaxLength(32)); }); sub(b, 'reset', 'Reset a nickname', s => s.addUserOption(o => opt(o, 'user', 'Member'))); return b; })(), nick, m => isStaff(m) || m.permissions.has(P.ManageNicknames)),
  c('Moderation', (() => { const b = make('role', 'Add or remove roles').setDefaultMemberPermissions(P.ManageRoles);
    for (const a of ['add', 'remove']) sub(b, a, `${a === 'add' ? 'Add a role to' : 'Remove a role from'} members`, s => { s.addRoleOption(o => opt(o, 'role', 'Role')); s.addUserOption(o => opt(o, 'user', 'Member', false)); s.addStringOption(o => opt(o, 'users', 'Several IDs or mentions (up to 25)', false)); });
    for (const a of ['allhumans', 'allbots']) sub(b, a, `Add or remove a role for all ${a === 'allbots' ? 'bot' : 'human'} members`, s => { s.addRoleOption(o => opt(o, 'role', 'Role')); s.addStringOption(o => opt(o, 'action', 'add or remove').addChoices({ name: 'add', value: 'add' }, { name: 'remove', value: 'remove' })); });
    return b; })(), role, m => isStaff(m) || m.permissions.has(P.ManageRoles)),
  c('Statistics', make('avatar', "View a user's avatar").addUserOption(o => opt(o, 'user', 'User', false)), avatar),
  c('Statistics', make('skin', 'Show the full skin of a player').addStringOption(o => opt(o, 'username', 'Minecraft username')), skin),
  c('Statistics', make('friends', 'Show the friend list of a PikaNetwork player').addStringOption(o => opt(o, 'username', 'Minecraft username (default: your linked account)', false)), friend),
  c('Statistics', (() => { const b = make('snipe', 'Keep a personal list of players to snipe'); sub(b, 'add', 'Add a username', s => s.addStringOption(o => opt(o, 'username', 'Minecraft username'))); sub(b, 'remove', 'Remove a username', s => s.addStringOption(o => opt(o, 'username', 'Minecraft username'))); sub(b, 'list', 'Show your list'); return b; })(), snipe),
  c('Minecraft', make('punishments', 'Show a player\'s PikaNetwork bans and mutes').addStringOption(o => opt(o, 'username', 'Minecraft username')), punishments),
  c('Community', make('boosters', "Show who's boosting the server"), boosters),
  c('Community', make('setbirthday', 'Set your birthday (MM-DD, no year)').addStringOption(o => opt(o, 'date', 'e.g. 04-15')), setbirthday),
  c('Community', make('media', 'Ping the media role in the media channel').addBooleanOption(o => opt(o, 'reset', 'Clear the cooldown (staff)', false)), media),
  c('Community', (() => { const b = make('messages', 'View or manage message counts'); sub(b, 'view', "Show a user's message count", s => s.addUserOption(o => opt(o, 'user', 'User', false)));
    const mod = (name, desc, amount) => sub(b, name, desc, s => { if (amount) s.addIntegerOption(o => opt(o, 'amount', 'Amount').setMinValue(0)); s.addUserOption(o => opt(o, 'user', 'User (leave empty with all)', false)); s.addBooleanOption(o => opt(o, 'all', 'Apply to everyone (asks for confirmation)', false)); });
    mod('add', 'Add to a message count (admin)', true); mod('remove', 'Remove from a message count (admin)', true); mod('set', 'Set a message count (admin)', true); mod('reset', 'Reset a message count (admin)', false); return b; })(), messages),
  c('Community', make('message-leaderboard', 'Show the top 10 members by message count'), messageBoard),
  c('Community', (() => { const b = make('xpadmin', 'Manage XP').setDefaultMemberPermissions(P.Administrator);
    const mod = (name, desc, amount) => sub(b, name, desc, s => { if (amount) s.addIntegerOption(o => opt(o, 'amount', 'XP').setMinValue(0)); s.addUserOption(o => opt(o, 'user', 'User (leave empty with all)', false)); s.addBooleanOption(o => opt(o, 'all', 'Apply to everyone (asks for confirmation)', false)); });
    mod('add', 'Add XP', true); mod('remove', 'Remove XP', true); mod('set', 'Set XP', true); mod('reset', 'Reset XP', false); return b; })(), xpadmin, adminOnly),
  c('Community', (() => { const b = make('signup', 'Tournament registration'); sub(b, 'register', 'Register your team (1 to 4 players)', s => { s.addStringOption(o => opt(o, 'username', 'Your Minecraft username')); for (let n = 2; n <= 4; n++) { s.addUserOption(o => opt(o, `member${n}`, `Player ${n} (optional)`, false)); s.addStringOption(o => opt(o, `username${n}`, `Player ${n} Minecraft username`, false)); } });
    sub(b, 'list', 'List registrations (staff)'); sub(b, 'remove', "Remove a user's team (staff)", s => s.addUserOption(o => opt(o, 'user', 'Any team member')));
    for (const a of ['close', 'open', 'reset']) sub(b, a, `${a === 'reset' ? 'Delete all registrations' : `${a} signups`} (staff)`); return b; })(),
    (i, client) => (['register'].includes(i.options.getSubcommand()) || isStaff(i.member)) ? signup(i, client) : fail(i, 'Staff only.')),
  c('Infrastructure', (() => { const b = make('command', 'Manage which bot commands are available').setDefaultMemberPermissions(P.Administrator);
    sub(b, 'disable', 'Disable a command', s => s.addStringOption(o => opt(o, 'name', 'Command name'))); sub(b, 'enable', 'Re-enable a command', s => s.addStringOption(o => opt(o, 'name', 'Command name'))); sub(b, 'list', 'List disabled commands'); return b; })(), command, adminOnly),
  c('Infrastructure', make('credits', 'Credits and acknowledgements'), credits),
  c('Infrastructure', make('dashboard', 'Get the link to the web dashboard'), dashboard, adminOnly),
  c('Statistics', make('pikanetwork', 'PikaNetwork links').addStringOption(o => opt(o, 'topic', 'Topic').addChoices(...Object.entries(LINKS).map(([v, [n]]) => ({ name: n, value: v })))), pikanetwork)
];

module.exports = { commands, onJoin, runBirthdays, isDisabled };
