'use strict';

/**
 * Legacy Local Add-ons — JSON-only Discord.js v14 module
 *
 * Features:
 * - Configurable AutoMod: blocked words/phrases, spam, mass mentions
 * - XP / leveling / leaderboard
 * - Persistent emoji-reaction role panels
 * - Invite tracking with reusable API for future giveaway requirements
 * - Fun commands: coinflip, roll, choose, would-you-rather, trivia
 *
 * Does NOT implement tickets, giveaways, welcome/leave messages, basic moderation
 * command suite, /say, or /embed. Does not create a Discord client or log in.
 * Persistent state is kept in local JSON files. No database is used.
 */

const fs = require('node:fs');
const path = require('node:path');
const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  EmbedBuilder,
  AttachmentBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} = require('discord.js');
const { createCanvas, loadImage } = require('@napi-rs/canvas');

const DEFAULT_AUTOMOD = {
  enabled: true,
  blockedWords: [],
  antiSpam: true,
  antiMassMention: true,
  maxMentions: 5,
  timeoutMinutes: 10,
  spamMessageCount: 6,
  spamWindowSeconds: 7,
  exemptRoleIds: [],
  exemptChannelIds: [],
};

const DEFAULT_INVITES = { guilds: {}, users: {} };
const DEFAULT_LEVELS = {};
const DEFAULT_REACTION_ROLES = {};

const TRIVIA_QUESTIONS = [
  { q: 'Which planet is known as the Red Planet?', a: ['Mars', 'Venus', 'Jupiter', 'Mercury'], correct: 0 },
  { q: 'How many sides does a hexagon have?', a: ['5', '6', '7', '8'], correct: 1 },
  { q: 'What is the largest ocean on Earth?', a: ['Atlantic', 'Indian', 'Arctic', 'Pacific'], correct: 3 },
  { q: 'Which language runs natively in a web browser?', a: ['C', 'JavaScript', 'Rust', 'Python'], correct: 1 },
  { q: 'What is 9 × 8?', a: ['64', '70', '72', '81'], correct: 2 },
  { q: 'Which Minecraft dimension contains the Ender Dragon?', a: ['Overworld', 'Nether', 'The End', 'Deep Dark'], correct: 2 },
  { q: 'How many minutes are in one hour?', a: ['30', '45', '60', '90'], correct: 2 },
  { q: 'What is the chemical symbol for water?', a: ['CO2', 'H2O', 'O2', 'NaCl'], correct: 1 },
];

const WOULD_YOU_RATHER = [
  'Would you rather be able to fly or become invisible?',
  'Would you rather always win at games or always be lucky in real life?',
  'Would you rather explore the deepest ocean or outer space?',
  'Would you rather have unlimited pizza or unlimited ice cream?',
  'Would you rather pause time for 10 seconds or rewind time by 10 seconds once a day?',
  'Would you rather play Minecraft forever or try a new game every week?',
  'Would you rather know every language or be able to talk to animals?',
  'Would you rather have a perfect memory or learn any skill twice as fast?',
];

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function normalizeText(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[0@]/g, 'o')
    .replace(/[1!|]/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/[5$]/g, 's')
    .replace(/7/g, 't')
    .replace(/[^a-z0-9]/g, '');
}

function normalizeReactionEmoji(value) {
  const input = String(value || '').trim();
  const custom = input.match(/^<a?:([A-Za-z0-9_]+):(\d+)>$/);
  if (custom) return `${custom[1]}:${custom[2]}`;
  return input;
}

class JsonFile {
  constructor(filePath, defaults) {
    this.filePath = filePath;
    this.defaults = defaults;
    this.data = null;
    this.writeChain = Promise.resolve();
  }

  async load() {
    await fs.promises.mkdir(path.dirname(this.filePath), { recursive: true });
    try {
      const raw = await fs.promises.readFile(this.filePath, 'utf8');
      this.data = JSON.parse(raw);
    } catch (error) {
      if (error.code !== 'ENOENT') {
        console.error(`[Legacy Add-ons] Invalid JSON in ${this.filePath}: ${error.message}`);
        const backup = `${this.filePath}.corrupt-${Date.now()}`;
        await fs.promises.rename(this.filePath, backup).catch(() => {});
      }
      this.data = clone(this.defaults);
      await this.save();
    }
    return this.data;
  }

  async save() {
    const snapshot = JSON.stringify(this.data, null, 2);
    this.writeChain = this.writeChain.then(async () => {
      await fs.promises.mkdir(path.dirname(this.filePath), { recursive: true });
      const tempPath = `${this.filePath}.tmp`;
      await fs.promises.writeFile(tempPath, snapshot, 'utf8');
      await fs.promises.rename(tempPath, this.filePath);
    });
    return this.writeChain;
  }
}

class LegacyLocalAddons {
  constructor(client, options = {}) {
    if (!client) throw new Error('LegacyLocalAddons requires your existing Discord.js client.');
    this.client = client;
    this.dataDir = path.resolve(options.dataDir || './data/legacy-addons');
    this.adminRoleIds = new Set((options.adminRoleIds || []).map(String));
    this.levelUpChannelId = String(options.levelUpChannelId || '');
    this.inviteLogsChannelId = String(options.inviteLogsChannelId || '');
    this.rankRoles = options.rankRoles && typeof options.rankRoles === 'object' ? { ...options.rankRoles } : {};
    this.rankRoleMode = options.rankRoleMode === 'all' ? 'all' : 'highest';
    this.xpEnabled = options.xpEnabled !== false;
    this.invitesEnabled = options.invitesEnabled !== false;
    this.trackInviteLeaves = options.trackInviteLeaves !== false;
    this.reactionRolesEnabled = options.reactionRolesEnabled !== false;
    this.funCommandsEnabled = options.funCommandsEnabled !== false;
    this.xpCooldownMs = Math.max(5, Number(options.xpCooldownSeconds || 60)) * 1000;
    this.xpMin = Math.max(1, Number(options.xpMin || 15));
    this.xpMax = Math.max(this.xpMin, Number(options.xpMax || 25));
    this.defaultTimeoutMinutes = Math.max(1, Number(options.timeoutMinutes || 10));
    this.defaultSpamCount = Math.max(3, Number(options.spamMessageCount || 6));
    this.defaultSpamWindowSeconds = Math.max(3, Number(options.spamWindowSeconds || 7));

    this.files = {
      automod: new JsonFile(path.join(this.dataDir, 'automod.json'), DEFAULT_AUTOMOD),
      levels: new JsonFile(path.join(this.dataDir, 'levels.json'), DEFAULT_LEVELS),
      reactionRoles: new JsonFile(path.join(this.dataDir, 'reactionroles.json'), DEFAULT_REACTION_ROLES),
      invites: new JsonFile(path.join(this.dataDir, 'invites.json'), DEFAULT_INVITES),
    };
    this.automod = null;
    this.levels = null;
    this.reactionRoles = null;
    this.inviteData = null;
    this.xpCooldowns = new Map();
    this.levelSaveTimer = null;
    this.spamWindows = new Map();
    this.inviteSnapshots = new Map();
    this.started = false;
    this.listenersAttached = false;
  }

