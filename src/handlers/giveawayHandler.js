const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const db = require('../utils/database');
const config = require('../../config');

/**
 * Checks if user or their roles are blacklisted in guild
 */
function isBlacklisted(guildId, member) {
  const guildBlacklist = db.blacklist.get(guildId) || { users: [], roles: [] };

  if (guildBlacklist.users && guildBlacklist.users.includes(member.id)) {
    return true;
  }

  if (guildBlacklist.roles && guildBlacklist.roles.length > 0) {
    if (member.roles.cache.some(r => guildBlacklist.roles.includes(r.id))) {
      return true;
    }
  }

  return false;
}

/**
 * Builds the dark compact giveaway embed shown in the Legacy reference design.
 * Optional level/invite requirements and role-weighted bonus entries are saved
 * with the giveaway and rendered in the same card.
 */
function buildGiveawayEmbed(giveaway, ended = false) {
  const requirements = giveaway.requirements || {};
  const stamp = Math.floor(Number(giveaway.endAt || Date.now()) / 1000);
  const lines = [
    `📝 **Description:**`,
    `> **Prize:** ${String(giveaway.prize || 'Giveaway prize').slice(0, 250)}`,
    `> **Winners:** ${Number(giveaway.winnersCount || 1)}`,
    `> **Hosted by:** <@${giveaway.hostedBy}>`,
    `> **${ended ? 'Ended' : 'Ends'}:** <t:${stamp}:R>`,
  ];

  const requirementLines = [];
  if (requirements.requiredLevel !== null && requirements.requiredLevel !== undefined) {
    requirementLines.push(`> Minimum Level: **${requirements.requiredLevel}**`);
  }
  if (requirements.requiredInvites !== null && requirements.requiredInvites !== undefined) {
    requirementLines.push(`> Minimum Invites: **${requirements.requiredInvites}**`);
  }
  if (requirements.bypassRoleId) requirementLines.push(`> Bypass Roles: <@&${requirements.bypassRoleId}>`);
  if (requirementLines.length) lines.push('', '📋 **Requirements**', ...requirementLines);

  if (requirements.bonusRoleId && Number(requirements.bonusEntries) > 1) {
    lines.push('', '🎁 **Bonus Entries**', `> Role: <@&${requirements.bonusRoleId}> · Entries: **${Math.min(20, Number(requirements.bonusEntries))}**`);
  }

  lines.push('');
  if (ended) {
    lines.push('The giveaway has ended', '', `**Winner(s):** ${giveaway.winners?.length ? giveaway.winners.map(id => `<@${id}>`).join(', ') : 'None'}`, '', `**${(giveaway.winners || []).length} winner(s)**`);
  } else {
    lines.push('Click the button below to enter!', '', `🎉 **Entries:** ${Number(giveaway.participants?.length || 0)}`);
  }

  return new EmbedBuilder()
    .setColor(ended ? 0x36393F : (config.colors.giveaway || 0xEB459E))
    .setTitle(ended ? '🎉 Giveaway Ended 🎉' : '🎉 Giveaway 🎉')
    .setDescription(lines.join('\n').slice(0, 4096))
    .setFooter({ text: ended ? 'Giveaway Ended' : 'Good luck!' })
    .setTimestamp(new Date(Number(giveaway.endAt || Date.now())));
}

function memberHasRole(member, roleId) {
  if (!member || !roleId) return false;
  if (member.roles?.cache?.has) return member.roles.cache.has(String(roleId));
  return Array.isArray(member.roles) && member.roles.map(String).includes(String(roleId));
}

