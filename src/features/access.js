'use strict';
// One place that answers "which commands exist, in which category, and may this member use them".
const { PermissionFlagsBits: P } = require('discord.js');
const registry = require('./index');
const { cfg, hasRole, isGuildStaff } = require('../utils/ui');

const PUBLIC = new Set(['rank', 'guildinfo', 'guildonline', 'transactionhistory', 'guildcontribution', 'xp', 'xp-leaderboard', 'invites', 'invite-leaderboard', 'coinflip', 'roll', 'choose', 'wouldyourather', 'trivia']);
const DISCORD_PERMS = { ban: P.BanMembers, unban: P.BanMembers, kick: P.KickMembers, to: P.ModerateMembers, unto: P.ModerateMembers, lock: P.ManageChannels, unlock: P.ManageChannels, hide: P.ManageChannels, unhide: P.ManageChannels, oprole: P.Administrator, op: P.Administrator, deop: P.Administrator, purge: P.ManageMessages, autorole: P.ManageRoles, automod: P.ManageGuild, reactionrole: P.ManageRoles };
const CATEGORIES = {
  Moderation: ['ban', 'unban', 'kick', 'to', 'unto', 'lock', 'unlock', 'hide', 'unhide', 'oprole', 'op', 'deop', 'purge', 'automod'],
  'Messages and roles': ['say', 'embed', 'autorole', 'reactionrole'],
  Tickets: ['panel'], Giveaways: ['giveaway'],
  Minecraft: ['guild', 'guildinfo', 'guildonline', 'transactionhistory', 'guildcontribution', 'guildaccept', 'guildremove'],
  Statistics: ['bedwars', 'practice', 'leaderboard', 'guildtop'],
  Fun: ['xp', 'xp-leaderboard', 'invites', 'invite-leaderboard', 'coinflip', 'roll', 'choose', 'wouldyourather', 'trivia']
};

const allCommands = client => require('../slash').buildCommands(client);

function category(name) {
  const feature = registry.get(name);
  if (feature) return feature.category;
  return Object.keys(CATEGORIES).find(key => CATEGORIES[key].includes(name)) || 'General';
}

function canUse(member, name, sub) {
  const feature = registry.get(name);
  if (feature) return !feature.can || feature.can(member);
  if (PUBLIC.has(name)) return true;
  if (name === 'guildaccept' || name === 'guildremove') return hasRole(member, cfg().guild.commandRoleId);
  if (name === 'guild') return isGuildStaff(member);
  if (!hasRole(member, cfg().discord.accessRoleId)) return false;
  return !DISCORD_PERMS[name] || member.permissions.has(DISCORD_PERMS[name]);
}

module.exports = { allCommands, category, canUse };
