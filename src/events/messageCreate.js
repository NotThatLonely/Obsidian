const config = require('../../config');
const moderation = require('../features/moderation');
const community = require('../features/community');

module.exports = {
  name: 'messageCreate',
  async execute(client, message) {
    // Sticky first: it must also react to other bots' messages, counting-channel messages and anything else that lands in the channel.
    if (message.guild && message.author.id !== client.user.id) community.onMessageSticky(message);
    if (message.author.bot || !message.guild) return;

    // Trap channel first, then AutoMod/XP, once. The promise is shared synchronously so the
    // chat bridge in dc.js also skips trapped or moderated messages. This is deliberately here
    // rather than in a separate listener, so blocked messages cannot also execute a command.
    const preflight = moderation.handleTrap(client, message)
      .then(trapped => trapped || (client.legacyAddons ? client.legacyAddons.onMessage(message) : false));
    message.__legacyPreflight = preflight;
    if (await preflight || message.deleted) return;
    if (await require('../features/counting').handle(message)) return;

    await community.onMessageAfk(message).catch(error => console.warn('[AFK]', error.message));

    const prefix = process.env.PREFIX || config.bot?.prefix || '!';
    if (!message.content.startsWith(prefix)) return;

    const args = message.content.slice(prefix.length).trim().split(/ +/);
    const commandName = args.shift().toLowerCase();

    const command = client.commands.get(commandName);
    if (!command) return;

    // Preserve the existing Moderator role gate for Discord prefix commands.
    const accessRoleId = process.env.STRANGE_ACCESS_ROLE_ID || config.bot?.strangeAccessRoleId;
    if (!accessRoleId || !message.member?.roles?.cache?.has(accessRoleId)) return;

    try {
      await command.execute(message, args);
    } catch (error) {
      console.error(`Error executing command ${commandName}:`, error);
      message.reply({
        content: `${config.emojis.error} An unexpected error occurred while executing this command: \`${error.message}\``
      }).catch(() => {});
    }
  }
};