  async start() {
    if (this.started) return;
    await Promise.all(Object.values(this.files).map(file => file.load()));
    this.automod = this.files.automod.data;
    this.levels = this.files.levels.data;
    this.reactionRoles = this.files.reactionRoles.data;
    this.inviteData = this.files.invites.data;
    this.started = true;

    if (!this.listenersAttached) {
      this.client.on('guildMemberAdd', member => {
        this.handleMemberJoinForInvites(member).catch(error => console.error('[Legacy Add-ons] guildMemberAdd:', error));
      });
      this.client.on('guildMemberRemove', member => {
        this.handleMemberLeaveForInvites(member).catch(error => console.error('[Legacy Add-ons] guildMemberRemove:', error));
      });
      this.client.on('inviteCreate', invite => this.refreshInviteSnapshot(invite.guild).catch(() => {}));
      this.client.on('inviteDelete', invite => this.refreshInviteSnapshot(invite.guild).catch(() => {}));
      this.client.on('messageReactionAdd', (reaction, user) => this.handleReactionRoleReaction(reaction, user, true).catch(error => console.error('[Reaction roles]', error.message)));
      this.client.on('messageReactionRemove', (reaction, user) => this.handleReactionRoleReaction(reaction, user, false).catch(error => console.error('[Reaction roles]', error.message)));
      this.client.once('ready', () => {
        for (const guild of this.client.guilds.cache.values()) this.refreshInviteSnapshot(guild).catch(error => console.warn(`[Invites] Initial cache failed for ${guild.name}: ${error.message}`));
      });
      this.listenersAttached = true;
    }

    for (const guild of this.client.guilds.cache.values()) {
      await this.refreshInviteSnapshot(guild).catch(error => {
        console.warn(`[Legacy Add-ons] Cannot cache invites for ${guild.name}: ${error.message}`);
      });
    }
    console.log(`[Legacy Add-ons] Started. JSON files: ${this.dataDir}`);
  }

  /** Add these definitions to the existing slash command collection. */
  getCommands() {
    return [
      new SlashCommandBuilder().setName('automod').setDescription('Configure Legacy AutoMod')
        .setDefaultMemberPermissions(null)
        .addSubcommand(s => s.setName('status').setDescription('Show AutoMod settings'))
        .addSubcommand(s => s.setName('enable').setDescription('Enable AutoMod'))
        .addSubcommand(s => s.setName('disable').setDescription('Disable AutoMod'))
        .addSubcommand(s => s.setName('addword').setDescription('Add a blocked word or phrase')
          .addStringOption(o => o.setName('word').setDescription('Term to block').setRequired(true).setMaxLength(100)))
        .addSubcommand(s => s.setName('removeword').setDescription('Remove a blocked word or phrase')
          .addStringOption(o => o.setName('word').setDescription('Term to remove').setRequired(true).setMaxLength(100)))
        .addSubcommand(s => s.setName('listwords').setDescription('List blocked words (staff only)')),

      new SlashCommandBuilder().setName('xp').setDescription('Show XP rank card for you or a member')
        .addUserOption(o => o.setName('member').setDescription('Member to check').setRequired(false)),
      new SlashCommandBuilder().setName('xp-leaderboard').setDescription('Show the server XP leaderboard'),

      new SlashCommandBuilder().setName('reactionrole').setDescription('Create a reaction-role message')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
        .addSubcommand(s => s.setName('create').setDescription('Post a reaction-role embed')
          .addStringOption(o => o.setName('title').setDescription('Panel title').setRequired(true).setMaxLength(256))
          .addStringOption(o => o.setName('description').setDescription('Instructions shown above the role list').setRequired(true).setMaxLength(900))
          .addStringOption(o => o.setName('emoji1').setDescription('Reaction emoji for role 1').setRequired(true).setMaxLength(100))
          .addRoleOption(o => o.setName('role1').setDescription('Role 1').setRequired(true))
          .addStringOption(o => o.setName('emoji2').setDescription('Reaction emoji for role 2').setRequired(false).setMaxLength(100))
          .addRoleOption(o => o.setName('role2').setDescription('Role 2').setRequired(false))
          .addStringOption(o => o.setName('emoji3').setDescription('Reaction emoji for role 3').setRequired(false).setMaxLength(100))
          .addRoleOption(o => o.setName('role3').setDescription('Role 3').setRequired(false))
          .addStringOption(o => o.setName('emoji4').setDescription('Reaction emoji for role 4').setRequired(false).setMaxLength(100))
          .addRoleOption(o => o.setName('role4').setDescription('Role 4').setRequired(false))
          .addStringOption(o => o.setName('emoji5').setDescription('Reaction emoji for role 5').setRequired(false).setMaxLength(100))
          .addRoleOption(o => o.setName('role5').setDescription('Role 5').setRequired(false)))
        .addSubcommand(s => s.setName('delete').setDescription('Remove a saved reaction-role panel')
          .addStringOption(o => o.setName('message_id').setDescription('Panel message ID').setRequired(true))),

      new SlashCommandBuilder().setName('invites').setDescription('Show tracked invite counts')
        .addUserOption(o => o.setName('member').setDescription('Member to check').setRequired(false)),
      new SlashCommandBuilder().setName('invite-leaderboard').setDescription('Show invite leaderboard'),
      new SlashCommandBuilder().setName('coinflip').setDescription('Flip a coin'),
      new SlashCommandBuilder().setName('roll').setDescription('Roll a dice')
        .addIntegerOption(o => o.setName('sides').setDescription('Number of sides, from 2 to 1000').setMinValue(2).setMaxValue(1000)),
      new SlashCommandBuilder().setName('choose').setDescription('Choose between comma-separated options')
        .addStringOption(o => o.setName('options').setDescription('Example: pizza, tacos, sushi').setRequired(true).setMaxLength(1000)),
      new SlashCommandBuilder().setName('wouldyourather').setDescription('Get a would-you-rather question'),
      new SlashCommandBuilder().setName('trivia').setDescription('Answer a trivia question'),
    ];
  }

