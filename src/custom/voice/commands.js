'use strict';
// /music and /tts slash commands. Slash only, no prefix commands.
const { SlashCommandBuilder, ActionRowBuilder, StringSelectMenuBuilder, PermissionFlagsBits: P } = require('discord.js');
const { embed, say, isStaff } = require('../../utils/ui');
const settings = require('./settings'); const sources = require('./sources'); const tts = require('./tts');
const { forGuild, get: getPlayer, watch } = require('./player'); const { fmtTime, md, clip } = require('./util');

const isDJ = m => { const id = settings.get().djRoleId; return !id || m.permissions.has(P.ManageGuild) || isStaff(m) || m.roles.cache.has(id); };
const fail = (i, text) => say(i, `❌ ${text}`);

// Checks the member is in a voice channel the bot may use, and returns the guild player.
function context(interaction, { join = false } = {}) {
  const vc = interaction.member.voice?.channel;
  if (!vc) throw new Error('Join a voice channel first.');
  const p = join ? forGuild(interaction.guild) : getPlayer(interaction.guild.id);
  if (p?.channelId && p.channelId !== vc.id && (p.current || p.queue.length)) throw new Error('I am already playing in another voice channel.');
  if (join) {
    const me = interaction.guild.members.me;
    if (!vc.permissionsFor(me).has([P.Connect, P.Speak])) throw new Error('I need permission to connect and speak in that voice channel.');
    if (vc.full && !vc.members.has(me.id)) throw new Error('That voice channel is full.');
    p.textChannel = interaction.channel;
  }
  return { vc, p };
}
const needPlayer = p => { if (!p) throw new Error('Nothing is playing.'); return p; };
const needDJ = interaction => { if (!isDJ(interaction.member)) throw new Error('Only DJs can do that.'); };

function trackLine(t, i) { return `**${i}.** ${t.url && t.kind !== 'tts' ? `[${md(clip(t.title, 60))}](${t.url})` : md(clip(t.title, 60))} \`${fmtTime(t.duration)}\` <@${t.by}>`; }
function added(tracks) {
  const t = tracks[0];
  return embed('Added to the queue', tracks.length > 1 ? `**${tracks.length} tracks** added, starting with ${md(clip(t.title, 80))}.` : `${t.url ? `[${md(clip(t.title, 100))}](${t.url})` : md(t.title)}\n> **Length:** \`${fmtTime(t.duration)}\``);
}
async function enqueue(interaction, tracks) {
  const cfg = settings.get(); const { p } = context(interaction, { join: true });
  const maxSec = cfg.maxMinutes * 60;
  tracks = tracks.filter(t => !maxSec || !t.duration || t.duration <= maxSec);
  if (!tracks.length) throw new Error(`Tracks longer than ${cfg.maxMinutes} minutes are not allowed.`);
  const room = cfg.maxQueue - p.queue.length; if (room <= 0) throw new Error('The queue is full.');
  tracks = tracks.slice(0, room);
  await p.join(interaction.member.voice.channel);
  const wasIdle = !p.current;
  p.add(tracks);
  return interaction.editReply({ embeds: wasIdle && tracks.length === 1 ? [embed('Loading', `Starting **${md(clip(tracks[0].title, 100))}**…`)] : [added(tracks)] });
}

