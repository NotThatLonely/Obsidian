'use strict';
// Minimal Lavalink v4 client (also works with NodeLink v3, which speaks the same protocol). It uses `ws`, which the bot already has.
// Lavalink/NodeLink is a separate audio server: it finds the track and streams the audio into Discord. This bot only sends it commands.
const WebSocket = require('ws');
const settings = require('./settings');

class Node {
  constructor(client) { this.client = client; this.sessionId = null; this.ws = null; this.ready = null; this.players = new Map(); this.retry = 0; this.closed = false; this.idx = 0; }
  get list() { const v = settings.get(); const l = [].concat(v.nodes?.length ? v.nodes : [], v.lavalink ? [v.lavalink] : []); return l.length ? l : [settings.DEFAULTS.lavalink]; }
  get cfg() { const l = this.list; return l[this.idx % l.length]; }
  get base() { const c = this.cfg; return `${c.secure ? 'https' : 'http'}://${c.host}:${c.port}`; }
  get online() { return !!this.sessionId && this.ws?.readyState === WebSocket.OPEN; }

  // Tries each configured server in turn and keeps the first that answers.
  connect() {
    if (this.ready) return this.ready;
    this.ready = (async () => {
      let last; const n = this.list.length;
      for (let k = 0; k < n; k++) {
        try { return await this.attempt(); } catch (e) { last = e; this.sessionId = null; try { this.ws?.terminate(); } catch { /* ignore */ } this.idx = (this.idx + 1) % n; }
      }
      this.ready = null; throw last;
    })();
    this.ready.catch(() => { this.ready = null; });
    return this.ready;
  }
  attempt() {
    const c = this.cfg; if (!this.client.user) return Promise.reject(new Error('The bot is not logged in yet.'));
    return new Promise((resolve, reject) => {
      let settled = false; const done = (fn, v) => { if (!settled) { settled = true; fn(v); } };
      const ws = this.ws = new WebSocket(`${c.secure ? 'wss' : 'ws'}://${c.host}:${c.port}/v4/websocket`, { headers: { Authorization: c.password, 'User-Id': this.client.user.id, 'Client-Name': 'Obsidian/1.0' }, handshakeTimeout: 10_000 });
      const timer = setTimeout(() => { done(reject, new Error('The audio server did not answer.')); try { ws.terminate(); } catch { /* ignore */ } }, 8_000);
      ws.on('message', raw => {
        let m; try { m = JSON.parse(raw); } catch { return; }
        if (m.op === 'ready') { clearTimeout(timer); this.sessionId = m.sessionId; this.retry = 0; console.log(`[Voice] Audio server connected (${c.host}:${c.port}).`); done(resolve, this); this.restoreAll(); }
        else if (m.op === 'playerUpdate') this.players.get(m.guildId)?.onUpdate(m.state);
        else if (m.op === 'event') this.players.get(m.guildId)?.onEvent(m);
      });
      ws.on('close', () => { clearTimeout(timer); const was = !!this.sessionId; this.sessionId = null; if (was) { this.ready = null; this.idx = (this.idx + 1) % this.list.length; } done(reject, new Error('The audio server closed the connection.')); if (was && !this.closed) this.reconnect(); });
      ws.on('error', e => { done(reject, new Error(`Cannot reach the audio server at ${c.host}:${c.port} (${e.code || e.message}).`)); });
    });
  }
  reconnect() { clearTimeout(this.rt); const wait = Math.min(30_000, 1000 * 2 ** this.retry++); this.rt = setTimeout(() => { this.connect().catch(() => { if (this.players.size || this.retry < 3) this.reconnect(); }); }, wait); this.rt.unref?.(); }
  restoreAll() { for (const p of this.players.values()) p.restore().catch(() => {}); }

  async rest(method, path, body) {
    await this.connect();
    const res = await fetch(this.base + path, { method, headers: { Authorization: this.cfg.password, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20_000) });
    if (res.status === 204) return null;
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.message || `Audio server error ${res.status}`);
    return data;
  }
  async load(identifier) {
    const r = await this.rest('GET', `/v4/loadtracks?identifier=${encodeURIComponent(identifier)}`);
    if (r.loadType === 'track') return [r.data];
    if (r.loadType === 'playlist') return r.data.tracks;
    if (r.loadType === 'search') return r.data;
    if (r.loadType === 'error') throw new Error(friendly(r.data?.message || r.data?.cause));
    return [];
  }
  update(guildId, body, noReplace = false) { return this.rest('PATCH', `/v4/sessions/${this.sessionId}/players/${guildId}?noReplace=${noReplace}`, body); }
  async drop(guildId) { if (this.sessionId) await this.rest('DELETE', `/v4/sessions/${this.sessionId}/players/${guildId}`).catch(() => {}); }
}
const friendly = t => {
  t = String(t || '');
  if (/sign in to confirm|not a bot|login/i.test(t)) return 'The site asked for a login check for that track. Try another source, such as SoundCloud or a direct link.';
  if (/private|members|premium/i.test(t)) return 'That track is private or restricted.';
  if (/not available|unavailable|removed|country|geo/i.test(t)) return 'That track is not available here.';
  return t.slice(0, 200) || 'The audio server could not load that track.';
};

let node = null;
function getNode(client) { return node ||= new Node(client); }
function start(client) {
  const n = getNode(client);
  client.on('raw', pkt => {
    if (pkt.t !== 'VOICE_STATE_UPDATE' && pkt.t !== 'VOICE_SERVER_UPDATE') return;
    const d = pkt.d; const p = n.players.get(d.guild_id); if (!p) return;
    if (pkt.t === 'VOICE_STATE_UPDATE') { if (d.user_id !== client.user.id) return; p.voice.sessionId = d.session_id; p.voice.channelId = d.channel_id; }
    else { p.voice.token = d.token; p.voice.endpoint = d.endpoint; }
    p.sendVoice().catch(() => {});
  });
  const go = () => n.connect().catch(e => console.warn(`[Voice] ${e.message} Set voice.lavalink in config.js (see docs/voice-addon.md).`));
  client.isReady() ? go() : client.once('ready', go);
}
module.exports = { getNode, start, friendly };
