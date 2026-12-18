const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle
} = require('discord.js');


// ======================================================
// CONFIG
// ======================================================

const COLORS = {
  success: 0x57F287,
  danger: 0xED4245,
  info: 0x7A8599,
  gold: 0xFEE75C,
  purple: 0x9B59B6,
  cyan: 0x00B0F4
};


// ======================================================
// HELPERS
// ======================================================

const format = value =>
  Number(value || 0).toLocaleString('en-US');


function avatarURL(username) {
  return `https://mc-heads.net/avatar/${encodeURIComponent(username)}/128`;
}


// ======================================================
// GUILD COMMAND PERMISSIONS
// ======================================================
//
// IMPORTANT:
//
// PUBLIC COMMANDS:
// /guildonline
// /guildinfo
// /transactionhistory
// /guildcontribution
//
// These DO NOT require any role.
//
// STAFF COMMANDS:
// /guildaccept
// /guildremove
//
// These REQUIRE GUILD_COMMAND_ROLE_ID.
//
// ======================================================

function hasGuildCommandRole(interaction) {
  const roleId = process.env.GUILD_COMMAND_ROLE_ID;

  if (!roleId || !interaction.member) {
    return false;
  }

  return interaction.member.roles.cache.has(roleId);
}


function getMemberRole(interaction) {
  const roleId = process.env.GUILD_MEMBER_ROLE_ID;

  if (!roleId || !interaction.guild) {
    return null;
  }

  return interaction.guild.roles.cache.get(roleId);
}


// ======================================================
// EMBED BUILDER
// ======================================================

function makeEmbed({
  title,
  description,
  color = COLORS.info,
  interaction,
  author = 'Guild',
  thumbnail = null
}) {

  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(title)
    .setDescription(
      description || 'No information available.'
    )
    .setAuthor({
      name: author
    })
    .setTimestamp();

  if (thumbnail) {
    embed.setThumbnail(thumbnail);
  }

  if (interaction?.user) {
    embed.setFooter({
      text: `Requested by ${interaction.user.username}`
    });
  }

  return embed;
}


// ======================================================
// ERROR RESPONSE
// ======================================================

async function replyError(
  interaction,
  message
) {

  const payload = {
    content: `❌ ${message}`,
    ephemeral: false
  };

  if (interaction.deferred) {
    return interaction.editReply(payload);
  }

  if (interaction.replied) {
    return interaction.followUp(payload);
  }

  return interaction.reply(payload);
}


// ======================================================
// GET MINECRAFT BOT
// ======================================================

function getBot(context) {

  const bot = context?.getBot?.();

  if (
    !bot ||
    !bot.entity ||
    !context?.isLoggedIn?.()
  ) {

    throw new Error(
      'Minecraft bot is not connected or logged in.'
    );

  }

  return bot;
}


// ======================================================
// MINECRAFT GUI LOCK
// ======================================================

let minecraftBusy = false;


async function withMinecraftLock(callback) {

  if (minecraftBusy) {

    throw new Error(
      'Another guild operation is currently running. Please try again shortly.'
    );

  }

  minecraftBusy = true;

  try {

    return await callback();

  } finally {

    minecraftBusy = false;

  }
}


// ======================================================
// GUILD LOGGING
// ======================================================

function getLogChannel(client) {

  const id =
    process.env.GUILD_LOG_CHANNEL_ID;

  if (!id) {
    return null;
  }

  return client.channels.cache.get(id);
}


async function sendGuildLog(
  client,
  embed
) {

  const channel =
    getLogChannel(client);

  if (!channel) {

    console.warn(
      '[GuildCommands] GUILD_LOG_CHANNEL_ID is missing or invalid.'
    );

    return false;
  }

  await channel.send({
    embeds: [embed],
    allowedMentions: {
      parse: []
    }
  });

  return true;
}


// ======================================================
// /guildonline
// ======================================================
//
// PUBLIC — NO ROLE REQUIRED
//
// ======================================================

