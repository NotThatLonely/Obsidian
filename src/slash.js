const {
  REST,
  Routes,
  SlashCommandBuilder,
  PermissionFlagsBits,
  ApplicationCommandOptionType,
  ChannelType,
  Collection
} = require('discord.js');

const stats = require('./stats/stats');
const practiceStats = require('./stats/practice');
const gstats = require('./stats/gstats');
const guildcommands = require('./discord/guildcommands');

const features = require('./features');
const opt = ApplicationCommandOptionType;
const sub = (name, description) => ({ name, description });


function buildCommands(client) {
  const commands = [];
  const add = (name, description, build) => {
    const command = new SlashCommandBuilder().setName(name).setDescription(description);
    build(command);
    commands.push(command.toJSON());
  };

  const str = (name, description, required = true, choices) => o => {
    o.setName(name).setDescription(description).setRequired(required);
    if (choices) o.addChoices(...choices.map(value => ({ name: value, value: value.toLowerCase() })));
    return o;
  };

  const user = (name = 'user', required = true) => o =>
    o.setName(name).setDescription('Select a server member').setRequired(required);

  const role = (name, required = true) => o =>
    o.setName(name).setDescription('Select a server role').setRequired(required);

  const channel = (name = 'channel', required = false) => o =>
    o.setName(name).setDescription('Select a text channel')
      .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
      .setRequired(required);

  // AutoRole: configurable roles automatically assigned to new members.
  add('autorole', 'Manage roles automatically assigned to new members', c => c
    .addSubcommand(sc => sc.setName('add').setDescription('Add a role to the autorole list')
      .addRoleOption(o => o.setName('role').setDescription('Role to assign to new members').setRequired(true)))
    .addSubcommand(sc => sc.setName('remove').setDescription('Remove a role from the autorole list')
      .addRoleOption(o => o.setName('role').setDescription('Role to stop assigning').setRequired(true)))
    .addSubcommand(sc => sc.setName('list').setDescription('Show roles assigned to new members')));

  // Moderation commands: typed member/channel/role selectors and distinct fields.
  add('ban', 'Ban a member, optionally for a limited duration', c => c
    .addUserOption(user())
    .addStringOption(str('time', 'Duration such as 10m, 2h, 7d; leave empty for permanent', false))
    .addStringOption(str('reason', 'Reason sent to the member and recorded in audit log', false)));

  add('unban', 'Unban a user by Discord ID', c =>
    c.addStringOption(str('user_id', '18–20 digit Discord user ID')));

  add('kick', 'Kick a member from this server', c =>
    c.addUserOption(user())
      .addStringOption(str('reason', 'Reason for the kick', false)));

  add('to', 'Timeout a member', c =>
    c.addUserOption(user())
      .addStringOption(str('duration', 'Duration such as 10m, 2h, or 7d'))
      .addStringOption(str('reason', 'Reason for timeout', false)));

  add('unto', 'Remove a member timeout', c => c.addUserOption(user()));

  for (const name of ['lock', 'unlock', 'hide', 'unhide']) {
    add(name, `${name[0].toUpperCase()}${name.slice(1)} a text channel`, c =>
      c.addChannelOption(channel()));
  }

  add('oprole', 'Configure the OP role', c =>
    c.addStringOption(str('action', 'Choose whether to set or unset the OP role', true, ['Set', 'Unset']))
      .addRoleOption(role('role', false)));

  add('op', 'Assign the configured OP role to a member', c => c.addUserOption(user()));

  add('deop', 'Remove the configured OP role from a member', c => c.addUserOption(user()));

  add('purge', 'Delete messages from this channel', c => c
    .addIntegerOption(o =>
      o.setName('amount')
        .setDescription('Number of messages to delete (1–100)')
        .setMinValue(1)
        .setMaxValue(100)
        .setRequired(true)
    )
  );

  // Send message through bot
  add('say', 'Send a message through the bot', c => c
    .addStringOption(str('message', 'Message to send'))
    .addChannelOption(channel())
  );

  // Send embed through bot
  add('embed', 'Send an embed through the bot', c => c
    .addStringOption(str('title', 'Embed title'))
    .addStringOption(str('description', 'Embed description'))
    .addStringOption(str('color', 'Hex color, e.g. #7A8599', false))
    .addChannelOption(channel())
  );

  // Ticket panel command group. Existing panel.js receives its original positional args.
  add('panel', 'Create and configure ticket panels', c => c
    .addSubcommand(s => s.setName('create').setDescription('Create and post a ticket panel')
      .addStringOption(str('name', 'Unique panel name'))
      .addStringOption(o => o.setName('dropdown').setDescription('Use a category dropdown?').setRequired(true).addChoices({ name: 'Enabled', value: 'enable' }, { name: 'Disabled', value: 'disable' }))
      .addStringOption(o => o.setName('form').setDescription('Ask questions before opening a ticket?').setRequired(true).addChoices({ name: 'Enabled', value: 'enable' }, { name: 'Disabled', value: 'disable' }))
      .addRoleOption(role('support_role'))
      .addRoleOption(role('mention_role')))
    .addSubcommand(s => s.setName('delete').setDescription('Delete a panel configuration')
      .addStringOption(str('name', 'Panel name')))
    .addSubcommand(s => s.setName('dropdownstyle').setDescription('Add, edit, or remove a dropdown option')
      .addStringOption(o => o.setName('action').setDescription('What to do').setRequired(true).addChoices({ name: 'Add', value: 'add' }, { name: 'Edit', value: 'edit' }, { name: 'Remove', value: 'remove' }))
      .addStringOption(str('name', 'Dropdown option name'))
      .addStringOption(str('description', 'Short description shown in the menu', false))
      .addStringOption(str('emoji', 'Emoji for the option', false))
      .addChannelOption(o => o.setName('category').setDescription('Category where tickets are created').addChannelTypes(ChannelType.GuildCategory).setRequired(false)))
    .addSubcommand(s => s.setName('form').setDescription('Create, edit, or delete panel questions')
      .addStringOption(o => o.setName('action').setDescription('What to do').setRequired(true).addChoices({ name: 'Create', value: 'create' }, { name: 'Edit', value: 'edit' }, { name: 'Delete', value: 'delete' }))
      .addStringOption(str('question1', 'First question', false))
      .addStringOption(str('question2', 'Second question', false))
      .addStringOption(str('question3', 'Third question', false))
      .addStringOption(str('question4', 'Fourth question', false))
      .addStringOption(str('question5', 'Fifth question', false)))
    .addSubcommand(s => s.setName('support').setDescription('Set or unset ticket support access')
      .addStringOption(o => o.setName('action').setDescription('Set or unset').setRequired(true).addChoices({ name: 'Set', value: 'set' }, { name: 'Unset', value: 'unset' }))
      .addStringOption(str('target_id', 'User ID or role ID; the bot detects which one it is')))
    .addSubcommand(s => s.setName('setadmin').setDescription('Set or unset a bot administrator')
      .addStringOption(o => o.setName('action').setDescription('Set or unset').setRequired(true).addChoices({ name: 'Set', value: 'set' }, { name: 'Unset', value: 'unset' }))
      .addStringOption(str('target_id', 'User ID or role ID; the bot detects which one it is'))));

  // Minecraft Guild Management
  add('guild', 'Manage Minecraft guild members', c => c
    .addSubcommand(s =>
      s.setName('invite')
        .setDescription('Invite a player to the Minecraft guild')
        .addStringOption(o =>
          o.setName('username')
            .setDescription('Minecraft username')
            .setRequired(true)
        )
    )
    .addSubcommand(s =>
      s.setName('kick')
        .setDescription('Kick a player from the Minecraft guild')
        .addStringOption(o =>
          o.setName('username')
            .setDescription('Minecraft username')
            .setRequired(true)
        )
    )
    .addSubcommand(s => s.setName('ban').setDescription('Ban a player from the Minecraft guild')
      .addStringOption(o => o.setName('username').setDescription('Minecraft username').setRequired(true))
      .addStringOption(o => o.setName('reason').setDescription('Reason').setMaxLength(400)))
    .addSubcommand(s => s.setName('unban').setDescription('Lift a guild ban')
      .addStringOption(o => o.setName('username').setDescription('Minecraft username').setRequired(true))
      .addStringOption(o => o.setName('reason').setDescription('Reason').setMaxLength(400)))
  );

  // Guild information commands — public for everyone
  add('guildinfo', 'Show Minecraft guild information', c =>
    c.setDefaultMemberPermissions(null)
  );

  add('guildonline', 'Show online Minecraft guild members', c =>
    c.setDefaultMemberPermissions(null)
  );

  add('transactionhistory', 'Show Minecraft guild transaction history', c =>
    c.setDefaultMemberPermissions(null)
  );

  add('guildcontribution', 'Show Minecraft guild contributions', c =>
    c
      .setDefaultMemberPermissions(null)
      .addStringOption(o =>
        o.setName('mode')
          .setDescription('Contribution period')
          .setRequired(false)
          .addChoices(
            { name: 'Total', value: 'Total' },
            { name: 'Monthly', value: 'Monthly' },
            { name: 'Yearly', value: 'Yearly' }
          )
      )
  );

  // Guild acceptance
  add('guildaccept', 'Accept a Discord member into the Minecraft guild', c => c
    .addUserOption(o =>
      o.setName('member')
        .setDescription('Discord member to accept')
        .setRequired(true)
    )
    .addStringOption(o =>
      o.setName('ign')
        .setDescription('Minecraft username')
        .setRequired(true)
    )
  );

  // Guild removal
  add('guildremove', 'Remove a Discord member from the Minecraft guild role', c => c
    .addStringOption(o =>
      o.setName('username')
        .setDescription('Minecraft username')
        .setRequired(true)
    )
    .addUserOption(o =>
      o.setName('member')
        .setDescription('Discord member to remove')
        .setRequired(false)
    )
    .addStringOption(o =>
      o.setName('reason')
        .setDescription('Reason for removal')
        .setRequired(false)
    )
  );

  // Giveaway subcommands.
  add('giveaway', 'Manage giveaways', c => c
    .addSubcommand(s => s.setName('start').setDescription('Start a giveaway')
      .addStringOption(str('duration', 'How long it runs, e.g. 10m, 1h, 2d'))
      .addIntegerOption(o => o.setName('winners').setDescription('Number of winners').setMinValue(1).setMaxValue(20).setRequired(true))
      .addStringOption(str('prize', 'What participants can win'))
      .addIntegerOption(o => o.setName('required_level').setDescription('Optional minimum XP level required to enter').setMinValue(0).setMaxValue(10000).setRequired(false))
      .addIntegerOption(o => o.setName('required_invites').setDescription('Optional minimum active invites required to enter').setMinValue(0).setMaxValue(10000).setRequired(false))
      .addRoleOption(o => o.setName('bypass_role').setDescription('Optional role that bypasses level/invite requirements').setRequired(false))
      .addRoleOption(o => o.setName('bonus_role').setDescription('Optional role that earns bonus entries').setRequired(false))
      .addIntegerOption(o => o.setName('bonus_entries').setDescription('Total weighted entries for members with the bonus role').setMinValue(2).setMaxValue(20).setRequired(false)))
    .addSubcommand(s => s.setName('end').setDescription('End an active giveaway').addStringOption(str('message_id', 'Giveaway message ID')))
    .addSubcommand(s => s.setName('reroll').setDescription('Choose replacement winners').addStringOption(str('message_id', 'Giveaway message ID')))
    .addSubcommand(s => s.setName('blacklist').setDescription('Block a user or role from giveaways').addStringOption(str('target_id', 'User or role ID')))
    .addSubcommand(s => s.setName('unblacklist').setDescription('Remove a giveaway blacklist entry').addStringOption(str('target_id', 'User or role ID')))
    .addSubcommand(s => s.setName('prizechange').setDescription('Change an active giveaway prize').addStringOption(str('message_id', 'Giveaway message ID')).addStringOption(str('prize', 'New prize')))
    .addSubcommand(s => s.setName('winnerchange').setDescription('Change giveaway winner count').addStringOption(str('message_id', 'Giveaway message ID')).addIntegerOption(o => o.setName('count').setDescription('New number of winners').setMinValue(1).setMaxValue(20).setRequired(true))));

  // Keep custom commands that have no explicit schema as simple optional text inputs.
  for (const [name, command] of client.commands) {
    if (['ban', 'unban', 'kick', 'to', 'unto', 'lock', 'unlock', 'hide', 'unhide', 'oprole', 'op', 'deop', 'purge', 'say', 'embed', 'panel', 'giveaway', 'guild', 'guildinfo', 'guildonline', 'transactionhistory', 'guildcontribution', 'guildaccept', 'guildremove', 'help', 'rank', 'lockdown'].includes(name)) continue;
    if (!/^[a-z0-9_-]{1,32}$/.test(name)) continue;

    add(name, (command.description || `${name} command`).slice(0, 100), c =>
      c.addStringOption(str('text', 'Optional command text or arguments', false)));
  }

  if (stats.command) commands.push(stats.command.toJSON());
  if (Array.isArray(practiceStats.commands)) {
    for (const builder of practiceStats.commands) commands.push(builder.toJSON());
  }
  if (gstats.command) commands.push(gstats.command.toJSON());
  if (client.legacyAddons && typeof client.legacyAddons.getCommands === 'function') {
    for (const builder of client.legacyAddons.getCommands()) commands.push(builder.toJSON());
  }

  commands.push(...features.builders());

  return [...new Map(commands.map(c => [c.name, c])).values()];
}


