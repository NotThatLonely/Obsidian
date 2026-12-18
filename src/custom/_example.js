'use strict';
// Example of your own command and setting. Copy this file to src/custom/hello.js (no leading underscore) and restart the bot.
// Files starting with _ are ignored. Files in src/custom are never touched by updates that only replace src/features and the rest of src.
const { SlashCommandBuilder } = require('discord.js');
const settings = require('../utils/settings');
const { say } = require('../utils/ui');

module.exports = {
  commands: [{
    category: 'Custom', // shown in /help
    data: new SlashCommandBuilder().setName('hello').setDescription('Say hello')
      .addUserOption(o => o.setName('member').setDescription('Who to greet')),
    // Optional: who may use it. Leave out for everyone. member is a GuildMember.
    // can: member => member.permissions.has('ManageMessages'),
    async execute(interaction /*, client */) {
      // Settings live in config.js, for example:  "hello": { "greeting": "Hello" }
      const greeting = settings.getConfig().hello?.greeting || 'Hello';
      const user = interaction.options.getUser('member') || interaction.user;
      return say(interaction, `${greeting}, ${user}!`);
    }
  }],
  // Optional: runs once at startup, for timers and event listeners.
  // start(client) { client.on('guildMemberAdd', member => { /* ... */ }); }
};