  async handleInteraction(interaction) {
    if (interaction.isButton() && interaction.customId.startsWith('legacytrivia:')) {
      await this.handleTriviaButton(interaction);
      return true;
    }
    if (!interaction.isChatInputCommand()) return false;

    const name = interaction.commandName;
    const names = new Set([
      'automod', 'xp', 'xp-leaderboard', 'reactionrole', 'invites',
      'invite-leaderboard', 'coinflip', 'roll', 'choose', 'wouldyourather', 'trivia',
    ]);
    if (!names.has(name)) return false;

    if (!this.started) {
      await interaction.reply({ content: 'Add-on is still starting. Try again in a few seconds.', ephemeral: true });
      return true;
    }
    if (['coinflip', 'roll', 'choose', 'wouldyourather', 'trivia'].includes(name) && !this.funCommandsEnabled) {
      await interaction.reply({ content: 'Fun commands are currently disabled by the server configuration.', ephemeral: true });
      return true;
    }

    switch (name) {
      case 'automod': await this.commandAutoMod(interaction); break;
      case 'xp': await this.commandRank(interaction); break;
      case 'xp-leaderboard': await this.commandLevelLeaderboard(interaction); break;
      case 'reactionrole': await this.commandReactionRole(interaction); break;
      case 'invites': await this.commandInvites(interaction); break;
      case 'invite-leaderboard': await this.commandInviteLeaderboard(interaction); break;
      case 'coinflip': await interaction.reply(`🪙 ${Math.random() < 0.5 ? 'Heads' : 'Tails'}!`); break;
      case 'roll': {
        const sides = interaction.options.getInteger('sides') || 6;
        await interaction.reply(`🎲 You rolled **${randomInt(1, sides)}** (d${sides}).`);
        break;
      }
      case 'choose': {
        const options = interaction.options.getString('options').split(',').map(value => value.trim()).filter(Boolean);
        if (options.length < 2) await interaction.reply({ content: 'Enter at least two options separated by commas.', ephemeral: true });
        else await interaction.reply(`🤔 I choose: **${options[randomInt(0, options.length - 1)].slice(0, 180)}**`);
        break;
      }
      case 'wouldyourather':
        await interaction.reply(`🤔 ${WOULD_YOU_RATHER[randomInt(0, WOULD_YOU_RATHER.length - 1)]}`);
        break;
      case 'trivia': await this.commandTrivia(interaction); break;
    }
    return true;
  }

  applyRuntimeConfig(config = {}) {
    const addons = config.addons || {};
    const xp = addons.xp || {};
    const invites = addons.invites || {};
    const autoMod = addons.autoMod || {};
    this.levelUpChannelId = String(xp.levelUpChannelId || '');
    this.inviteLogsChannelId = String(invites.logChannelId || '');
    this.trackInviteLeaves = invites.trackLeaves !== false;
    this.rankRoles = xp.rankRoles && typeof xp.rankRoles === 'object' ? { ...xp.rankRoles } : {};
    this.rankRoleMode = xp.rankRoleMode === 'all' ? 'all' : 'highest';
    this.xpEnabled = xp.enabled !== false;
    this.invitesEnabled = invites.enabled !== false;
    this.reactionRolesEnabled = addons.reactionRoles?.enabled !== false;
    this.funCommandsEnabled = addons.funCommands?.enabled !== false;
    this.xpCooldownMs = Math.max(5, Number(xp.xpCooldownSeconds || 60)) * 1000;
    this.xpMin = Math.max(1, Number(xp.xpMin || 15));
    this.xpMax = Math.max(this.xpMin, Number(xp.xpMax || 25));
    this.defaultTimeoutMinutes = Math.max(1, Number(autoMod.timeoutMinutes || 10));
    this.defaultSpamCount = Math.max(3, Number(autoMod.spamMessageCount || 6));
    this.defaultSpamWindowSeconds = Math.max(3, Number(autoMod.spamWindowSeconds || 7));
    if (this.automod) {
      for (const key of ['enabled', 'antiSpam', 'antiMassMention', 'maxMentions', 'timeoutMinutes', 'spamMessageCount', 'spamWindowSeconds', 'exemptRoleIds', 'exemptChannelIds']) {
        if (autoMod[key] !== undefined) this.automod[key] = clone(autoMod[key]);
      }
      this.files.automod.save().catch(error => console.warn(`[AutoMod] Could not save dashboard settings: ${error.message}`));
    }
  }

