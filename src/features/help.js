'use strict';
const { SlashCommandBuilder, ActionRowBuilder, StringSelectMenuBuilder } = require('discord.js');
const { embed, say } = require('../utils/ui');

let ids = null;
async function commandIds(guild) {
  if (!ids) {
    const fetched = await guild.commands.fetch().catch(() => null);
    if (fetched?.size) ids = new Map(fetched.map(c => [c.name, c.id]));
  }
  return ids || new Map();
}

// Built from the commands that are actually registered, filtered to what this member may use.
function catalog(client, member) {
  const access = require('./access');
  const groups = new Map();
  for (const command of access.allCommands(client)) {
    const subs = (command.options || []).filter(o => o.type === 1);
    for (const sub of subs.length ? subs : [null]) {
      const full = sub ? `${command.name} ${sub.name}` : command.name;
      if (!access.canUse(member, command.name, sub?.name)) continue;
      const category = access.category(command.name);
      if (!groups.has(category)) groups.set(category, []);
      groups.get(category).push({ name: command.name, full, description: sub?.description || command.description });
    }
  }
  return groups;
}

async function render(client, interaction, selected) {
  const groups = catalog(client, interaction.member);
  if (!groups.size) return { content: 'There are no commands you can use here.', components: [] };
  const names = [...groups.keys()].sort();
  const active = groups.has(selected) ? selected : names[0];
  const map = await commandIds(interaction.guild);
  const lines = groups.get(active).map(c => `${map.has(c.name) ? `</${c.full}:${map.get(c.name)}>` : `\`/${c.full}\``} — ${c.description}`);
  let body = '';
  for (const line of lines) { if (body.length + line.length > 3900) break; body += `${line}\n`; }
  const menu = new StringSelectMenuBuilder().setCustomId(`ob:help:${interaction.user.id}`).setPlaceholder('Pick a category')
    .addOptions(names.map(n => ({ label: `${n} (${groups.get(n).length})`, value: n, default: n === active })));
  return { embeds: [embed(`Help: ${active}`, body)], components: [new ActionRowBuilder().addComponents(menu)] };
}

async function help(interaction, client) {
  await interaction.deferReply({ flags: 64 });
  return interaction.editReply(await render(client, interaction));
}

async function menu(client, interaction) {
  if (!interaction.customId.endsWith(`:${interaction.user.id}`)) return say(interaction, 'Run `/help` to get your own menu.');
  await interaction.deferUpdate();
  return interaction.editReply(await render(client, interaction, interaction.values[0]));
}

module.exports = {
  menu, catalog,
  commands: [{ category: 'General', data: new SlashCommandBuilder().setName('help').setDescription('List the commands you can use'), execute: help }]
};