async function guildOnline(
  interaction,
  context
) {

  await interaction.deferReply();

  try {

    const bot =
      getBot(context);

    const result =
      await withMinecraftLock(() =>
        bot.guildExtractor.extractOnline()
      );

    if (!result) {

      throw new Error(
        'Could not retrieve guild members.'
      );

    }

    const onlineMembers =
      result.members.filter(
        member => member.online
      );


    const memberLines = onlineMembers.map((member, index) => {
      const server =
        member.server && member.server !== '-'
          ? member.server
          : 'Unknown';

      return `**${index + 1}.** \`${member.username}\` — ${member.role || 'Member'} · \`${server}\``;
    });

    const servers = [
      ...new Set(
        onlineMembers
          .map(member => member.server)
          .filter(server => server && server !== '-')
      )
    ];

    const description = [
      '📊 **Statistics**',
      `> **Online:** \`${result.online}\``,
      `> **Total Members:** \`${result.total}\``,
      `> **Activity:** \`${result.total ? Math.round((result.online / result.total) * 100) : 0}%\``,
      `> **Active Servers:** ${servers.length ? servers.map(server => `\`${server}\``).join(' · ') : 'None'}`,
      '',
      '**Online Members**',
      memberLines.length ? memberLines.join('\n') : 'No guild members are currently online.'
    ].join('\n');

    const embed = new EmbedBuilder()
      .setColor(0x36393F)
      .setTitle(`${result.guild || 'Guild'} — Online Members`)
      .setDescription(description.slice(0, 4096));

    await interaction.editReply({
      embeds: [embed]
    });


  } catch (error) {

    console.error(
      '[GuildOnline]',
      error
    );

    await replyError(
      interaction,
      error.message ||
        'Could not retrieve online members.'
    );

  }
}


// ======================================================
// /transactionhistory
// ======================================================
//
// PUBLIC — NO ROLE REQUIRED
//
// ======================================================

async function transactionHistory(
  interaction,
  context
) {

  await interaction.deferReply();

  try {

    const bot =
      getBot(context);

    const history =
      await withMinecraftLock(() =>
        bot.guildHistory.extract()
      );


    if (!history) {

      throw new Error(
        'Could not retrieve transaction history.'
      );

    }


    const transactions =
      history.transactions || [];


    if (!transactions.length) {

      throw new Error(
        'No guild transactions were found.'
      );

    }


    const pages = [];

    for (
      let i = 0;
      i < transactions.length;
      i += 5
    ) {

      pages.push(
        transactions.slice(i, i + 5)
      );

    }


    let pageIndex = 0;


    function makePage() {

      const page =
        pages[pageIndex];


      const lines = page.map(tx => {
        const amount = Number(tx.signedAmount || 0);
        const sign = amount >= 0 ? '+' : '';
        const emoji = amount >= 0 ? '🟢' : '🔴';
        return `${emoji} \`${tx.player}\` — **${tx.action}** · **${sign}${format(amount)} Coins**\n> 🕒 ${tx.timestamp || 'Unknown date'}`;
      });

      const description = [
        '📊 **Statistics**',
        `> **Total Transactions:** \`${transactions.length}\``,
        `> **Page:** \`${pageIndex + 1}/${pages.length}\``,
        '',
        '**Transactions**',
        lines.join('\n')
      ].join('\n');

      const embed = new EmbedBuilder()
        .setColor(0x36393F)
        .setTitle('Guild Transaction History')
        .setDescription(description.slice(0, 4096));

      return embed;
    }


    function makeRow() {

      return new ActionRowBuilder()
        .addComponents(

          new ButtonBuilder()
            .setCustomId(
              'guildhistory_prev'
            )
            .setLabel('Previous')
            .setEmoji('◀️')
            .setStyle(
              ButtonStyle.Secondary
            )
            .setDisabled(
              pageIndex === 0
            ),

          new ButtonBuilder()
            .setCustomId(
              'guildhistory_next'
            )
            .setLabel('Next')
            .setEmoji('▶️')
            .setStyle(
              ButtonStyle.Primary
            )
            .setDisabled(
              pageIndex ===
              pages.length - 1
            )

        );

    }


    const message =
      await interaction.editReply({

        embeds: [
          makePage()
        ],

        components:
          pages.length > 1
            ? [makeRow()]
            : []

      });


    if (pages.length <= 1) {
      return;
    }


    const collector =
      message.createMessageComponentCollector({
        time: 120000
      });


    collector.on(
      'collect',
      async button => {

        try {

          if (
            button.user.id !==
            interaction.user.id
          ) {

            return button.reply({

              content:
                '❌ This transaction history belongs to another user.',

              ephemeral: true

            });

          }


          if (
            button.customId ===
            'guildhistory_prev'
          ) {

            pageIndex--;

          } else {

            pageIndex++;

          }


          await button.update({

            embeds: [
              makePage()
            ],

            components: [
              makeRow()
            ]

          });


        } catch (error) {

          console.error(
            '[TransactionHistory Button]',
            error
          );

        }

      }
    );


    collector.on(
      'end',
      () => {

        interaction.editReply({
          components: []
        }).catch(() => {});

      }
    );


  } catch (error) {

    console.error(
      '[TransactionHistory]',
      error
    );

    await replyError(
      interaction,
      error.message ||
        'Could not retrieve transaction history.'
    );

  }
}
// ======================================================
// /guildinfo
// ======================================================
//
// PUBLIC — NO ROLE REQUIRED
//
// ======================================================