  hasAdminAccess(interaction) {
    if (interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return true;
    const roleCache = interaction.member?.roles?.cache;
    return !!roleCache && [...this.adminRoleIds].some(roleId => roleCache.has(roleId));
  }

  async commandAutoMod(interaction) {
    if (!this.hasAdminAccess(interaction)) {
      await interaction.reply({ content: 'You need Manage Server or a configured AutoMod admin role.', ephemeral: true });
      return;
    }
    const sub = interaction.options.getSubcommand();
    const cfg = this.automod;
    if (sub === 'status') {
      await interaction.reply({
        content: `AutoMod: **${cfg.enabled ? 'enabled' : 'disabled'}**\nBlocked terms: **${cfg.blockedWords.length}**\nAnti-spam: **${cfg.antiSpam ? 'on' : 'off'}**\nMass-mention protection: **${cfg.antiMassMention ? 'on' : 'off'}**\nTimeout: **${cfg.timeoutMinutes} minutes**`,
        ephemeral: true,
      });
      return;
    }
    if (sub === 'enable' || sub === 'disable') {
      cfg.enabled = sub === 'enable';
      await this.files.automod.save();
      await interaction.reply({ content: `AutoMod ${cfg.enabled ? 'enabled' : 'disabled'}.`, ephemeral: true });
      return;
    }
    if (sub === 'addword') {
      const word = interaction.options.getString('word').trim();
      if (!word || normalizeText(word).length < 2) {
        await interaction.reply({ content: 'Provide a term containing at least two letters or numbers.', ephemeral: true });
        return;
      }
      if (cfg.blockedWords.some(existing => normalizeText(existing) === normalizeText(word))) {
        await interaction.reply({ content: 'That term is already on the list.', ephemeral: true });
        return;
      }
      cfg.blockedWords.push(word);
      await this.files.automod.save();
      await interaction.reply({ content: 'Blocked term added.', ephemeral: true });
      return;
    }
    if (sub === 'removeword') {
      const word = interaction.options.getString('word');
      const oldLength = cfg.blockedWords.length;
      cfg.blockedWords = cfg.blockedWords.filter(existing => normalizeText(existing) !== normalizeText(word));
      await this.files.automod.save();
      await interaction.reply({ content: oldLength === cfg.blockedWords.length ? 'Term not found.' : 'Term removed.', ephemeral: true });
      return;
    }
    if (sub === 'listwords') {
      const words = cfg.blockedWords.length ? cfg.blockedWords.map(word => `• ${word}`).join('\n') : 'No blocked terms configured.';
      await interaction.reply({ content: words.slice(0, 1900), ephemeral: true });
    }
  }

  getLevelRecord(guildId, userId) {
    if (!this.levels[guildId]) this.levels[guildId] = {};
    if (!this.levels[guildId][userId]) this.levels[guildId][userId] = { xp: 0, messages: 0 };
    return this.levels[guildId][userId];
  }

  xpNeededForLevel(level) {
    return 100 + level * 50;
  }

  getLevel(totalXp) {
    let level = 0;
    let remaining = Math.max(0, Number(totalXp) || 0);
    while (remaining >= this.xpNeededForLevel(level) && level < 10000) {
      remaining -= this.xpNeededForLevel(level);
      level++;
    }
    return { level, progress: remaining, needed: this.xpNeededForLevel(level) };
  }

  async commandRank(interaction) {
    const target = interaction.options.getUser('member') || interaction.user;
    const record = this.getLevelRecord(interaction.guildId, target.id);
    const level = this.getLevel(record.xp);
    const guildRecords = Object.values(this.levels[interaction.guildId] || {});
    const rank = 1 + guildRecords.filter(other => Number(other.xp || 0) > Number(record.xp || 0)).length;
    const attachment = await this.buildXpCard(target, record, level, rank, guildRecords.length).catch(error => {
      console.warn('[XP Card] Could not render card:', error.message);
      return null;
    });
    if (attachment) {
      await interaction.reply({ files: [attachment] });
    } else {
      const embed = new EmbedBuilder().setColor(0x8B5CF6).setTitle(`${target.username}'s XP`)
        .setThumbnail(target.displayAvatarURL())
        .addFields(
          { name: 'Level', value: String(level.level), inline: true },
          { name: 'Total XP', value: String(record.xp), inline: true },
          { name: 'Rank', value: `#${rank}`, inline: true },
          { name: 'Progress', value: `${level.progress} / ${level.needed} XP`, inline: false },
        );
      await interaction.reply({ embeds: [embed] });
    }
  }

  async buildXpCard(user, record, level, rank, memberCount) {
    const canvas = createCanvas(1000, 330);
    const ctx = canvas.getContext('2d');
    const bg = ctx.createLinearGradient(0, 0, 1000, 330);
    bg.addColorStop(0, '#090b16'); bg.addColorStop(0.55, '#171326'); bg.addColorStop(1, '#090b11');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, 1000, 330);
    // subtle star particles
    for (let i = 0; i < 70; i++) {
      ctx.fillStyle = `rgba(180,160,255,${0.15 + ((i * 7) % 40) / 100})`;
      ctx.beginPath(); ctx.arc((i * 137) % 995 + 2, (i * 71) % 325 + 2, (i % 3) + 0.5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.strokeStyle = '#8b5cf6'; ctx.lineWidth = 5; ctx.beginPath(); ctx.roundRect(4, 4, 992, 322, 18); ctx.stroke();
    ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 42px Arial'; ctx.fillText(String(user.globalName || user.username).slice(0, 22), 245, 95);
    ctx.fillStyle = '#bda7ff'; ctx.font = 'bold 22px Arial'; ctx.fillText(`LEVEL ${level.level}`, 248, 137);
    ctx.fillStyle = '#a3a3b6'; ctx.font = '16px Arial'; ctx.fillText(`NEXT LEVEL: ${level.level + 1}`, 248, 183);
    const barX = 248, barY = 205, barW = 470, barH = 22;
    ctx.fillStyle = '#282631'; ctx.beginPath(); ctx.roundRect(barX, barY, barW, barH, 11); ctx.fill();
    const ratio = Math.min(1, Math.max(0, level.progress / Math.max(1, level.needed)));
    const grad = ctx.createLinearGradient(barX, 0, barX + barW, 0); grad.addColorStop(0, '#7c3aed'); grad.addColorStop(1, '#c084fc');
    ctx.fillStyle = grad; ctx.beginPath(); ctx.roundRect(barX, barY, Math.max(12, barW * ratio), barH, 11); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.font = 'bold 14px Arial'; ctx.fillText(`${level.progress.toLocaleString('en-US')} / ${level.needed.toLocaleString('en-US')} XP`, barX + 140, barY + 16);
    ctx.fillStyle = '#a3a3b6'; ctx.font = '16px Arial'; ctx.fillText(`${Math.round(ratio * 100)}% to next level`, barX, 250);
    ctx.fillStyle = '#a3a3b6'; ctx.font = '16px Arial'; ctx.fillText('RANK', 820, 54);
    ctx.fillStyle = '#ffffff'; ctx.font = 'bold 28px Arial'; ctx.fillText(`#${rank} / ${Math.max(1, memberCount)}`, 820, 86);
    ctx.fillStyle = '#a3a3b6'; ctx.font = '16px Arial'; ctx.fillText('MESSAGES', 820, 141);
    ctx.fillStyle = '#ffffff'; ctx.font = 'bold 25px Arial'; ctx.fillText(String(record.messages || 0), 820, 171);
    ctx.fillStyle = '#a3a3b6'; ctx.font = '16px Arial'; ctx.fillText('TOTAL XP', 820, 224);
    ctx.fillStyle = '#ffffff'; ctx.font = 'bold 25px Arial'; ctx.fillText(Number(record.xp || 0).toLocaleString('en-US'), 820, 254);
    try {
      const avatar = await loadImage(user.displayAvatarURL({ extension: 'png', size: 256 }));
      ctx.save(); ctx.beginPath(); ctx.arc(125, 165, 67, 0, Math.PI * 2); ctx.clip(); ctx.drawImage(avatar, 58, 98, 134, 134); ctx.restore();
      ctx.strokeStyle = '#8b5cf6'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(125, 165, 73, 0, Math.PI * 2); ctx.stroke();
    } catch (_) {
      ctx.fillStyle = '#23183b'; ctx.beginPath(); ctx.arc(125, 165, 67, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.font = 'bold 46px Arial'; ctx.fillText(String(user.username || '?').slice(0, 1).toUpperCase(), 110, 181);
    }
    return new AttachmentBuilder(await canvas.encode('png'), { name: 'xp-card.png' });
  }

  // Builds a top-10 board from the level records. Replies are deferred first because looking up
  // usernames can take longer than the 3 seconds Discord allows for a first response.
  async levelBoard(interaction, field, title, label) {
    const guildLevels = this.levels[interaction.guildId] || {};
    const rows = Object.entries(guildLevels).map(([id, r]) => [id, r, Number(r?.[field]) || 0]).filter(r => r[2] > 0).sort((a, b) => b[2] - a[2]).slice(0, 10);
    if (!rows.length) {
      await interaction.reply({ content: field === 'xp' ? 'No XP recorded yet. Members earn XP by chatting.' : 'No messages counted yet.', ephemeral: true });
      return;
    }
    await interaction.deferReply();
    const lines = [];
    for (const [i, [userId, record, value]] of rows.entries()) {
      const name = interaction.guild?.members.cache.get(userId)?.user.username
        || (await Promise.race([this.client.users.fetch(userId).then(u => u.username).catch(() => null), new Promise(r => setTimeout(() => r(null), 1500))]))
        || `User ${userId}`;
      const extra = field === 'xp' ? `Level ${this.getLevel(value).level} · ${value.toLocaleString('en-US')} ${label}` : `${value.toLocaleString('en-US')} ${label}`;
      lines.push(`**${i + 1}.** \`${name}\` — ${extra}`);
    }
    await interaction.editReply({ embeds: [new EmbedBuilder().setColor(0xF1C40F).setTitle(title).setDescription(lines.join('\n'))] });
  }

  async commandLevelLeaderboard(interaction) {
    await this.levelBoard(interaction, 'xp', '🏆 XP Leaderboard', 'XP');
  }

  async commandReactionRole(interaction) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles)) {
      await interaction.reply({ content: 'You need Manage Roles to create a reaction-role panel.', ephemeral: true });
      return;
    }
    const sub = interaction.options.getSubcommand();
    if (sub === 'delete') {
      const messageId = interaction.options.getString('message_id');
      const guildPanels = this.reactionRoles[interaction.guildId] || {};
      if (!guildPanels[messageId]) {
        await interaction.reply({ content: 'No saved reaction-role panel matches that message ID.', ephemeral: true });
        return;
      }
      delete guildPanels[messageId];
      await this.files.reactionRoles.save();
      await interaction.reply({ content: 'Reaction-role panel removed from tracking. Existing reactions will no longer assign roles.', ephemeral: true });
      return;
    }
    const title = interaction.options.getString('title');
    const description = interaction.options.getString('description');
    const mappings = [];
    for (let i = 1; i <= 5; i++) {
      const emojiRaw = interaction.options.getString(`emoji${i}`);
      const role = interaction.options.getRole(`role${i}`);
      if (!emojiRaw && !role) continue;
      if (!emojiRaw || !role) {
        await interaction.reply({ content: `Role ${i} needs both an emoji and a role.`, ephemeral: true });
        return;
      }
      const me = interaction.guild.members.me;
      if (!me || role.managed || role.id === interaction.guildId || role.position >= me.roles.highest.position) {
        await interaction.reply({ content: `I cannot assign ${role}. Move my highest role above that role and check the role is not integration-managed.`, ephemeral: true });
        return;
      }
      const emoji = normalizeReactionEmoji(emojiRaw);
      mappings.push({ emoji, display: emojiRaw, roleId: role.id });
    }
    if (!mappings.length) {
      await interaction.reply({ content: 'Add at least one emoji/role pair.', ephemeral: true });
      return;
    }
    const lines = mappings.map(item => `${item.display}  –  <@&${item.roleId}>`).join('\n');
    const embed = new EmbedBuilder()
      .setColor(0x7A8599)
      .setTitle(title)
      .setDescription(`${description}\n\n${lines}`)
      .setFooter({ text: 'React below to toggle your roles.' });
    const sent = await interaction.channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
    const map = {};
    for (const item of mappings) {
      try {
        const reaction = await sent.react(item.emoji);
        map[reaction.emoji.id ? `id:${reaction.emoji.id}` : `name:${reaction.emoji.name}`] = item.roleId;
      } catch (error) {
        console.warn(`[Reaction roles] Could not add reaction ${item.display}: ${error.message}`);
      }
    }
    if (!Object.keys(map).length) {
      await sent.delete().catch(() => {});
      await interaction.reply({ content: 'No reactions could be added. Check that the bot can use each emoji.', ephemeral: true });
      return;
    }
    if (!this.reactionRoles[interaction.guildId]) this.reactionRoles[interaction.guildId] = {};
    this.reactionRoles[interaction.guildId][sent.id] = { channelId: sent.channelId, mappings: map, createdBy: interaction.user.id, title };
    await this.files.reactionRoles.save();
    await interaction.reply({ content: `Reaction-role panel posted: ${sent.url}`, ephemeral: true });
  }

