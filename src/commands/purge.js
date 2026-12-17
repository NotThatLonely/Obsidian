const { PermissionFlagsBits } = require('discord.js');

module.exports = {
  name: 'purge',
  description: 'Delete messages from this channel',

  async execute(message, args) {
    const amount = Number(args[0]);

    // Check user's permission
    if (!message.member.permissions.has(PermissionFlagsBits.ManageMessages)) {
      return message.reply('❌ You need Manage Messages permission.');
    }

    // Check bot's permission
    if (!message.channel.permissionsFor(message.guild.members.me)
      ?.has(PermissionFlagsBits.ManageMessages)) {
      return message.reply('❌ I need Manage Messages permission.');
    }

    // Validate amount
    if (!Number.isInteger(amount) || amount < 1 || amount > 100) {
      return message.reply('❌ Choose an amount between 1 and 100.');
    }

    try {
      // Delete messages (messages older than 14 days are skipped)
      const deleted = await message.channel.bulkDelete(amount, true);

      // Send confirmation
      return message.reply({
        content: `🧹 Deleted **${deleted.size}** messages.`,
        allowedMentions: { repliedUser: false }
      });

    } catch (error) {
      console.error('Purge error:', error);
      return message.reply('❌ Failed to delete messages.');
    }
  }
};