async function guildInfo(
  interaction,
  context
) {

  await interaction.deferReply();

  try {

    const bot =
      getBot(context);


    const info =
      await withMinecraftLock(() =>
        bot.guildInfo.extract()
      );


    if (!info) {

      throw new Error(
        'Could not retrieve guild information.'
      );

    }


    const currentXP =
      Number(
        info.experience?.current || 0
      );


    const requiredXP =
      Number(
        info.experience?.required || 0
      );


    const currentCoins =
      Number(
        info.guildCoins?.current || 0
      );


    const maximumCoins =
      Number(
        info.guildCoins?.maximum || 0
      );


    const xpPercent =
      requiredXP > 0
        ? Math.min(
            100,
            Math.round(
              (currentXP / requiredXP) * 100
            )
          )
        : 0;


    const coinPercent =
      maximumCoins > 0
        ? Math.min(
            100,
            Math.round(
              (currentCoins / maximumCoins) * 100
            )
          )
        : 0;


    const description = [
      `**${info.name || 'Guild'}**`,
      info.description || '',
      '',
      '📊 **Statistics**',
      `> **Leader:** \`${info.leader || 'Unknown'}\``,
      `> **Level:** \`${info.level ?? 'Unknown'}\``,
      `> **Created:** \`${info.creationDate || 'Unknown'}\``,
      `> **Guild Points:** \`${format(info.guildPoints)}\``,
      '',
      '✨ **Experience**',
      `> \`${format(currentXP)} / ${format(requiredXP)} XP\` — **${xpPercent}%**`,
      '',
      '💰 **Guild Bank**',
      `> \`${format(currentCoins)} / ${format(maximumCoins)} Coins\` — **${coinPercent}%**`
    ].filter(Boolean).join('\n');

    const embed = new EmbedBuilder()
      .setColor(0x36393F)
      .setTitle('Guild Information')
      .setDescription(description.slice(0, 4096));

    await interaction.editReply({
      embeds: [embed]
    });


  } catch (error) {

    console.error(
      '[GuildInfo]',
      error
    );

    await replyError(
      interaction,
      error.message ||
        'Could not retrieve guild information.'
    );

  }
}


// ======================================================
// /guildcontribution
// ======================================================
//
// PUBLIC — NO ROLE REQUIRED
//
// ======================================================

async function guildContribution(
  interaction,
  context
) {

  await interaction.deferReply();

  try {

    const bot =
      getBot(context);


    const mode =
      interaction.options.getString(
        'mode'
      ) || 'Total';


    const data =
      await withMinecraftLock(() =>
        bot.guildContribution.scanEverything(bot)
      );


    const result =
      data?.[mode];


    if (!result?.pages?.length) {

      throw new Error(
        `No ${mode} contribution data found.`
      );

    }


    let pageIndex = 0;


    function makePage() {
      const page = result.pages[pageIndex];
      let rank = 1;
      for (let i = 0; i < pageIndex; i++) rank += result.pages[i].players.length;

      const lines = page.players.map(player => {
        const currentRank = rank++;
        return `**${currentRank}.** \`${player.username}\` - **${format(player.experience)} XP**`;
      });

      const totalContributed = (result.players || result.allPlayers || [])
        .reduce((sum, player) => sum + Number(player.experience || 0), 0);
      const totalPlayers = Number(result.totalPlayers || (result.players || []).length || 0);
      const contributorText = lines.length ? lines.join('\n') : 'No contributors found on this page.';
      const description = [
        '\ud83d\udcca **Statistics**',
        `> **Interval:** \`${mode}\``,
        `> **Total Contributed:** \`${format(totalContributed)} XP\``,
        `> **Users Found:** \`${totalPlayers}\``,
        `> **Page:** \`${pageIndex + 1}/${result.pages.length}\``,
        '',
        '**Contributors:**',
        contributorText
      ].join('\n');

      return new EmbedBuilder()
        .setColor(0x36393F)
        .setTitle(`Guild Contributions — ${mode}`)
        .setDescription(description.slice(0, 4096));
    }

    function makeRow() {

      return new ActionRowBuilder()
        .addComponents(

          new ButtonBuilder()
            .setCustomId(
              'guildcontrib_prev'
            )
            .setLabel('Previous')
            .setEmoji('◀️')
            .setStyle(
              ButtonStyle.Secondary
            )
            .setDisabled(
              pageIndex === 0
            ),

          new ButtonBuilder()
            .setCustomId(
              'guildcontrib_next'
            )
            .setLabel('Next')
            .setEmoji('▶️')
            .setStyle(
              ButtonStyle.Primary
            )
            .setDisabled(
              pageIndex ===
              result.pages.length - 1
            )

        );

    }


    const message =
      await interaction.editReply({

        embeds: [
          makePage()
        ],

        components:
          result.pages.length > 1
            ? [makeRow()]
            : []

      });


    if (
      result.pages.length <= 1
    ) {

      return;

    }


    const collector =
      message.createMessageComponentCollector({
        time: 120000
      });


    collector.on(
      'collect',
      async button => {

        try {

          if (
            button.user.id !==
            interaction.user.id
          ) {

            return button.reply({

              content:
                '❌ These contribution pages belong to another user.',

              ephemeral: true

            });

          }


          if (
            button.customId ===
            'guildcontrib_next'
          ) {

            pageIndex++;

          } else {

            pageIndex--;

          }


          await button.update({

            embeds: [
              makePage()
            ],

            components: [
              makeRow()
            ]

          });


        } catch (error) {

          console.error(
            '[GuildContribution Button]',
            error
          );

        }

      }
    );


    collector.on(
      'end',
      () => {

        interaction.editReply({
          components: []
        }).catch(() => {});

      }
    );


  } catch (error) {

    console.error(
      '[GuildContribution]',
      error
    );

    await replyError(
      interaction,
      error.message ||
        'Could not retrieve guild contribution data.'
    );

  }
}
// ======================================================
// /guildaccept
// ======================================================
//
// STAFF ONLY
// Requires GUILD_COMMAND_ROLE_ID
//
// ======================================================

