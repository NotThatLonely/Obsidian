const slash = require('../slash');
const features = require('../features');
const guildban = require('../features/guildban');
const config = require('../../config');
const {
  handleTicketTrigger,
  handleTicketAction,
  handleModalSubmit
} = require('../handlers/ticketHandler');
const { handleGiveawayEnter } = require('../handlers/giveawayHandler');

module.exports = {
  name: 'interactionCreate',
  async execute(client, interaction) {
    try {
      // Commands switched off with /command disable.
      if (interaction.isChatInputCommand() && require('../features/extra').isDisabled(interaction.commandName)) {
        return await interaction.reply({ content: '❌ This command is currently disabled.', flags: 64 });
      }

      // The stats card services own these commands and apply the same Moderator role
      // role gate themselves. Exit before the general slash router to avoid a
      // duplicate acknowledgement racing their generated image replies.
      if (interaction.isChatInputCommand() && ['bedwars', 'practice', 'leaderboard'].includes(interaction.commandName)) return;

      // The new modules are checked first so their slash commands and buttons are handled once.
      if (client.legacyAddons && await client.legacyAddons.handleInteraction(interaction)) return;

      if (await features.handleInteraction(client, interaction)) return;

      if (interaction.isButton()) {
        const customId = interaction.customId;
        if (customId.startsWith('ticket_button_')) {
          return await handleTicketTrigger(interaction, customId.replace('ticket_button_', ''));
        }
        if (customId.startsWith('ticket_action_') || customId === 'ticket_confirm_close' || customId === 'ticket_cancel_close') {
          return await handleTicketAction(interaction);
        }
        if (customId.startsWith('giveaway_enter_')) {
          return await handleGiveawayEnter(interaction);
        }
      }

      if (interaction.isStringSelectMenu()) {
        const customId = interaction.customId;
        if (customId.startsWith('ticket_select_')) {
          return await handleTicketTrigger(interaction, customId.replace('ticket_select_', ''), interaction.values[0]);
        }
      }

      if (interaction.isModalSubmit() && interaction.customId.startsWith('ticket_modal_')) {
        return await handleModalSubmit(interaction);
      }

      if (interaction.isChatInputCommand()) {
        const name = interaction.commandName;

        if (name === 'autorole') {
          const { PermissionFlagsBits } = require('discord.js');
          const settings = require('../utils/settings');
          if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles)) {
            await interaction.reply({ content: '❌ You need the **Manage Roles** permission to manage AutoRole.', ephemeral: true });
            return;
          }
          const me = interaction.guild.members.me || await interaction.guild.members.fetchMe();
          if (!me.permissions.has(PermissionFlagsBits.ManageRoles)) {
            await interaction.reply({ content: '❌ I need the **Manage Roles** permission to assign roles.', ephemeral: true });
            return;
          }
          const configNow = settings.getConfig();
          configNow.addons.autorole ||= { enabled: true, roleIds: [] };
          configNow.addons.autorole.roleIds ||= [];
          const action = interaction.options.getSubcommand();
          const role = interaction.options.getRole('role');

          if (action === 'list') {
            const roles = configNow.addons.autorole.roleIds
              .map(id => interaction.guild.roles.cache.get(id))
              .filter(Boolean);
            await interaction.reply({
              content: roles.length ? `**AutoRole list**\\n${roles.map(r => `• ${r}`).join('\\n')}` : 'AutoRole list is empty. Use `/autorole add` to add a role.',
              ephemeral: true
            });
            return;
          }

          if (!role || role.id === interaction.guild.id || role.managed || role.position >= me.roles.highest.position) {
            await interaction.reply({ content: '❌ That role cannot be assigned by me. Move my bot role above it and choose a normal server role.', ephemeral: true });
            return;
          }

          const ids = configNow.addons.autorole.roleIds;
          if (action === 'add') {
            if (ids.includes(role.id)) {
              await interaction.reply({ content: `ℹ️ ${role} is already in the AutoRole list.`, ephemeral: true });
              return;
            }
            ids.push(role.id);
          } else if (action === 'remove') {
            if (!ids.includes(role.id)) {
              await interaction.reply({ content: `ℹ️ ${role} is not in the AutoRole list.`, ephemeral: true });
              return;
            }
            configNow.addons.autorole.roleIds = ids.filter(id => id !== role.id);
          }

          try {
            settings.saveConfig(configNow);
            await interaction.reply({
              content: action === 'add' ? `✅ Added ${role} to AutoRole. New members will receive it.` : `✅ Removed ${role} from AutoRole.`,
              ephemeral: true
            });
          } catch (error) {
            await interaction.reply({ content: `❌ Could not save AutoRole configuration: ${error.message}`, ephemeral: true });
          }
          return;
        }

        // The Minecraft /guild invite and kick commands are not ordinary prefix
        // commands; preserve their Moderator role + Guild Command role checks here.
        if (name === 'guild') {
          const accessRoleId = process.env.DISCORD_ACCESS_ROLE_ID || config.discord?.accessRoleId;
          const staffRoleId = process.env.GUILD_COMMAND_ROLE_ID || config.guild?.commandRoleId;
          const roles = interaction.member?.roles?.cache;
          if (!accessRoleId || !roles?.has(accessRoleId) || !staffRoleId || !roles?.has(staffRoleId)) {
            await interaction.reply({ content: '❌ You do not have permission to use Minecraft guild commands.', ephemeral: true });
            return;
          }
          const action = interaction.options.getSubcommand();
          const username = interaction.options.getString('username');
          if (!/^[A-Za-z0-9_]{1,16}$/.test(username || '') || !['invite', 'kick', 'ban', 'unban'].includes(action)) {
            await interaction.reply({ content: '❌ Invalid Minecraft username or action.', ephemeral: true });
            return;
          }
          if (action === 'ban' || action === 'unban') return await guildban.handle(client, interaction, action, username);
          if (action === 'invite' && guildban.find(username)) {
            await interaction.reply({ content: `❌ **${username}** is guild-banned. Use \`/guild unban\` first.`, ephemeral: true });
            return;
          }
          if (!client.sendMinecraftCommand?.(`/g ${action} ${username}`)) {
            await interaction.reply({ content: '❌ Minecraft bot is not ready.', ephemeral: true });
            return;
          }
          await interaction.reply({ content: `✅ Sent \`/g ${action} ${username}\` to Minecraft.`, ephemeral: true });
          return;
        }

        // Preserve the previous global Moderator role, while keeping information,
        // XP, invite, and fun add-on commands publicly usable as intended.
        const publicCommands = new Set([
          'guildinfo', 'guildonline', 'transactionhistory', 'guildcontribution',
          'guildaccept', 'guildremove', 'xp', 'xp-leaderboard', 'invites',
          'invite-leaderboard', 'coinflip', 'roll', 'choose', 'wouldyourather', 'trivia',
        ]);
        if (!publicCommands.has(name)) {
          const accessRoleId = process.env.DISCORD_ACCESS_ROLE_ID || config.discord?.accessRoleId;
          if (!accessRoleId || !interaction.member?.roles?.cache?.has(accessRoleId)) {
            await interaction.reply({ content: '❌ You do not have permission to use this command.', ephemeral: true });
            return;
          }
        }
        return await slash.handleSlash(client, interaction);
      }
    } catch (err) {
      console.error('Error in interactionCreate handler:', err);
      const payload = { content: `❌ An interaction error occurred: ${err.message}`, ephemeral: true };
      if (interaction.replied || interaction.deferred) {
        await interaction.followUp(payload).catch(() => {});
      } else {
        await interaction.reply(payload).catch(() => {});
      }
    }
  }
};