  async handleReactionRoleReaction(reaction, user, add) {
    if (!this.started || !this.reactionRolesEnabled || user?.bot) return;
    if (reaction.partial) await reaction.fetch().catch(() => null);
    if (reaction.message?.partial) await reaction.message.fetch().catch(() => null);
    const message = reaction.message;
    const guild = message?.guild;
    if (!guild) return;
    const panel = this.reactionRoles[guild.id]?.[message.id];
    if (!panel) return;
    const key = reaction.emoji.id ? `id:${reaction.emoji.id}` : `name:${reaction.emoji.name}`;
    const roleId = panel.mappings?.[key];
    if (!roleId) return;
    const member = await guild.members.fetch(user.id).catch(() => null);
    const role = guild.roles.cache.get(roleId);
    const me = guild.members.me;
    if (!member || !role || !me || role.managed || role.position >= me.roles.highest.position) {
      if (add) await reaction.users.remove(user.id).catch(() => {});
      return;
    }
    try {
      if (add && !member.roles.cache.has(roleId)) await member.roles.add(roleId, 'Legacy reaction role added');
      if (!add && member.roles.cache.has(roleId)) await member.roles.remove(roleId, 'Legacy reaction role removed');
    } catch (error) {
      console.error(`[Reaction roles] Could not ${add ? 'add' : 'remove'} role ${roleId} for ${user.tag}: ${error.message}`);
    }
  }