async function checkGiveawayRequirements(client, guild, member, giveaway) {
  const req = giveaway.requirements || {};
  const addon = client?.legacyAddons;
  const hasBypass = memberHasRole(member, req.bypassRoleId);
  const missing = [];
  let level = null;
  let invites = null;

  if (!hasBypass && req.requiredLevel !== null && req.requiredLevel !== undefined) {
    if (!addon || typeof addon.getLevelRecord !== 'function') {
      missing.push(`Level ${req.requiredLevel} (XP system unavailable)`);
    } else {
      const record = addon.getLevelRecord(guild.id, member.id);
      level = addon.getLevel(Number(record.xp || 0)).level;
      if (level < Number(req.requiredLevel)) missing.push(`Level ${req.requiredLevel} (you are level ${level})`);
    }
  }

  if (!hasBypass && req.requiredInvites !== null && req.requiredInvites !== undefined) {
    if (!addon || typeof addon.meetsInviteRequirement !== 'function') {
      missing.push(`${req.requiredInvites} active invites (invite tracker unavailable)`);
    } else {
      const result = addon.meetsInviteRequirement(guild.id, member.id, Number(req.requiredInvites));
      invites = result.active;
      if (!result.met) missing.push(`${req.requiredInvites} active invites (you have ${result.active})`);
    }
  }

  return { allowed: missing.length === 0, bypassed: hasBypass, missing, level, invites };
}
/**
 * Handle user clicking the enter giveaway button
 */
async function handleGiveawayEnter(interaction) {
  const messageId = interaction.message.id;
  const giveaways = db.giveaways.all();
  const giveaway = giveaways[messageId];

  if (!giveaway) {
    return interaction.reply({
      content: `${config.emojis.error} This giveaway was not found in the database.`,
      ephemeral: true
    });
  }

  if (giveaway.ended || Date.now() >= giveaway.endAt) {
    return interaction.reply({
      content: `${config.emojis.warning} This giveaway has already ended!`,
      ephemeral: true
    });
  }

  // Check blacklist first, then all optional requirements before either entering or leaving.
  const member = await interaction.guild.members.fetch(interaction.user.id).catch(() => interaction.member);
  if (isBlacklisted(interaction.guild.id, member)) {
    return interaction.reply({
      content: `${config.emojis.error} You or one of your roles is blacklisted from participating in giveaways on this server.`,
      ephemeral: true
    });
  }

  const eligibility = await checkGiveawayRequirements(interaction.client, interaction.guild, member, giveaway);
  if (!eligibility.allowed) {
    return interaction.reply({
      content: `${config.emojis.error} You do not meet this giveaway's requirements:
${eligibility.missing.map(item => `• ${item}`).join('\n')}`,
      ephemeral: true
    });
  }

  giveaway.participants = giveaway.participants || [];

  const userIdx = giveaway.participants.indexOf(interaction.user.id);
  if (userIdx !== -1) {
    // Leave giveaway
    giveaway.participants.splice(userIdx, 1);
    db.giveaways.set(messageId, giveaway);

    // Update message
    const embed = buildGiveawayEmbed(giveaway, false);
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`giveaway_enter_${messageId}`)
        .setLabel(`Enter (${giveaway.participants.length})`)
        .setStyle(ButtonStyle.Success)
        .setEmoji('🎉')
    );
    await interaction.message.edit({ embeds: [embed], components: [row] }).catch(() => {});

    return interaction.reply({
      content: `${config.emojis.warning} You have left the giveaway.`,
      ephemeral: true
    });
  } else {
    // Enter giveaway
    giveaway.participants.push(interaction.user.id);
    db.giveaways.set(messageId, giveaway);

    const embed = buildGiveawayEmbed(giveaway, false);
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`giveaway_enter_${messageId}`)
        .setLabel(`Enter (${giveaway.participants.length})`)
        .setStyle(ButtonStyle.Success)
        .setEmoji('🎉')
    );
    await interaction.message.edit({ embeds: [embed], components: [row] }).catch(() => {});

    return interaction.reply({
      content: `${config.emojis.success} You successfully entered the giveaway for **${giveaway.prize}**! Good luck! 🎉`,
      ephemeral: true
    });
  }
}

/**
 * Conclude a giveaway and automatically mention winners with a reply
 */
