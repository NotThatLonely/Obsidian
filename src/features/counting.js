'use strict';
// Counting channel: count up one number at a time. The same person cannot count twice in a row.
const { SlashCommandBuilder } = require('discord.js');
const { store } = require('../utils/store');
const { cfg, embed, say, isStaff } = require('../utils/ui');

const db = () => store('counting');
let queue = Promise.resolve();

const state = () => {
  const d = db().data;
  if (typeof d.count !== 'number') Object.assign(d, { count: 0, lastUserId: null, record: 0, totals: {} });
  return d;
};

function notice(message, text) {
  return message.channel.send({ content: `${message.author}, ${text}`, allowedMentions: { users: [message.author.id] } })
    .then(m => setTimeout(() => m.delete().catch(() => {}), 6000).unref()).catch(() => {});
}

async function handle(message) {
  const c = cfg().counting;
  if (!c?.enabled || !c.channelId || message.channelId !== c.channelId) return false;
  const text = message.content.trim();
  if (!/^\d{1,15}$/.test(text)) return true; // chat that is not a number is left alone
  const run = queue.then(async () => {
    const s = state();
    const n = Number(text);
    if (message.author.id === s.lastUserId) {
      await message.delete().catch(() => {});
      return notice(message, `you cannot count twice in a row. Next number is **${s.count + 1}**.`);
    }
    if (n !== s.count + 1) {
      if (c.resetOnMistake) {
        const had = s.count;
        Object.assign(s, { count: 0, lastUserId: null });
        db().save();
        await message.react('❌').catch(() => {});
        return message.channel.send({ content: `${message.author} ruined it at **${had}**. Start again from **1**.`, allowedMentions: { users: [message.author.id] } }).catch(() => {});
      }
      await message.delete().catch(() => {});
      return notice(message, `wrong number. Next number is **${s.count + 1}**.`);
    }
    s.count = n; s.lastUserId = message.author.id;
    s.record = Math.max(s.record, n);
    s.totals[message.author.id] = (s.totals[message.author.id] || 0) + 1;
    db().save();
    await message.react(n === s.record && n % 100 === 0 ? '🎉' : '✅').catch(() => {});
  }).catch(error => console.warn(`[Counting] ${error.message}`));
  queue = run;
  await run;
  return true;
}

async function counting(interaction) {
  const s = state();
  const sub = interaction.options.getSubcommand();
  if (sub === 'reset') {
    if (!isStaff(interaction.member)) return say(interaction, '❌ Only staff can reset the count.');
    Object.assign(s, { count: 0, lastUserId: null });
    db().save();
    return say(interaction, '✅ Count reset to 0.');
  }
  const top = Object.entries(s.totals).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, n], i) => `${i + 1}. <@${id}> · ${n}`);
  const c = cfg().counting;
  return interaction.reply({ embeds: [embed('Counting', [
    `**Current number:** ${s.count}`, `**Next:** ${s.count + 1}`, `**Record:** ${s.record}`,
    c.channelId ? `**Channel:** <#${c.channelId}>` : '_No counting channel set._',
    top.length ? `\n**Top counters**\n${top.join('\n')}` : ''
  ].join('\n'))], allowedMentions: { parse: [] } });
}

module.exports = {
  handle,
  commands: [{
    category: 'Fun',
    data: new SlashCommandBuilder().setName('counting').setDescription('Counting game status')
      .addSubcommand(s => s.setName('status').setDescription('Show the current number and top counters'))
      .addSubcommand(s => s.setName('reset').setDescription('Staff: reset the count to 0')),
    execute: counting
  }]
};