  async commandTrivia(interaction) {
    const question = TRIVIA_QUESTIONS[randomInt(0, TRIVIA_QUESTIONS.length - 1)];
    const row = new ActionRowBuilder().addComponents(question.a.map((answer, index) =>
      new ButtonBuilder().setCustomId(`legacytrivia:${index}:${question.correct}:${interaction.user.id}`)
        .setLabel(answer).setStyle(ButtonStyle.Secondary)
    ));
    await interaction.reply({ content: `🧠 **${question.q}**\nChoose an answer below.`, components: [row] });
  }

  async handleTriviaButton(interaction) {
    const [, answerRaw, correctRaw, ownerId] = interaction.customId.split(':');
    if (ownerId && ownerId !== interaction.user.id) {
      await interaction.reply({ content: 'This trivia question belongs to another player.', ephemeral: true });
      return;
    }
    const correct = Number(answerRaw) === Number(correctRaw);
    await interaction.reply({ content: correct ? '✅ Correct answer!' : '❌ Not quite. Better luck next time!', ephemeral: true });
    const disabledRows = interaction.message.components.map(row => {
      const newRow = new ActionRowBuilder();
      for (const component of row.components) {
        newRow.addComponents(ButtonBuilder.from(component).setDisabled(true));
      }
      return newRow;
    });
    await interaction.message.edit({ components: disabledRows }).catch(() => {});
  }

  /**
   * Invite API — intended to be reused by future giveaways or other requirement checks.
   * getInviteStats(guildId, userId) returns { joins, leaves, bonus, active, unknownJoins }.
   * meetsInviteRequirement(guildId, userId, required) returns { met, required, active, missing }.
   * addInviteBonus(guildId, userId, amount, reason) adds manually awarded invite credit.
   */
  getInviteStats(guildId, userId) {
    const record = this.inviteData.guilds?.[guildId]?.[userId] || { joins: 0, leaves: 0, bonus: 0, unknownJoins: 0 };
    const joins = Number(record.joins || 0);
    const leaves = Number(record.leaves || 0);
    const bonus = Number(record.bonus || 0);
    return {
      joins,
      leaves,
      bonus,
      active: Math.max(0, joins + bonus - leaves),
      unknownJoins: Number(record.unknownJoins || 0),
    };
  }

  meetsInviteRequirement(guildId, userId, requiredInvites = 0) {
    const required = Math.max(0, Number(requiredInvites) || 0);
    const stats = this.getInviteStats(guildId, userId);
    return { met: stats.active >= required, required, active: stats.active, missing: Math.max(0, required - stats.active), stats };
  }

  async addInviteBonus(guildId, userId, amount = 1, reason = 'Manual bonus') {
    const count = Math.trunc(Number(amount));
    if (!Number.isFinite(count) || count === 0) throw new Error('Invite bonus amount must be a non-zero number.');
    this.ensureInviteRecord(guildId, userId);
    this.inviteData.guilds[guildId][userId].bonus = Math.max(0, Number(this.inviteData.guilds[guildId][userId].bonus || 0) + count);
    this.inviteData.guilds[guildId][userId].lastBonusReason = String(reason).slice(0, 200);
    await this.files.invites.save();
    return this.getInviteStats(guildId, userId);
  }

  ensureInviteRecord(guildId, userId) {
    if (!this.inviteData.guilds[guildId]) this.inviteData.guilds[guildId] = {};
    if (!this.inviteData.guilds[guildId][userId]) {
      this.inviteData.guilds[guildId][userId] = { joins: 0, leaves: 0, bonus: 0, unknownJoins: 0 };
    }
    return this.inviteData.guilds[guildId][userId];
  }

  async refreshInviteSnapshot(guild) {
    if (!guild) return;
    const fetched = await guild.invites.fetch();
    const snapshot = new Map();
    for (const invite of fetched.values()) snapshot.set(invite.code, Number(invite.uses || 0));
    this.inviteSnapshots.set(guild.id, snapshot);
  }

  async identifyUsedInvite(guild) {
    const previous = this.inviteSnapshots.get(guild.id) || new Map();
    try {
      const fetched = await guild.invites.fetch();
      let used = null;
      const next = new Map();
      for (const invite of fetched.values()) {
        const uses = Number(invite.uses || 0);
        const oldUses = Number(previous.get(invite.code) || 0);
        if (uses > oldUses && !used) used = invite;
        next.set(invite.code, uses);
      }
      this.inviteSnapshots.set(guild.id, next);
      return used;
    } catch (error) {
      return null;
    }
  }

