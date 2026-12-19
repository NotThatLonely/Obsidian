'use strict';
// One player per server: queue, loop, volume, skip votes, and leaving when idle or alone.
const { joinVoiceChannel, createAudioPlayer, AudioPlayerStatus, VoiceConnectionStatus, entersState, NoSubscriberBehavior } = require('@discordjs/voice');
const { embed } = require('../../utils/ui');
const settings = require('./settings'); const sources = require('./sources'); const { fmtTime, md, clip } = require('./util');

const players = new Map();
const get = guildId => players.get(guildId);

class GuildPlayer {
  constructor(guild) {
    this.guild = guild; this.queue = []; this.current = null; this.loop = 'off'; this.volume = settings.get().defaultVolume;
    this.votes = new Set(); this.resource = null; this.connection = null; this.channelId = null; this.textChannel = null; this.busy = false; this.skipping = false;
    this.player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Pause } });
    this.player.on(AudioPlayerStatus.Idle, () => this.onEnd());
    this.player.on('error', error => { console.warn(`[Voice] ${guild.id}: ${error.message}`); this.say(`❌ Playback error: ${error.message}`); });
  }
  say(text) { return this.textChannel?.send({ embeds: [embed('Music', text)], allowedMentions: { parse: [] } }).catch(() => {}); }

  async join(voiceChannel) {
    if (this.connection && this.channelId === voiceChannel.id && this.connection.state.status !== VoiceConnectionStatus.Destroyed) return;
    this.connection?.destroy();
    this.connection = joinVoiceChannel({ channelId: voiceChannel.id, guildId: this.guild.id, adapterCreator: this.guild.voiceAdapterCreator, selfDeaf: true });
    this.channelId = voiceChannel.id;
    try { await entersState(this.connection, VoiceConnectionStatus.Ready, 15_000); }
    catch { this.destroy(); throw new Error('Could not join that voice channel. Check that I can connect and speak there.'); }
    this.connection.subscribe(this.player);
    this.connection.on(VoiceConnectionStatus.Disconnected, async () => { // moved or kicked: give it a moment to reconnect, otherwise clean up
      try { await Promise.race([entersState(this.connection, VoiceConnectionStatus.Signalling, 5000), entersState(this.connection, VoiceConnectionStatus.Connecting, 5000)]); }
      catch { this.destroy(); }
    });
  }

  add(tracks, { front = false } = {}) { front ? this.queue.unshift(...tracks) : this.queue.push(...tracks); clearTimeout(this.idleTimer); if (!this.current) this.next(); }

  async next() {
    if (this.busy) return; this.busy = true;
    try {
      while (!this.current) {
        const track = this.queue.shift(); if (!track) { this.startIdleTimer(); return; }
        try {
          this.resource = await sources.toResource(track, this.volume);
          this.current = track; this.startedAt = Date.now(); this.votes.clear();
          this.player.play(this.resource);
          if (track.kind !== 'tts') this.announce(track);
        } catch (error) { this.say(`❌ Skipped **${md(clip(track.title, 80))}**: ${error.message}`); }
      }
    } finally { this.busy = false; }
  }
  announce(t) { this.textChannel?.send({ embeds: [this.nowEmbed(t)], allowedMentions: { parse: [] } }).catch(() => {}); }
  nowEmbed(t = this.current) {
    const e = embed('Now playing', `${t.url && t.kind !== 'tts' ? `[${md(clip(t.title, 100))}](${t.url})` : `**${md(clip(t.title, 100))}**`}${t.author ? `\nby ${md(t.author)}` : ''}\n\n> **Length:** \`${fmtTime(t.duration)}\`\n> **Requested by:** <@${t.by}>\n> **Volume:** \`${this.volume}%\` · **Loop:** \`${this.loop}\``);
    if (t.thumb) e.setThumbnail(t.thumb); return e;
  }
  onEnd() {
    const done = this.current; this.current = null; this.resource = null;
    if (done && done.kind !== 'tts' && !this.skipping) { if (this.loop === 'track') this.queue.unshift(done); else if (this.loop === 'queue') this.queue.push(done); }
    if (done && this.skipping && this.loop === 'queue' && done.kind !== 'tts') this.queue.push(done);
    this.skipping = false; this.next();
  }
  skip() { this.skipping = true; if (!this.current) { this.skipping = false; return false; } this.player.stop(true); return true; }
  pause() { return this.player.pause(true); } resume() { return this.player.unpause(); }
  setVolume(v) { this.volume = v; this.resource?.volume?.setVolume(v / 100); }
  shuffle() { for (let i = this.queue.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [this.queue[i], this.queue[j]] = [this.queue[j], this.queue[i]]; } }
  stop() { this.queue = []; this.loop = 'off'; this.skipping = true; this.player.stop(true); }
  position() { if (!this.current) return 0; return (this.resource?.playbackDuration || 0) / 1000; }
  startIdleTimer() { clearTimeout(this.idleTimer); const s = settings.get().idleLeaveSeconds; if (s > 0) this.idleTimer = setTimeout(() => this.destroy(), s * 1000).unref?.(); }
  destroy() { clearTimeout(this.idleTimer); clearTimeout(this.aloneTimer); try { this.player.stop(true); } catch { /* ignore */ } try { this.connection?.destroy(); } catch { /* ignore */ } players.delete(this.guild.id); }
}
function forGuild(guild) { let p = players.get(guild.id); if (!p) { p = new GuildPlayer(guild); players.set(guild.id, p); } return p; }

// Leave when the bot is alone in its channel for a while.
function watch(client) {
  client.on('voiceStateUpdate', (oldState, newState) => {
    const p = players.get(newState.guild.id); if (!p) return;
    if (newState.id === client.user.id && !newState.channelId) return p.destroy();
    const channel = newState.guild.channels.cache.get(p.channelId); if (!channel) return;
    const humans = channel.members.filter(m => !m.user.bot).size;
    clearTimeout(p.aloneTimer);
    if (!humans) { const s = settings.get().aloneLeaveSeconds; if (s > 0) p.aloneTimer = setTimeout(() => { p.say('👋 Everyone left, so I am leaving too.'); p.destroy(); }, s * 1000); }
  });
}
module.exports = { forGuild, get, watch, GuildPlayer };