async function registerSlashCommands(client) {
  if (!process.env.DISCORD_TOKEN || !process.env.CLIENT_ID || !process.env.GUILD_ID) {
    throw new Error('DISCORD_TOKEN, CLIENT_ID, and GUILD_ID must be set in .env');
  }

  const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);
  const commands = buildCommands(client);

  await rest.put(
    Routes.applicationGuildCommands(process.env.CLIENT_ID, process.env.GUILD_ID),
    { body: commands }
  );

  console.log(`✅ Registered ${commands.length} structured slash commands.`);
  console.log(`   Guild menu commands: ${commands.filter(c => /^guild(tree|shop|alchemist)$/.test(c.name)).map(c => '/' + c.name).join(', ') || 'none found'}`);
}


function collectArgs(interaction) {
  const name = interaction.commandName;

  if (name === 'panel' || name === 'giveaway') {
    const action = interaction.options.getSubcommand();
    const args = [action];

    const add = value => {
      if (value !== null && value !== undefined && value !== '') args.push(String(value));
    };

    if (name === 'panel') {
      if (action === 'create') {
        add(interaction.options.getString('name'));
        add(interaction.options.getString('dropdown'));
        add(interaction.options.getString('form'));
        add(interaction.options.getRole('support_role')?.id);
        add(interaction.options.getRole('mention_role')?.id);
      } else if (action === 'delete') {
        add(interaction.options.getString('name'));
      } else if (action === 'dropdownstyle') {
        add(interaction.options.getString('action'));
        add(interaction.options.getString('name'));
        add(interaction.options.getString('description'));
        add(interaction.options.getString('emoji'));
        add(interaction.options.getChannel('category')?.id);
      } else if (action === 'form') {
        add(interaction.options.getString('action'));
        for (let i = 1; i <= 5; i++) add(interaction.options.getString(`question${i}`));
      } else {
        add(interaction.options.getString('action'));
        add(interaction.options.getString('target_id'));
      }
    } else {
      if (action === 'start') {
        add(interaction.options.getString('duration'));
        add(interaction.options.getInteger('winners'));
        add(interaction.options.getString('prize'));
      } else if (action === 'prizechange') {
        add(interaction.options.getString('message_id'));
        add(interaction.options.getString('prize'));
      } else if (action === 'winnerchange') {
        add(interaction.options.getString('message_id'));
        add(interaction.options.getString('target_id'));
      } else {
        add(interaction.options.getString('message_id') || interaction.options.getString('target_id'));
      }
    }

    return args;
  }

  const args = [];
  const u = interaction.options.getUser('user');
  const ch = interaction.options.getChannel('channel');
  const r = interaction.options.getRole('role');
  const s = interaction.options.getString('time') ?? interaction.options.getString('duration') ?? interaction.options.getString('reason') ?? interaction.options.getString('user_id') ?? interaction.options.getString('action') ?? interaction.options.getString('text');

  if (u) args.push(u.id);

  if (name === 'ban') {
    const time = interaction.options.getString('time');
    const reason = interaction.options.getString('reason');
    if (time) args.push(time);
    if (reason) args.push(reason);
  } else if (name === 'kick' || name === 'to') {
    const value = interaction.options.getString(name === 'to' ? 'duration' : 'reason');
    const reason = name === 'to' ? interaction.options.getString('reason') : null;
    if (value) args.push(value);
    if (reason) args.push(reason);
  } else if (name === 'purge') {
    args.push(interaction.options.getInteger('amount'));
  } else if (name === 'say') {
    args.push(interaction.options.getString('message'));
    if (ch) args.push(ch.id);
  } else if (name === 'embed') {
    args.push(interaction.options.getString('title'));
    args.push(interaction.options.getString('description'));
    args.push(interaction.options.getString('color') || '#7A8599');
    if (ch) args.push(ch.id);
  } else if (name === 'unban') {
    args.push(interaction.options.getString('user_id'));
  } else if (name === 'oprole') {
    args.push(interaction.options.getString('action'));
    if (r) args.push(r.id);
  } else if (ch) {
    args.push(ch.id);
  } else if (s && !['ban', 'kick', 'to'].includes(name)) {
    args.push(s);
  }

  return args.filter(v => v !== null && v !== undefined && v !== '');
}


