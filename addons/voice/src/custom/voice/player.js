'use strict';
// One player per server: queue, loop, volume, skip votes, and leaving when idle or alone. Audio itself is played by the audio server.
const { embed } = require('../../utils/ui');
const settings = require('./settings'); const { getNode } = require('./lavalink'); const { fmtTime, md, clip } = require('./util');

const players = new Map();
const get = guildId => players.get(guildId);

class GuildPlayer {
  constructor(guild) {
    this.guild = guild; this.node = getNode(guild.client); this.queue = []; this.current = null; this.loop = 'off'; this.volume = settings.get().defaultVolume;
    this.votes = new Set(); this.channelId = null; this.textChannel = null; this.busy = false; this.skipping = false; this.paused = false;
    this.voice = {}; this.pos = 0; this.posAt = 0; this.connected = false; this.voiceSent = null;
    this.node.players.set(guild.id, this);
  }
  say(text) { return this.textChannel?.send({ embeds: [embed('Music', text)], allowedMentions: { parse: [] } }).catch(() => {}); }

  async join(voiceChannel) {
    await this.node.connect();
    if (this.channelId === voiceChannel.id && this.connected) return;
    this.channelId = voiceChannel.id; this.connected = false; this.voice = {};
    this.guild.shard.send({ op: 4, d: { guild_id: this.guild.id, channel_id: voiceChannel.id, self_mute: false, self_deaf: true } });
    const start = Date.now();
    while (!this.connected) {
      if (Date.now() - start > 15_000) { this.destroy(); throw new Error('Could not join that voice channel. Check that I can connect and speak there.'); }
      await new Promise(r => setTimeout(r, 150));
    }
  }
  // Called by the raw gateway listener: passes Discord's voice details to the audio server once all three are known.
  async sendVoice() {
    const v = this.voice; if (!v.token || !v.endpoint || !v.sessionId || !v.channelId) return;
    const key = `${v.token}|${v.endpoint}|${v.sessionId}`; if (key === this.voiceSent) return; this.voiceSent = key;
    await this.node.update(this.guild.id, { voice: { token: v.token, endpoint: v.endpoint, sessionId: v.sessionId, channelId: v.channelId } });
    this.connected = true;
  }
  async restore() { // the audio server restarted or reconnected with a new session: send everything again
    this.voiceSent = null; await this.sendVoice();
    if (this.current) await this.node.update(this.guild.id, { track: { encoded: this.current.encoded }, position: Math.round(this.position() * 1000), volume: this.volume, paused: this.paused });
  }

  add(tracks, { front = false } = {}) { front ? this.queue.unshift(...tracks) : this.queue.push(...tracks); clearTimeout(this.idleTimer); if (!this.current) this.next(); }

  async next() {
    if (this.busy) return; this.busy = true;
    try {
      while (!this.current) {
        const track = this.queue.shift(); if (!track) { this.startIdleTimer(); return; }
        try {
          this.current = track; this.votes.clear(); this.pos = 0; this.posAt = Date.now(); this.paused = false;
          await this.node.update(this.guild.id, { track: { encoded: track.encoded }, volume: this.volume, paused: false, position: 0 });
          if (track.kind !== 'tts') this.announce(track);
        } catch (error) { this.current = null; this.say(`❌ Skipped **${md(clip(track.title, 80))}**: ${error.message}`); }
      }
    } finally { this.busy = false; }
  }
  announce(t) { this.textChannel?.send({ embeds: [this.nowEmbed(t)], allowedMentions: { parse: [] } }).catch(() => {}); }
  nowEmbed(t = this.current) {
    const e = embed('Now playing', `${t.url && t.kind !== 'tts' ? `[${md(clip(t.title, 100))}](${t.url})` : `**${md(clip(t.title, 100))}**`}${t.author ? `\nby ${md(t.author)}` : ''}\n\n> **Length:** \`${fmtTime(t.duration)}\`\n> **Requested by:** <@${t.by}>\n> **Volume:** \`${this.volume}%\` · **Loop:** \`${this.loop}\``);
    if (t.thumb) e.setThumbnail(t.thumb); return e;
  }

  onUpdate(state) { this.pos = (state.position || 0) / 1000; this.posAt = Date.now(); }
  onEvent(ev) {
    if (ev.type === 'TrackEndEvent') { if (ev.reason === 'replaced' || ev.reason === 'cleanup') return; this.onEnd(); }
    else if (ev.type === 'TrackExceptionEvent') { this.say(`❌ Playback error: ${require('./lavalink').friendly(ev.exception?.message || ev.exception?.cause)}`); }
    else if (ev.type === 'TrackStuckEvent') { this.say('⚠ The track got stuck, skipping.'); this.skip(); }
    else if (ev.type === 'WebSocketClosedEvent' && ev.code === 4014) this.destroy(); // kicked from the voice channel
  }
  onEnd() {
    const done = this.current; this.current = null;
    if (done && done.kind !== 'tts' && !this.skipping) { if (this.loop === 'track') this.queue.unshift(done); else if (this.loop === 'queue') this.queue.push(done); }
    if (done && this.skipping && this.loop === 'queue' && done.kind !== 'tts') this.queue.push(done);
    this.skipping = false; this.next();
  }
  skip() { if (!this.current) return false; this.skipping = true; this.node.update(this.guild.id, { track: { encoded: null } }).catch(() => {}); return true; }
  pause() { this.pos = this.position(); this.posAt = Date.now(); this.paused = true; return this.node.update(this.guild.id, { paused: true }).catch(() => {}); }
  resume() { this.posAt = Date.now(); this.paused = false; return this.node.update(this.guild.id, { paused: false }).catch(() => {}); }
  setVolume(v) { this.volume = v; this.node.update(this.guild.id, { volume: v }).catch(() => {}); }
  shuffle() { for (let i = this.queue.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [this.queue[i], this.queue[j]] = [this.queue[j], this.queue[i]]; } }
  stop() { this.queue = []; this.loop = 'off'; if (this.current) { this.skipping = true; this.node.update(this.guild.id, { track: { encoded: null } }).catch(() => {}); } }
  position() { if (!this.current) return 0; return this.paused ? this.pos : this.pos + (Date.now() - this.posAt) / 1000; }
  startIdleTimer() { clearTimeout(this.idleTimer); const s = settings.get().idleLeaveSeconds; if (s > 0) this.idleTimer = setTimeout(() => this.destroy(), s * 1000).unref?.(); }
  destroy() {
    clearTimeout(this.idleTimer); clearTimeout(this.aloneTimer); players.delete(this.guild.id); this.node.players.delete(this.guild.id);
    this.node.drop(this.guild.id); try { this.guild.shard.send({ op: 4, d: { guild_id: this.guild.id, channel_id: null, self_mute: false, self_deaf: false } }); } catch { /* ignore */ }
  }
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
