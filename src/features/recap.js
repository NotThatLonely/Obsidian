'use strict';
const { SlashCommandBuilder } = require('discord.js');
const { getRecap } = require('../utils/pika');
const { embed, say } = require('../utils/ui');

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const num = v => Number(v) || 0;

function recapEmbed(game) {
  const winners = new Set((game.winners || []).map(n => String(n).toLowerCase()));
  const users = [...(game.users || [])].sort((a, b) => num(b.stats?.['Final kills']) - num(a.stats?.['Final kills']) || num(b.stats?.Kills) - num(a.stats?.Kills));
  const row = u => {
    const s = u.stats || {};
    return `${String(u.username).slice(0, 16).padEnd(16)} ${[s.Kills, s['Final kills'], s.Deaths, s['Beds destroyed']].map(v => String(num(v)).padStart(3)).join(' ')}`;
  };
  const table = (title, list) => list.length ? `**${title}**\n\`\`\`\n${'Player'.padEnd(16)}   K  FK   D  BB\n${list.map(row).join('\n')}\n\`\`\`` : '';
  const description = [
    table('🏆 Winners', users.filter(u => winners.has(String(u.username).toLowerCase()))),
    table('Others', users.filter(u => !winners.has(String(u.username).toLowerCase())))
  ].filter(Boolean).join('\n');
  const started = Date.parse(game.gameStart);
  const e = embed(`${game.gameType || 'Game'} recap: ${game.mapName || 'Unknown map'}`, description)
    .addFields({ name: 'Duration', value: game.gameDuration || '—', inline: true });
  if (started) e.addFields({ name: 'Played', value: `<t:${Math.floor(started / 1000)}:f>`, inline: true });
  return e;
}

async function recap(interaction) {
  const id = interaction.options.getString('game').match(UUID)?.[0];
  if (!id) return say(interaction, '❌ Paste the game ID, or the link copied from `/recap` in a BedWars lobby.');
  await interaction.deferReply();
  try {
    return await interaction.editReply({ embeds: [recapEmbed(await getRecap(id))] });
  } catch (error) {
    return interaction.editReply(`❌ Could not load that game: ${error.message}`);
  }
}

module.exports = {
  recapEmbed,
  commands: [{ category: 'Statistics', data: new SlashCommandBuilder().setName('recap').setDescription('Show a BedWars game recap')
    .addStringOption(o => o.setName('game').setDescription('Game ID or recap link').setRequired(true)), execute: recap }]
};