async function handleSlash(client, interaction) {
  if (!interaction.isChatInputCommand()) return;

  // Minecraft guild commands handled directly by guildcommands.js
  const guildHandledCommands = [
    'guildinfo',
    'guildonline',
    'transactionhistory',
    'guildcontribution',
    'guildaccept',
    'guildremove'
  ];

  if (guildHandledCommands.includes(interaction.commandName)) {
    try {
      await guildcommands.handleGuildCommand(
        interaction,
        client.guildCommandContext
      );
    } catch (error) {
      console.error(`Guild slash /${interaction.commandName}:`, error);

      try {
        if (interaction.deferred) {
          await interaction.editReply(
            `❌ ${error.message || 'Guild command failed.'}`
          );
        } else if (interaction.replied) {
          await interaction.followUp({
            content: `❌ ${error.message || 'Guild command failed.'}`,
            ephemeral: true
          });
        } else {
          await interaction.reply({
            content: `❌ ${error.message || 'Guild command failed.'}`,
            ephemeral: true
          });
        }
      } catch (replyError) {
        console.error('Could not send guild slash error:', replyError);
      }
    }

    return;
  }

  const command = client.commands.get(interaction.commandName);
  if (!command) return;

  const args = collectArgs(interaction);
  const mentionedUser = interaction.options.getUser('user');
  const mentionedChannel = interaction.options.getChannel('channel');
  const rawContent = `!${interaction.commandName} ${args.join(' ')}`.trim();

  let firstReply = true;

  const giveawayOptions = interaction.commandName === 'giveaway' && interaction.options.getSubcommand(false) === 'start' ? {
    requiredLevel: interaction.options.getInteger('required_level'),
    requiredInvites: interaction.options.getInteger('required_invites'),
    bypassRoleId: interaction.options.getRole('bypass_role')?.id || null,
    bonusRoleId: interaction.options.getRole('bonus_role')?.id || null,
    bonusEntries: interaction.options.getInteger('bonus_entries') || 0,
  } : null;

  const message = {
    author: interaction.user,
    member: interaction.member,
    guild: interaction.guild,
    channel: interaction.channel,
    channelId: interaction.channelId,
    client,
    interaction,
    delete: async () => null,
    content: rawContent,
    giveawayOptions,

    mentions: {
      users: {
        first: () => mentionedUser,
        cache: new Collection(mentionedUser ? [[mentionedUser.id, mentionedUser]] : [])
      },
      channels: {
        first: () => mentionedChannel,
        cache: new Collection(mentionedChannel ? [[mentionedChannel.id, mentionedChannel]] : [])
      }
    },

    reply: async payload => {
      if (typeof payload === 'string') payload = { content: payload };

      if (firstReply && interaction.deferred) {
        firstReply = false;
        return interaction.editReply(payload);
      }

      if (firstReply && !interaction.replied) {
        firstReply = false;
        return interaction.reply(payload);
      }

      return interaction.followUp(payload);
    }
  };

  try {
    // Acknowledge immediately
    await interaction.deferReply({
      flags: 64
    });

    await command.execute(message, args);

    if (firstReply && interaction.deferred) {
      await interaction.editReply('✅ Command executed.');
    }

  } catch (error) {
    console.error(`Slash /${interaction.commandName}:`, error);

    try {
      if (interaction.deferred) {
        await interaction.editReply(
          '❌ Command failed. Check the bot console for details.'
        );
      } else if (interaction.replied) {
        await interaction.followUp({
          content: '❌ Command failed. Check the bot console for details.',
          flags: 64
        });
      } else {
        await interaction.reply({
          content: '❌ Command failed. Check the bot console for details.',
          flags: 64
        });
      }
    } catch (replyError) {
      console.error('Could not send slash error:', replyError);
    }
  }
}

module.exports = { registerSlashCommands, handleSlash, buildCommands };