const actions = {
  async play(i) { await i.deferReply(); context(i, { join: true }); return enqueue(i, await sources.resolve(i.options.getString('query'), i.user.id)); },
  async search(i) {
    await i.deferReply(); context(i, { join: true });
    const found = await sources.search(i.options.getString('query'), i.user.id, 5);
    const menu = new StringSelectMenuBuilder().setCustomId('ob:ack:music-search').setPlaceholder('Pick a track')
      .addOptions(found.map((t, k) => ({ label: clip(t.title, 100), description: clip(`${t.author} · ${fmtTime(t.duration)}`, 100), value: String(k) })));
    const msg = await i.editReply({ embeds: [embed('Search results', found.map((t, k) => trackLine(t, k + 1)).join('\n'))], components: [new ActionRowBuilder().addComponents(menu)] });
    const pick = await msg.awaitMessageComponent({ filter: x => x.user.id === i.user.id, time: 30_000 }).catch(() => null);
    if (!pick) return i.editReply({ content: '⌛ No pick made.', embeds: [], components: [] });
    await pick.update({ components: [] });
    return enqueue(i, [found[Number(pick.values[0])]]);
  },
  async pause(i) { const p = needPlayer(context(i).p); needDJ(i); p.pause(); return say(i, '⏸ Paused.'); },
  async resume(i) { const p = needPlayer(context(i).p); needDJ(i); p.resume(); return say(i, '▶ Resumed.'); },
  async skip(i) {
    const { vc, p } = context(i); needPlayer(p); if (!p.current) throw new Error('Nothing is playing.');
    if (isDJ(i.member)) { p.skip(); return say(i, '⏭ Skipped.'); }
    p.votes.add(i.user.id);
    const listeners = vc.members.filter(m => !m.user.bot).size; const need = Math.ceil(listeners * settings.get().skipRatio);
    if (p.votes.size >= need) { p.skip(); return say(i, '⏭ Vote passed, skipped.'); }
    return say(i, `🗳 Skip vote added: ${p.votes.size}/${need}.`);
  },
  async stop(i) { const p = needPlayer(context(i).p); needDJ(i); p.stop(); p.destroy(); return say(i, '⏹ Stopped and left the channel.'); },
  async leave(i) { const p = needPlayer(context(i).p); needDJ(i); p.destroy(); return say(i, '👋 Left the channel.'); },
  async queue(i) {
    const p = getPlayer(i.guild.id); if (!p || (!p.current && !p.queue.length)) return say(i, 'The queue is empty.');
    const per = 10; const pages = Math.max(1, Math.ceil(p.queue.length / per)); const page = Math.min(Math.max(1, i.options.getInteger('page') || 1), pages);
    const lines = p.queue.slice((page - 1) * per, page * per).map((t, k) => trackLine(t, (page - 1) * per + k + 1));
    const total = p.queue.reduce((s, t) => s + (t.duration || 0), 0);
    return i.reply({ embeds: [embed('Queue', `${p.current ? `**Now:** ${md(clip(p.current.title, 80))}\n\n` : ''}${lines.join('\n') || 'Nothing waiting.'}\n\n> **Tracks:** \`${p.queue.length}\` · **Length:** \`${fmtTime(total)}\` · **Page:** \`${page}/${pages}\``)] });
  },
  async nowplaying(i) {
    const p = getPlayer(i.guild.id); if (!p?.current) return say(i, 'Nothing is playing.');
    const t = p.current; const e = p.nowEmbed();
    if (t.duration) { const at = Math.min(p.position(), t.duration); const n = Math.round(at / t.duration * 20); e.addFields({ name: 'Progress', value: `\`${'▬'.repeat(n)}●${'▬'.repeat(20 - n)}\`\n${fmtTime(at)} / ${fmtTime(t.duration)}` }); }
    return i.reply({ embeds: [e] });
  },
  async volume(i) { const p = needPlayer(context(i).p); needDJ(i); p.setVolume(i.options.getInteger('level')); return say(i, `🔊 Volume set to ${p.volume}%.`); },
  async loop(i) { const p = needPlayer(context(i).p); needDJ(i); p.loop = i.options.getString('mode'); return say(i, `🔁 Loop: ${p.loop}.`); },
  async shuffle(i) { const p = needPlayer(context(i).p); needDJ(i); p.shuffle(); return say(i, '🔀 Queue shuffled.'); },
  async clear(i) { const p = needPlayer(context(i).p); needDJ(i); p.queue = []; return say(i, '🧹 Queue cleared.'); },
  async remove(i) {
    const p = needPlayer(context(i).p); needDJ(i); const n = i.options.getInteger('position');
    if (n < 1 || n > p.queue.length) throw new Error('There is no track at that position.');
    const [t] = p.queue.splice(n - 1, 1); return say(i, `🗑 Removed **${md(clip(t.title, 80))}**.`);
  }
};

