module.exports = {
  name: 'say',
  description: 'Send a message through the bot',

  async execute(message, args) {
    const content = args[0];
    const channelId = args[1];

    const channel = channelId
      ? await message.guild.channels.fetch(channelId)
      : message.channel;

    if (!channel?.isTextBased()) {
      return message.reply('❌ Invalid text channel.');
    }

    await channel.send({
      content,
      allowedMentions: { parse: [] }
    });

    return message.reply('✅ Message sent!');
  }
};