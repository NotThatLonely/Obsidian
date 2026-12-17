const { EmbedBuilder } = require('discord.js');

// ==========================================
// WELCOME / LEAVE CONFIGURATION
// Edit everything here!
// ==========================================

const CONFIG = {
  welcome: {
    enabled: true,
    channelId: process.env.WELCOME_CHANNEL_ID,

    title: '👋 Welcome to the Server!',
    memberText: 'Just joined the community!',
    description: [
      "You're our member #{count}!",
      "We're glad to have you here."
    ],

    footer: 'SERVER COMMUNITY • WELCOME',
    color: 0x57F287
  },

  leave: {
    enabled: true,
    channelId: process.env.LEAVE_CHANNEL_ID,

    title: '😢 Member Left',
    memberText: 'Has left the server.',
    description: [
      "We'll miss you!",
      'We hope to see you again someday.'
    ],

    footer: 'SERVER COMMUNITY • GOODBYE',
    color: 0xED4245
  }
};

// ==========================================
// EVENT HANDLERS
// No need to edit below this line
// ==========================================

function setupWelcome(client) {

  client.on('guildMemberAdd', async member => {
    const config = CONFIG.welcome;

    if (!config.enabled || !config.channelId) return;

    try {
      const channel = await client.channels.fetch(config.channelId);
      if (!channel?.isTextBased()) return;

      const embed = new EmbedBuilder()
        .setColor(config.color)
        .setTitle(config.title)
        .setAuthor({
          name: member.user.username,
          iconURL: member.user.displayAvatarURL({ size: 256 })
        })
        .setDescription(
          `${config.memberText}\n\n` +
          config.description.join('\n').replace('{count}', member.guild.memberCount)
        )
        .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
        .setFooter({ text: config.footer })
        .setTimestamp();

      await channel.send({ embeds: [embed] });

    } catch (error) {
      console.error('Welcome system error:', error);
    }
  });

  client.on('guildMemberRemove', async member => {
    const config = CONFIG.leave;

    if (!config.enabled || !config.channelId) return;

    try {
      const channel = await client.channels.fetch(config.channelId);
      if (!channel?.isTextBased()) return;

      const embed = new EmbedBuilder()
        .setColor(config.color)
        .setTitle(config.title)
        .setAuthor({
          name: member.user.username,
          iconURL: member.user.displayAvatarURL({ size: 256 })
        })
        .setDescription(
          `${config.memberText}\n\n${config.description.join('\n')}`
        )
        .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
        .setFooter({ text: config.footer })
        .setTimestamp();

      await channel.send({ embeds: [embed] });

    } catch (error) {
      console.error('Leave system error:', error);
    }
  });

  console.log('✅ Welcome / Leave system loaded.');
}

module.exports = { setupWelcome };