const cooldown = new Map();
const ttsActions = {
  async say(i) {
    const cfg = settings.get(); const text = i.options.getString('text').trim(); const lang = i.options.getString('language') || 'en';
    if (!text) throw new Error('Type some text.');
    if (text.length > cfg.ttsMaxChars) throw new Error(`Keep it under ${cfg.ttsMaxChars} characters.`);
    const wait = (cooldown.get(i.user.id) || 0) + cfg.ttsCooldownSeconds * 1000 - Date.now();
    if (wait > 0) throw new Error(`Wait ${Math.ceil(wait / 1000)}s before the next one.`);
    const { p } = context(i, { join: true }); await i.deferReply({ flags: 64 });
    cooldown.set(i.user.id, Date.now());
    const parts = tts.speak(text, lang);
    await p.join(i.member.voice.channel);
    const tracks = await sources.ttsTracks(parts, `Text to speech (${tts.LANGS[lang]})`, i.user.id);
    // Speech goes in front of the waiting music, after whatever is playing now.
    p.add(tracks, { front: true });
    return i.editReply({ content: `🗣 Queued (${tts.LANGS[lang]}, ${tracks.length} part${tracks.length > 1 ? 's' : ''}).` });
  },
  async stop(i) { const { p } = context(i); needPlayer(p); needDJ(i); p.queue = p.queue.filter(t => t.kind !== 'tts'); if (p.current?.kind === 'tts') p.skip(); return say(i, '🛑 Text to speech cleared.'); }
};

const wrap = table => async interaction => {
  try { return await table[interaction.options.getSubcommand()](interaction); }
  catch (error) { return fail(interaction, error.message); }
};
const sub = (b, name, desc, fn) => b.addSubcommand(s => { s.setName(name).setDescription(desc); fn?.(s); return s; });
const str = (s, name, desc, req = true) => s.addStringOption(o => o.setName(name).setDescription(desc).setRequired(req));

const music = new SlashCommandBuilder().setName('music').setDescription('Play music in your voice channel');
sub(music, 'play', 'Play a SoundCloud, audio or radio link, or search by name', s => str(s, 'query', 'Link or search words'));
sub(music, 'search', 'Search and pick a track', s => str(s, 'query', 'Search words'));
sub(music, 'pause', 'Pause the music'); sub(music, 'resume', 'Resume the music'); sub(music, 'skip', 'Skip the current track (vote unless you are a DJ)');
sub(music, 'stop', 'Stop, clear the queue and leave'); sub(music, 'leave', 'Leave the voice channel');
sub(music, 'queue', 'Show the queue', s => s.addIntegerOption(o => o.setName('page').setDescription('Page').setMinValue(1)));
sub(music, 'nowplaying', 'Show the current track');
sub(music, 'volume', 'Set the volume', s => s.addIntegerOption(o => o.setName('level').setDescription('0 to 150').setMinValue(0).setMaxValue(150).setRequired(true)));
sub(music, 'loop', 'Repeat the track or the queue', s => s.addStringOption(o => o.setName('mode').setDescription('Loop mode').setRequired(true).addChoices({ name: 'Off', value: 'off' }, { name: 'Current track', value: 'track' }, { name: 'Whole queue', value: 'queue' })));
sub(music, 'shuffle', 'Shuffle the queue'); sub(music, 'clear', 'Clear the queue');
sub(music, 'remove', 'Remove a track from the queue', s => s.addIntegerOption(o => o.setName('position').setDescription('Position in the queue').setMinValue(1).setRequired(true)));

const ttsCmd = new SlashCommandBuilder().setName('tts').setDescription('Speak text in your voice channel');
sub(ttsCmd, 'say', 'Speak a message (Google Translate voice)', s => { str(s, 'text', 'What to say'); s.addStringOption(o => o.setName('language').setDescription('Language (default English)').setAutocomplete(true)); });
sub(ttsCmd, 'stop', 'Clear queued speech');

async function autocomplete(interaction) {
  const q = String(interaction.options.getFocused() || '').toLowerCase();
  const list = Object.entries(tts.LANGS).filter(([c, n]) => n.toLowerCase().includes(q) || c.toLowerCase().includes(q)).slice(0, 25).map(([value, name]) => ({ name: `${name} (${value})`, value }));
  await interaction.respond(list).catch(() => {});
}

module.exports = {
  commands: [
    { category: 'Music', data: music, execute: wrap(actions) },
    { category: 'Music', data: ttsCmd, execute: wrap(ttsActions), autocomplete }
  ],
  start(client) { global.__voiceClient = client; require('./lavalink').start(client); watch(client); console.log('[Voice] /music and /tts loaded.'); }
};
