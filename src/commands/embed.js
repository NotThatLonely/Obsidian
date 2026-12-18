const { EmbedBuilder } = require('discord.js');

module.exports = {
  name: 'embed',
  description: 'Send an embed through the bot',

  async execute(message, args) {
    const title = args[0];
    const description = args[1];
    const color = args[2];
    const channelId = args[3];

    const channel = channelId
      ? await message.guild.channels.fetch(channelId)
      : message.channel;

    if (!channel?.isTextBased()) {
      return message.reply('❌ Invalid text channel.');
    }

    const embed = new EmbedBuilder()
      .setTitle(title)
      .setDescription(description)
      .setColor(/^#[0-9a-fA-F]{6}$/.test(color) ? color : '#7A8599')
      .setTimestamp();

    await channel.send({ embeds: [embed] });

    return message.reply('✅ Embed sent!');
  }
};