  async handleMemberJoinForInvites(member) {
    if (!this.started || !this.invitesEnabled) return;
    const invite = await this.identifyUsedInvite(member.guild);
    const inviterId = invite?.inviter?.id || 'unknown';
    const record = this.ensureInviteRecord(member.guild.id, inviterId);
    if (inviterId === 'unknown') record.unknownJoins = Number(record.unknownJoins || 0) + 1;
    else record.joins = Number(record.joins || 0) + 1;
    record.lastJoinedUserId = member.id;
    record.lastJoinAt = Date.now();

    if (!this.inviteData.users[member.id]) this.inviteData.users[member.id] = {};
    this.inviteData.users[member.id][member.guild.id] = { inviterId, joinedAt: Date.now() };
    await this.files.invites.save();
    await this.sendInviteLog(member, invite, true).catch(error => console.warn(`[Invites] Log failed: ${error.message}`));
  }

  async handleMemberLeaveForInvites(member) {
    if (!this.started || !this.invitesEnabled || !this.trackInviteLeaves) return;
    const userGuildData = this.inviteData.users?.[member.id]?.[member.guild.id];
    if (!userGuildData || !userGuildData.inviterId) return;
    const inviterId = userGuildData.inviterId;
    const record = this.ensureInviteRecord(member.guild.id, inviterId);
    if (inviterId !== 'unknown') record.leaves = Number(record.leaves || 0) + 1;
    userGuildData.leftAt = Date.now();
    await this.files.invites.save();
    await this.sendInviteLog(member, null, false, inviterId).catch(error => console.warn(`[Invites] Leave log failed: ${error.message}`));
  }

  async sendInviteLog(member, invite, joined, inviterIdOverride) {
    if (!this.inviteLogsChannelId) return;
    const channel = await this.client.channels.fetch(this.inviteLogsChannelId).catch(() => null);
    if (!channel?.isTextBased()) return;
    const stored = this.inviteData.users?.[member.id]?.[member.guild.id];
    const inviterId = inviterIdOverride || stored?.inviterId || invite?.inviter?.id || 'unknown';
    const stats = inviterId !== 'unknown' ? this.getInviteStats(member.guild.id, inviterId) : null;
    const embed = new EmbedBuilder()
      .setColor(joined ? 0x57F287 : 0xED4245)
      .setAuthor({ name: joined ? 'Member Joined' : 'Member Left', iconURL: member.user.displayAvatarURL() })
      .setDescription(joined ? `📨 **${member.user.tag}** joined the server.\n**Invited by:** ${inviterId === 'unknown' ? 'Unknown / untracked invite' : `<@${inviterId}>`}\n**Invite code:** ${invite?.code || 'Unavailable'}` : `📤 **${member.user.tag}** left the server.\n**Originally invited by:** ${inviterId === 'unknown' ? 'Unknown' : `<@${inviterId}>`}`)
      .setTimestamp();
    if (stats) embed.addFields({ name: 'Inviter totals', value: `**Joins:** ${stats.joins} · **Leaves:** ${stats.leaves} · **Active:** ${stats.active}`, inline: false });
    await channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
  }

  async commandInvites(interaction) {
    const target = interaction.options.getUser('member') || interaction.user;
    const stats = this.getInviteStats(interaction.guildId, target.id);
    const embed = new EmbedBuilder().setColor(0x57F287).setTitle(`📨 ${target.username}'s Invites`)
      .setThumbnail(target.displayAvatarURL())
      .addFields(
        { name: 'Joins', value: String(stats.joins), inline: true },
        { name: 'Leaves', value: String(stats.leaves), inline: true },
        { name: 'Bonus', value: String(stats.bonus), inline: true },
        { name: 'Estimated active invites', value: String(stats.active), inline: false },
      );
    await interaction.reply({ embeds: [embed] });
  }

  async commandInviteLeaderboard(interaction) {
    const guildRecords = this.inviteData.guilds[interaction.guildId] || {};
    const rows = Object.keys(guildRecords).filter(id => id !== 'unknown')
      .map(id => ({ id, ...this.getInviteStats(interaction.guildId, id) }))
      .sort((a, b) => b.active - a.active).slice(0, 10);
    if (!rows.length) {
      await interaction.reply({ content: 'No invite data recorded yet.', ephemeral: true });
      return;
    }
    const lines = await Promise.all(rows.map(async (row, index) => {
      const user = await this.client.users.fetch(row.id).catch(() => null);
      return `**${index + 1}.** ${user?.username || `User ${row.id}`} — **${row.active}** active · ${row.joins} joins`;
    }));
    await interaction.reply({ embeds: [new EmbedBuilder().setColor(0x7A8599).setTitle('📨 Invite Leaderboard').setDescription(lines.join('\n'))] });
  }

  scheduleLevelsSave() {
    // Coalesce busy chat bursts into one atomic JSON write while updating records
    // in memory immediately. This keeps Discord message handling responsive.
    if (this.levelSaveTimer) return;
    this.levelSaveTimer = setTimeout(() => {
      this.levelSaveTimer = null;
      this.files.levels.save().catch(error => console.warn(`[XP] Could not save level data: ${error.message}`));
    }, 200);
    if (this.levelSaveTimer.unref) this.levelSaveTimer.unref();
  }

  async flush() {
    if (this.levelSaveTimer) clearTimeout(this.levelSaveTimer);
    this.levelSaveTimer = null;
    if (this.files?.levels?.data) await this.files.levels.save();
  }

