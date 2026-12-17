'use strict';
// Staff ladder: /staff and /staffreview. Ranks are Discord roles, lowest first (staff.rankRoleIds).
const { SlashCommandBuilder } = require('discord.js');
const { store } = require('../utils/store');
const { cfg, embed, say, staffLevel, logCard } = require('../utils/ui');

const data = () => store('staff'); // { bans: {userId}, reviews: {userId: {reviewerId}} }
const TITLES = { accept: 'Accepted', promote: 'Promoted', demote: 'Demoted', kick: 'Removed', ban: 'Banned', unban: 'Unbanned' };

async function staff(interaction, client) {
  const action = interaction.options.getSubcommand();
  const user = interaction.options.getUser('member');
  const reason = interaction.options.getString('reason') || 'No reason provided';
  const ladder = cfg().staff.rankRoleIds || [];
  if (!ladder.length) return say(interaction, '❌ Set `staff.rankRoleIds` in config.js or the dashboard first.');

  const actorLevel = staffLevel(interaction.member);
  if (actorLevel < 0) return say(interaction, '❌ Only staff can use this.');
  if (user.id === interaction.user.id) return say(interaction, '❌ You cannot act on yourself.');
  if (user.bot) return say(interaction, '❌ Bots cannot be staff.');

  const db = data();
  db.data.bans ||= {};
  const member = await interaction.guild.members.fetch(user.id).catch(() => null);
  const level = staffLevel(member);
  if (level >= actorLevel) return say(interaction, '❌ You cannot act on someone with an equal or higher rank.');
  if (!member && !['ban', 'unban'].includes(action)) return say(interaction, '❌ That user is not in this server.');

  const current = member ? ladder.reduce((top, id, i) => member.roles.cache.has(id) ? i : top, -1) : -1;
  let next = null; // rank index to hold afterwards, -1 = none

  if (action === 'accept') {
    if (db.data.bans[user.id]) return say(interaction, '❌ That user is staff-banned. Use `/staff unban` first.');
    if (current >= 0) return say(interaction, 'They are already staff. Use `/staff promote`.');
    const chosen = interaction.options.getRole('rank');
    next = chosen ? ladder.indexOf(chosen.id) : 0;
    if (next < 0) return say(interaction, '❌ That role is not one of the staff ranks.');
  } else if (action === 'promote') {
    if (current < 0) return say(interaction, 'They are not staff yet. Use `/staff accept`.');
    if (current >= ladder.length - 1) return say(interaction, 'They already hold the highest rank.');
    next = current + 1;
  } else if (action === 'demote') {
    if (current <= 0) return say(interaction, 'No lower rank. Use `/staff kick` to remove them.');
    next = current - 1;
  } else if (action === 'kick') {
    if (current < 0) return say(interaction, 'They are not staff.');
    next = -1;
  } else if (action === 'ban') {
    next = -1;
  } else if (!db.data.bans[user.id]) {
    return say(interaction, 'They are not staff-banned.');
  }
  if (next !== null && next >= actorLevel) return say(interaction, '❌ You can only give ranks below your own.');

  await interaction.deferReply({ flags: 64 });
  if (member && next !== null) {
    const me = interaction.guild.members.me;
    const add = next >= 0 ? ladder[next] : null;
    const remove = ladder.filter(id => id !== add && member.roles.cache.has(id));
    const blocked = [...remove, add].filter(Boolean).find(id => !(interaction.guild.roles.cache.get(id)?.position < me.roles.highest.position));
    if (blocked) return interaction.editReply(`❌ Move my role above <@&${blocked}> first.`);
    if (remove.length) await member.roles.remove(remove, `${action} by ${interaction.user.tag}: ${reason}`);
    if (add) await member.roles.add(add, `${action} by ${interaction.user.tag}: ${reason}`);
  }
  if (action === 'ban') db.data.bans[user.id] = { reason, by: interaction.user.id, at: Date.now() };
  if (action === 'unban') delete db.data.bans[user.id];
  db.save();

  const rankText = i => i >= 0 ? `<@&${ladder[i]}>` : 'None';
  await interaction.editReply({ content: `✅ ${TITLES[action]} ${user}.`, allowedMentions: { parse: [] } });
  await logCard(client, cfg().staff.logChannelId, {
    author: `STAFF • ${action.toUpperCase()}`,
    title: `🛡️ Staff Member ${TITLES[action]}`,
    description: `${user} (${user.username})`,
    tone: ['accept', 'promote', 'unban'].includes(action) ? 'success' : 'danger',
    thumbnail: user.displayAvatarURL({ size: 128 }),
    fields: [
      ...(next === null ? [] : [['Rank before', rankText(current)], ['Rank now', rankText(next)]]),
      ['🛠 By', `${interaction.user}`],
      ['📝 Reason', reason, false]
    ]
  });
}

