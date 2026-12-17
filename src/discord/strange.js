const fs = require('fs');
const path = require('path');
const slash = require('../slash');
const { Collection } = require('discord.js');

const COMMANDS_DIR = path.join(__dirname, '..', 'commands');

function loadCommands(client) {
  client.commands = new Collection();

  function loadDirectory(dir) {
    if (!fs.existsSync(dir)) {
      throw new Error(`Commands folder not found: ${dir}`);
    }

    for (const file of fs.readdirSync(dir)) {
      const fullPath = path.join(dir, file);

      if (fs.statSync(fullPath).isDirectory()) {
        loadDirectory(fullPath);
        continue;
      }

      if (!file.endsWith('.js')) continue;

      try {
        const command = require(fullPath);

        if (!command.name || typeof command.execute !== 'function') {
          console.warn(`⚠️ Skipped invalid command: ${fullPath}`);
          continue;
        }

        client.commands.set(command.name.toLowerCase(), command);

        console.log(`✅ Loaded command: ${command.name}`);
      } catch (error) {
        console.error(`❌ Failed loading ${fullPath}:`, error);
      }
    }
  }

  loadDirectory(COMMANDS_DIR);

  console.log(`✅ Loaded ${client.commands.size} commands.`);
}

function attach(client) {
  if (client.strangeLoaded) return;

  client.strangeLoaded = true;

  loadCommands(client);

  // ===============================
  // PREFIX COMMANDS
  // ===============================

  client.on('messageCreate', async message => {
    if (!message.guild || message.author.bot) return;

    const prefix = process.env.PREFIX || '!';

    if (!message.content.startsWith(prefix)) return;

    const args = message.content
      .slice(prefix.length)
      .trim()
      .split(/\s+/);

    const commandName = args.shift()?.toLowerCase();

    if (!commandName) return;

    // Existing Minecraft commands stay in dc.js
    const minecraftCommands = [
      'status',
      'say',
      'cmd',
      'g',
      'helpmc'
    ];

    if (minecraftCommands.includes(commandName)) return;

    const command = client.commands.get(commandName);

    if (!command) return;


    // Access role restriction
    const accessRoleId =
      process.env.STRANGE_ACCESS_ROLE_ID;

    if (
      !accessRoleId ||
      !message.member ||
      !message.member.roles.cache.has(accessRoleId)
    ) return;

    try {
      await command.execute(message, args);
    } catch (error) {
      console.error(
        `❌ Command "${commandName}" failed:`,
        error
      );

      await message.reply(
        '❌ Something went wrong executing that command.'
      ).catch(() => {});
    }
  });

// ===============================
// SLASH COMMANDS
// ===============================

client.on('interactionCreate', async interaction => {
  if (!interaction.isChatInputCommand()) return;

  // Keep existing stats commands handled by their own modules
  if (interaction.commandName === 'bedwars') return;

  // Public Minecraft guild information commands
  const publicGuildCommands = [
    'guildinfo',
    'guildonline',
    'transactionhistory',
    'guildcontribution'
  ];

  // Staff-only guild management commands
  const guildStaffCommands = [
    'guildaccept',
    'guildremove'
  ];

  // These commands have their own permission handling
  if (
    publicGuildCommands.includes(interaction.commandName) ||
    guildStaffCommands.includes(interaction.commandName)
  ) {
    try {
      await slash.handleSlash(client, interaction);
    } catch (error) {
      console.error('❌ Guild slash command error:', error);
    }

    return;
  }

  // All other Strange slash commands require Bot Access
  const accessRoleId =
    process.env.DISCORD_ACCESS_ROLE_ID;

  if (
    !accessRoleId ||
    !interaction.member?.roles?.cache?.has(accessRoleId)
  ) {
    return interaction.reply({
      content: '❌ You do not have permission to use this command.',
      ephemeral: true
    }).catch(() => {});
  }
  // ===============================
  // MINECRAFT GUILD SLASH COMMANDS
  // ===============================

  if (interaction.commandName === 'guild') {
    const action = interaction.options.getSubcommand();
    const username = interaction.options.getString('username');

    if (!/^[A-Za-z0-9_]{1,16}$/.test(username)) {
      return interaction.reply({
        content: '❌ Invalid Minecraft username.',
        ephemeral: true
      });
    }

    const command = `/g ${action} ${username}`;

    if (!client.sendMinecraftCommand) {
      return interaction.reply({
        content: '❌ Minecraft command sender is unavailable.',
        ephemeral: true
      });
    }

    if (!client.sendMinecraftCommand(command)) {
      return interaction.reply({
        content: '❌ Minecraft bot is not ready.',
        ephemeral: true
      });
    }

    return interaction.reply({
      content: `✅ Sent \`${command}\` to Minecraft.`,
      ephemeral: true
    });
  }

  try {
    await slash.handleSlash(client, interaction);
  } catch (error) {
    console.error('❌ Slash command error:', error);
  }
});

// ===============================
// TICKET / GIVEAWAY INTERACTIONS
// ===============================

const interactionEvent =
  require('../events/interactionCreate');

client.on('interactionCreate', async interaction => {
  try {
    await interactionEvent.execute(client, interaction);
  } catch (error) {
    console.error('❌ Interaction error:', error);
  }
});

  // ===============================
  // BACKGROUND SYSTEMS
  // ===============================

  client.once('ready', async () => {
    console.log('✅ Strange modules initializing...');

    try {
      const {
        initGiveawayTicker
      } = require('../handlers/giveawayHandler');

      const {
        initTempbanTicker
      } = require('../handlers/tempbanHandler');

      initGiveawayTicker(client);
      initTempbanTicker(client);

      console.log('✅ Giveaway ticker initialized.');
      console.log('✅ Temporary ban ticker initialized.');
      console.log('✅ Strange background systems initialized.');
      console.log('✅ Strange modules connected!');
    } catch (error) {
      console.error('❌ Strange initialization error:', error);
    }
  });

  console.log('✅ Strange linker attached to existing Discord client.');
}

module.exports = {
  attach
};