  async onMessage(message) {
    if (!this.started || !message.guild || message.author.bot || message.webhookId) return false;
    const moderated = await this.runAutoMod(message);
    // Do not award XP or count messages removed by AutoMod.
    if (moderated || message.deleted) return Boolean(moderated || message.deleted);
    if (!this.xpEnabled) return false;

    const key = `${message.guild.id}:${message.author.id}`;
    const now = Date.now();
    const record = this.getLevelRecord(message.guild.id, message.author.id);

    // Message count tracks every eligible message, independent of the XP cooldown.
    record.messages = Number(record.messages || 0) + 1;

    const previousLevel = this.getLevel(record.xp).level;
    const lastAwardAt = this.xpCooldowns.get(key) || 0;
    let currentLevel = previousLevel;

    // Keep the existing XP formula and cooldown: XP is added only once per cooldown,
    // but message-count stats no longer silently ignore messages within that window.
    if (now - lastAwardAt >= this.xpCooldownMs) {
      this.xpCooldowns.set(key, now);
      record.xp += randomInt(this.xpMin, this.xpMax);
      currentLevel = this.getLevel(record.xp).level;
    }

    // Persistence is debounced for chat bursts; the in-memory count/XP changes now.
    this.scheduleLevelsSave();

    if (currentLevel > previousLevel) {
      this.announceLevelUp(message, currentLevel).catch(error => {
        console.warn(`[XP level-up] ${error.message}`);
      });
    }
    return false;
  }

  async announceLevelUp(message, currentLevel) {
    await this.applyMilestoneRoles(message.member, currentLevel).catch(error => {
      console.warn(`[XP rank roles] ${error.message}`);
    });
    if (!this.levelUpChannelId) return;

    const channel = await this.client.channels.fetch(this.levelUpChannelId).catch(() => null);
    if (!channel?.isTextBased()) return;

    const freshRecord = this.getLevelRecord(message.guild.id, message.author.id);
    const guildRecords = Object.values(this.levels[message.guild.id] || {});
    const rank = 1 + guildRecords.filter(other => Number(other.xp || 0) > Number(freshRecord.xp || 0)).length;
    const card = await this.buildXpCard(message.author, freshRecord, this.getLevel(freshRecord.xp), rank, guildRecords.length).catch(error => {
      console.warn(`[XP Card] Could not render level-up card: ${error.message}`);
      return null;
    });
    await channel.send({
      content: `🎉 <@${message.author.id}> reached **Level ${currentLevel}!**`,
      files: card ? [card] : [],
      allowedMentions: { users: [message.author.id] },
    }).catch(error => console.warn(`[XP level-up] Could not send announcement: ${error.message}`));
  }

  async applyMilestoneRoles(member, currentLevel) {
    if (!member || !member.guild) return;
    const guild = member.guild;
    const enabled = Object.entries(this.rankRoles).map(([level, roleId]) => ({ level: Number(level), roleId: String(roleId || '') }))
      .filter(item => Number.isFinite(item.level) && item.level > 0 && item.roleId && currentLevel >= item.level)
      .sort((a, b) => a.level - b.level);
    if (!enabled.length) return;
    const me = guild.members.me;
    if (!me) return;
    const assignable = enabled.filter(item => {
      const role = guild.roles.cache.get(item.roleId);
      return role && !role.managed && role.position < me.roles.highest.position;
    });
    if (!assignable.length) return;
    if (this.rankRoleMode === 'highest') {
      const highest = assignable[assignable.length - 1];
      const milestoneRoleIds = Object.values(this.rankRoles).filter(Boolean).map(String);
      const remove = milestoneRoleIds.filter(id => id !== highest.roleId && member.roles.cache.has(id));
      if (remove.length) await member.roles.remove(remove, 'Replaced with higher Legacy XP rank');
      if (!member.roles.cache.has(highest.roleId)) await member.roles.add(highest.roleId, `Reached Legacy XP level ${highest.level}`);
    } else {
      const add = assignable.filter(item => !member.roles.cache.has(item.roleId)).map(item => item.roleId);
      if (add.length) await member.roles.add(add, `Legacy XP rank milestones through level ${currentLevel}`);
    }
  }

  async runAutoMod(message) {
    const cfg = this.automod;
    if (!cfg?.enabled || !message.member) return;
    if ((cfg.exemptChannelIds || []).includes(message.channelId)) return;
    if (message.member.permissions.has(PermissionFlagsBits.Administrator) ||
        message.member.permissions.has(PermissionFlagsBits.ManageMessages) ||
        (cfg.exemptRoleIds || []).some(id => message.member.roles.cache.has(id))) return;

    const normalizedMessage = normalizeText(message.content);
    const blockedTerm = (cfg.blockedWords || []).find(word => {
      const normalizedWord = normalizeText(word);
      return normalizedWord.length > 0 && normalizedMessage.includes(normalizedWord);
    });

    const now = Date.now();
    const key = `${message.guild.id}:${message.author.id}`;
    const windowMs = Math.max(3, Number(cfg.spamWindowSeconds || this.defaultSpamWindowSeconds)) * 1000;
    const timestamps = (this.spamWindows.get(key) || []).filter(timestamp => now - timestamp <= windowMs);
    timestamps.push(now);
    this.spamWindows.set(key, timestamps);

    let reason = null;
    if (blockedTerm) reason = 'prohibited word or phrase';
    else if (cfg.antiMassMention && (message.mentions.users.size + message.mentions.roles.size) >= Number(cfg.maxMentions || 5)) reason = 'mass mentions';
    else if (cfg.antiSpam && timestamps.length >= Math.max(3, Number(cfg.spamMessageCount || this.defaultSpamCount))) reason = 'spam';
    if (!reason) return false;

    try { if (message.deletable) await message.delete(); } catch (_) {}
    const minutes = Math.max(1, Number(cfg.timeoutMinutes || this.defaultTimeoutMinutes));
    try {
      if (message.member.moderatable) await message.member.timeout(minutes * 60 * 1000, `Legacy AutoMod: ${reason}`);
    } catch (_) {}
    this.spamWindows.set(key, []);
    const notice = await message.channel.send({
      content: `⚠️ ${message.author}, your message was removed by AutoMod (${reason}).`,
      allowedMentions: { users: [message.author.id] },
    }).catch(() => null);
    if (notice) {
      const timer = setTimeout(() => notice.delete().catch(() => {}), 7000);
      if (typeof timer.unref === 'function') timer.unref();
    }
    return true;
  }
}

module.exports = { LegacyLocalAddons, normalizeText };
