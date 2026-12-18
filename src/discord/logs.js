const { EmbedBuilder } = require('discord.js');

function setupLogs(client) {
  const channelId = process.env.DISCORD_LOG_CHANNEL_ID;

  if (!channelId) {
    console.log('ℹ️ Logging disabled: no DISCORD_LOG_CHANNEL_ID configured.');
    return;
  }

  const enabled = key => process.env[key] === 'true';

  async function log(title, description, color = 0x7A8599) {
    try {
      const channel = await client.channels.fetch(channelId);

      if (!channel?.isTextBased() || !channel.send) return;

      const embed = new EmbedBuilder()
        .setColor(color)
        .setTitle(title)
        .setDescription(String(description).slice(0, 4000))
        .setTimestamp();

      await channel.send({
        embeds: [embed],
        allowedMentions: { parse: [] }
      });
    } catch (error) {
      console.error('Logging error:', error.message);
    }
  }

  // Message deleted
  if (enabled('LOG_MESSAGE_DELETE')) {
    client.on('messageDelete', message => {
      if (message.author?.bot) return;

      log(
        '🗑️ Message Deleted',
        `**Author:** ${message.author?.tag || 'Unknown'}\n` +
        `**Channel:** ${message.channel}\n` +
        `**Content:** ${(message.content || 'Unavailable').slice(0, 900)}`,
        0xED4245
      );
    });
  }

  // Message edited
  if (enabled('LOG_MESSAGE_EDIT')) {
    client.on('messageUpdate', (oldMessage, newMessage) => {
      if (newMessage.author?.bot) return;
      if (oldMessage.content === newMessage.content) return;

      log(
        '✏️ Message Edited',
        `**Author:** ${newMessage.author?.tag || 'Unknown'}\n` +
        `**Channel:** ${newMessage.channel}\n` +
        `**Before:** ${(oldMessage.content || 'Unavailable').slice(0, 800)}\n` +
        `**After:** ${(newMessage.content || 'Unavailable').slice(0, 800)}`,
        0xFEE75C
      );
    });
  }

  // Member joined
  if (enabled('LOG_MEMBER_JOIN')) {
    client.on('guildMemberAdd', member => {
      log(
        '📥 Member Joined',
        `**User:** ${member.user.tag}\n**ID:** ${member.id}`,
        0x57F287
      );
    });
  }

  // Member left
  if (enabled('LOG_MEMBER_LEAVE')) {
    client.on('guildMemberRemove', member => {
      log(
        '📤 Member Left',
        `**User:** ${member.user.tag}\n**ID:** ${member.id}`,
        0xED4245
      );
    });
  }

  // Ban / Unban
  if (enabled('LOG_BANS')) {
    client.on('guildBanAdd', ban => {
      log(
        '🔨 Member Banned',
        `**User:** ${ban.user.tag}\n**ID:** ${ban.user.id}`,
        0xED4245
      );
    });

    client.on('guildBanRemove', ban => {
      log(
        '🔓 Member Unbanned',
        `**User:** ${ban.user.tag}\n**ID:** ${ban.user.id}`,
        0x57F287
      );
    });
  }

  // Voice activity
  if (enabled('LOG_VOICE')) {
    client.on('voiceStateUpdate', (oldState, newState) => {
      const member = newState.member || oldState.member;
      if (!member) return;

      if (!oldState.channel && newState.channel) {
        log('🔊 Joined Voice', `**User:** ${member.user.tag}\n**Channel:** ${newState.channel.name}`);
      } else if (oldState.channel && !newState.channel) {
        log('🔇 Left Voice', `**User:** ${member.user.tag}\n**Channel:** ${oldState.channel.name}`);
      } else if (oldState.channelId !== newState.channelId) {
        log('🔁 Switched Voice', `**User:** ${member.user.tag}\n**From:** ${oldState.channel.name}\n**To:** ${newState.channel.name}`);
      }
    });
  }

  // Role changes
  if (enabled('LOG_ROLE_UPDATE')) {
    client.on('guildMemberUpdate', (oldMember, newMember) => {
      const added = newMember.roles.cache.filter(role => !oldMember.roles.cache.has(role.id));
      const removed = oldMember.roles.cache.filter(role => !newMember.roles.cache.has(role.id));

      if (added.size) {
        log('➕ Role Added', `**Member:** ${newMember.user.tag}\n**Roles:** ${added.map(r => r.name).join(', ')}`);
      }

      if (removed.size) {
        log('➖ Role Removed', `**Member:** ${newMember.user.tag}\n**Roles:** ${removed.map(r => r.name).join(', ')}`);
      }
    });
  }

  console.log('✅ Logging module loaded.');
}

module.exports = { setupLogs };