async function guildAccept(
  interaction
) {

  // Acknowledge immediately.
  await interaction.deferReply();


  // --------------------------------------------------
  // Permission
  // --------------------------------------------------

  if (
    !hasGuildCommandRole(interaction)
  ) {

    return replyError(
      interaction,
      'You do not have permission to use this guild command.'
    );

  }


  // --------------------------------------------------
  // Options
  // --------------------------------------------------

  const member =
    interaction.options.getMember(
      'member'
    );


  const ign =
    interaction.options
      .getString('ign')
      ?.trim();


  if (
    !member ||
    !ign ||
    !/^[A-Za-z0-9_]{1,16}$/.test(ign)
  ) {

    return replyError(
      interaction,
      'Select a valid Discord member and Minecraft IGN.'
    );

  }


  // --------------------------------------------------
  if (require('../features/guildban').find(ign)) {
    return replyError(interaction, `${ign} is guild-banned. Use /guild unban first.`);
  }

  const guildName = await require('../utils/pika').getGuildName();


  // Guild member role
  // --------------------------------------------------

  const role =
    getMemberRole(interaction);


  if (!role) {

    return replyError(
      interaction,
      'GUILD_MEMBER_ROLE_ID is missing or the configured Guild role was not found.'
    );

  }


  try {

    // Add Discord guild role.
    await member.roles.add(role);


    // Set Minecraft IGN as Discord nickname.
    await member.setNickname(ign);


    // ------------------------------------------------
    // Success embed
    // ------------------------------------------------

    const embed =
      makeEmbed({

        title:
          '🎉 Guild Member Accepted!',

        description:
          `Welcome **${member.user.username}** to **${guildName}**!\n\n` +
          `Your Discord account has been linked to the Minecraft IGN **${ign}**.`,

        color:
          COLORS.success,

        interaction,

        author:
          'GUILD • MEMBER ACCEPTED',

        thumbnail:
          avatarURL(ign)

      });


    embed.addFields(

      {
        name: '👤 Discord Member',
        value:
          `${member}`,
        inline: true
      },

      {
        name: '⛏ Minecraft IGN',
        value:
          `**${ign}**`,
        inline: true
      },

      {
        name: '★ Guild Role',
        value:
          `${role}`,
        inline: true
      },

      {
        name: '🛠 Accepted By',
        value:
          `${interaction.user}`,
        inline: true
      }

    );


    embed.addFields({

      name: '✅ Status',

      value:
        'Guild role added and Discord nickname updated.',

      inline: false

    });


    // Audit log.
    await sendGuildLog(
      interaction.client,
      embed
    );


    // Public response.
    await interaction.editReply({

      content: '',

      embeds: [
        embed
      ]

    });


  } catch (error) {

    console.error(
      '[GuildAccept]',
      error
    );


    await replyError(
      interaction,
      `Could not accept the member: ${error.message}`
    );

  }
}