async function endGiveaway(client, messageId, reroll = false) {
  const giveaways = db.giveaways.all();
  const giveaway = giveaways[messageId];

  if (!giveaway) return null;
  if (!reroll && giveaway.ended) return null;

  try {
    const channel = client.channels.cache.get(giveaway.channelId) || await client.channels.fetch(giveaway.channelId).catch(() => null);
    if (!channel) return null;

    const giveawayMsg = await channel.messages.fetch(messageId).catch(() => null);
    if (!giveawayMsg) return null;

    // Filter entries again at draw time so requirements and blacklist status remain enforced.
    const validParticipants = [];
    const guild = channel.guild;
    const guildBlacklist = db.blacklist.get(guild.id) || { users: [], roles: [] };

    for (const userId of (giveaway.participants || [])) {
      if (guildBlacklist.users && guildBlacklist.users.includes(userId)) continue;
      try {
        const member = await guild.members.fetch(userId).catch(() => null);
        if (!member) continue;
        if (guildBlacklist.roles && member.roles.cache.some(role => guildBlacklist.roles.includes(role.id))) continue;
        const eligibility = await checkGiveawayRequirements(client, guild, member, giveaway);
        if (!eligibility.allowed) continue;
        const requirements = giveaway.requirements || {};
        const hasBonus = requirements.bonusRoleId && member.roles.cache.has(requirements.bonusRoleId);
        // Bonus Entries is the total weighted ticket count for members with this role.
        const weight = hasBonus ? Math.max(1, Math.min(20, Number(requirements.bonusEntries || 1))) : 1;
        validParticipants.push({ userId, weight });
      } catch (_) {}
    }

    // Weighted draw without replacement: role holders receive more chances, but
    // cannot win multiple times in the same draw unless the configured winner count is higher than unique entrants.
    const winners = [];
    const count = Math.min(giveaway.winnersCount || 1, validParticipants.length);
    const pool = [...validParticipants];
    for (let i = 0; i < count && pool.length; i++) {
      const totalWeight = pool.reduce((sum, entry) => sum + entry.weight, 0);
      let ticket = Math.random() * totalWeight;
      let selectedIndex = 0;
      for (let j = 0; j < pool.length; j++) {
        ticket -= pool[j].weight;
        if (ticket < 0) { selectedIndex = j; break; }
      }
      const [selected] = pool.splice(selectedIndex, 1);
      winners.push(selected.userId);
    }

    giveaway.ended = true;
    giveaway.winners = winners;
    db.giveaways.set(messageId, giveaway);

    // Update original giveaway message
    const endedEmbed = buildGiveawayEmbed(giveaway, true);
    await giveawayMsg.edit({
      embeds: [endedEmbed],
      components: [
        new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId(`giveaway_ended_${messageId}`)
            .setLabel(`Giveaway Ended (${giveaway.participants ? giveaway.participants.length : 0})`)
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(true)
            .setEmoji('🎉')
        )
      ]
    }).catch(() => {});

    // Reply to the giveaway message and mention winners!
    if (winners.length > 0) {
      const winnerMentions = winners.map(w => `<@${w}>`).join(', ');
      await giveawayMsg.reply({
        content: `🎉 Congratulations ${winnerMentions}! You won the **${giveaway.prize}**!`
      });
    } else {
      await giveawayMsg.reply({
        content: `${config.emojis.warning} No valid entries found for **${giveaway.prize}**, so no winner could be chosen!`
      });
    }

    return winners;
  } catch (err) {
    console.error(`Error ending giveaway ${messageId}:`, err);
    return null;
  }
}

/**
 * Background ticker to check and end giveaways on schedule
 */
function initGiveawayTicker(client) {
  setInterval(async () => {
    const giveaways = db.giveaways.all();
    const now = Date.now();

    for (const [messageId, g] of Object.entries(giveaways)) {
      if (!g.ended && now >= g.endAt) {
        await endGiveaway(client, messageId, false);
      }
    }
  }, 5000);
}

module.exports = {
  isBlacklisted,
  buildGiveawayEmbed,
  checkGiveawayRequirements,
  handleGiveawayEnter,
  endGiveaway,
  initGiveawayTicker
};