async function review(interaction) {
  const action = interaction.options.getSubcommand();
  const user = interaction.options.getUser('member');
  const member = await interaction.guild.members.fetch(user.id).catch(() => null);
  const ladder = cfg().staff.rankRoleIds || [];
  if (!member || !ladder.some(id => member.roles.cache.has(id))) return say(interaction, '❌ That member is not on the staff team.');
  const db = data();
  db.data.reviews ||= {};
  const reviews = db.data.reviews[user.id] || {};

  if (action === 'add') {
    if (user.id === interaction.user.id) return say(interaction, '❌ You cannot review yourself.');
    reviews[interaction.user.id] = { rating: interaction.options.getInteger('rating'), comment: interaction.options.getString('comment'), at: Date.now() };
    db.data.reviews[user.id] = reviews;
    db.save();
    return say(interaction, '✅ Review saved. A new one from you replaces it.');
  }
  if (staffLevel(interaction.member) <= staffLevel(member)) return say(interaction, '❌ Only higher-ranked staff can read these reviews.');
  const list = Object.entries(reviews).sort((a, b) => b[1].at - a[1].at);
  if (!list.length) return say(interaction, 'No reviews yet.');
  const average = (list.reduce((sum, [, r]) => sum + r.rating, 0) / list.length).toFixed(1);
  const lines = list.slice(0, 10).map(([id, r]) => `${'⭐'.repeat(r.rating)} <@${id}>: ${r.comment}`);
  return say(interaction, '', { embeds: [embed(`Reviews for ${user.username}: ${average}/5 (${list.length})`, lines.join('\n'))] });
}

const builder = new SlashCommandBuilder().setName('staff').setDescription('Manage the staff team');
for (const [name, description] of [['accept', 'Add someone to the staff team'], ['promote', 'Move up one rank'], ['demote', 'Move down one rank'], ['kick', 'Remove from staff'], ['ban', 'Remove and block from staff'], ['unban', 'Allow staff again']]) {
  builder.addSubcommand(s => {
    s.setName(name).setDescription(description).addUserOption(o => o.setName('member').setDescription('Member').setRequired(true));
    if (name === 'accept') s.addRoleOption(o => o.setName('rank').setDescription('Starting rank (default: lowest)'));
    return s.addStringOption(o => o.setName('reason').setDescription('Reason').setMaxLength(400));
  });
}

module.exports = {
  commands: [
    { category: 'Staff', data: builder, execute: staff, can: m => staffLevel(m) >= 0 },
    { category: 'Staff', data: new SlashCommandBuilder().setName('staffreview').setDescription('Rate a staff member or read reviews')
      .addSubcommand(s => s.setName('add').setDescription('Rate a staff member')
        .addUserOption(o => o.setName('member').setDescription('Staff member').setRequired(true))
        .addIntegerOption(o => o.setName('rating').setDescription('1 to 5').setMinValue(1).setMaxValue(5).setRequired(true))
        .addStringOption(o => o.setName('comment').setDescription('Comment').setMaxLength(300).setRequired(true)))
      .addSubcommand(s => s.setName('view').setDescription('Read reviews')
        .addUserOption(o => o.setName('member').setDescription('Staff member').setRequired(true))), execute: review }
  ]
};