// ======================================================
// /guildremove
// ======================================================
//
// STAFF ONLY
// Requires GUILD_COMMAND_ROLE_ID
//
// ======================================================

async function guildRemove(
  interaction
) {

  // Acknowledge immediately.
  await interaction.deferReply();


  // --------------------------------------------------
  // Permission
  // --------------------------------------------------

  if (
    !hasGuildCommandRole(interaction)
  ) {

    return replyError(
      interaction,
      'You do not have permission to use this guild command.'
    );

  }


  // --------------------------------------------------
  // Options
  // --------------------------------------------------

  const username =
    interaction.options
      .getString('username')
      ?.trim();


  const reason =
    interaction.options
      .getString('reason') ||
    'No reason provided';


  const member =
    interaction.options.getMember(
      'member'
    );


  if (
    !username ||
    !/^[A-Za-z0-9_]{1,16}$/.test(username)
  ) {

    return replyError(
      interaction,
      'Enter a valid Minecraft username.'
    );

  }


  // --------------------------------------------------
  const guildName = await require('../utils/pika').getGuildName();


  // Guild member role
  // --------------------------------------------------

  const role =
    getMemberRole(interaction);


  if (!role) {

    return replyError(
      interaction,
      'GUILD_MEMBER_ROLE_ID is missing or the configured Guild role was not found.'
    );

  }


  try {

    // Remove Discord guild role only.
    //
    // IMPORTANT:
    // This does NOT execute /g kick.
    //

    if (
      member &&
      member.roles.cache.has(role.id)
    ) {

      await member.roles.remove(role);

    }


    // Reset Discord nickname.
    if (member) {

      await member
        .setNickname(null)
        .catch(() => {});

    }


    // ------------------------------------------------
    // Success embed
    // ------------------------------------------------

    const embed =
      makeEmbed({

        title:
          '🚫 Guild Member Removed',

        description:
          `**${username}** has been removed from **${guildName}**.`,

        color:
          COLORS.danger,

        interaction,

        author:
          'GUILD • MEMBER REMOVED',

        thumbnail:
          avatarURL(username)

      });


    embed.addFields(

      {
        name: '⛏ Minecraft IGN',
        value:
          `**${username}**`,
        inline: true
      },

      {
        name: '👤 Discord Member',
        value:
          member
            ? `${member}`
            : 'Not selected',
        inline: true
      },

      {
        name: '★ Guild Role',
        value:
          `${role}`,
        inline: true
      },

      {
        name: '🛠 Removed By',
        value:
          `${interaction.user}`,
        inline: true
      },

      {
        name: '📝 Reason',
        value:
          reason,
        inline: false
      }

    );


    embed.addFields({

      name: '✅ Status',

      value:
        'Guild role removed and Discord nickname reset.',

      inline: false

    });


    // Audit log.
    await sendGuildLog(
      interaction.client,
      embed
    );


    // Public response.
    await interaction.editReply({

      content: '',

      embeds: [
        embed
      ]

    });


  } catch (error) {

    console.error(
      '[GuildRemove]',
      error
    );


    await replyError(
      interaction,
      `Could not remove the member: ${error.message}`
    );

  }
}


// ======================================================
// MAIN DISPATCHER
// ======================================================

async function handleGuildCommand(
  interaction,
  context
) {

  if (
    !interaction.isChatInputCommand()
  ) {

    return false;

  }


  switch (
    interaction.commandName
  ) {


    // ==================================================
    // PUBLIC GUILD COMMANDS
    // ==================================================

    case 'guildonline':

      await guildOnline(
        interaction,
        context
      );

      return true;


    case 'transactionhistory':

      await transactionHistory(
        interaction,
        context
      );

      return true;


    case 'guildinfo':

      await guildInfo(
        interaction,
        context
      );

      return true;


    case 'guildcontribution':

      await guildContribution(
        interaction,
        context
      );

      return true;


    // ==================================================
    // STAFF GUILD COMMANDS
    // ==================================================

    case 'guildaccept':

      await guildAccept(
        interaction
      );

      return true;


    case 'guildremove':

      await guildRemove(
        interaction
      );

      return true;


    // ==================================================
    // NOT A GUILD COMMAND
    // ==================================================

    default:

      return false;

  }
}


// ======================================================
// EXPORT
// ======================================================

module.exports = {
  handleGuildCommand
};