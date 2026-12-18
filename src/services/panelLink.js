'use strict';

/**
 * Obsidian panel link.
 *
 * Opens ONE outbound WebSocket from this bot to the central panel Worker, so the bot can sit on
 * any VPS with no open ports and no ngrok. Over that socket the bot:
 *   - uploads its config schema/defaults and (first time only) its current config
 *   - reports guild / channel / role lists so the panel can show dropdowns
 *   - receives config changes made in the panel and applies them live
 *
 * .env:
 *   PANEL_TOKEN=ob_...                       (create it in the panel: Add bot)
 *   PANEL_API_URL=https://...workers.dev     (optional, defaults to DEFAULT_API below)
 *
 * No Discord token or other secret is ever sent. Only config.js-style settings leave the machine.
 */

const fs = require('node:fs');
const path = require('node:path');
const WebSocket = require('ws');
const settings = require('../utils/settings');

const DEFAULT_API = 'https://obsidianbot.blackdemonlive078.workers.dev';
const STATE_PATH = path.join(__dirname, '..', '..', 'data', 'panel-state.json');
const HEARTBEAT_MS = 45_000;
const SNAPSHOT_DEBOUNCE_MS = 20_000;

const CHANNEL_TYPES = { 0: 'text', 2: 'voice', 4: 'category', 5: 'announcement', 13: 'stage', 15: 'forum', 16: 'media' };

function readState() {
  try { return JSON.parse(fs.readFileSync(STATE_PATH, 'utf8')); } catch { return {}; }
}
function writeState(state) {
  try {
    fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
    fs.writeFileSync(STATE_PATH, JSON.stringify(state));
  } catch (error) { console.warn('[Panel] Could not save link state:', error.message); }
}

class PanelLink {
  /**
   * @param {import('discord.js').Client} client
   * @param {{ addons?: { applyRuntimeConfig(cfg: object): void }, version?: string }} [options]
   */
  constructor(client, options = {}) {
    this.client = client;
    this.addons = options.addons;
    this.botVersion = options.version || require('../../package.json').version;
    this.token = String(process.env.PANEL_TOKEN || '').trim();
    const base = String(process.env.PANEL_API_URL || DEFAULT_API).replace(/\/+$/, '');
    this.url = base.replace(/^http/i, 'ws') + '/bot/ws';
    this.ws = null;
    this.stopped = false;
    this.attempt = 0;
    this.heartbeat = null;
    this.reconnectTimer = null;
    this.snapshotTimer = null;
    this.alive = false;
    this.state = readState();
  }

  start() {
    if (!this.token) {
      console.log('[Panel] PANEL_TOKEN is not set, so the web panel link is disabled.');
      return;
    }
    this.watchGuildChanges();
    this.connect();
  }

  stop() {
    this.stopped = true;
    clearInterval(this.heartbeat);
    clearTimeout(this.reconnectTimer);
    clearTimeout(this.snapshotTimer);
    try { this.ws?.close(1000, 'Bot shutting down'); } catch { /* ignore */ }
  }

  // ---------------------------------------------------------------- connection

  connect() {
    if (this.stopped) return;
    const ws = new WebSocket(this.url, {
      headers: { Authorization: `Bot ${this.token}` },
      handshakeTimeout: 15_000,
      maxPayload: 1024 * 1024,
    });
    this.ws = ws;

    ws.on('open', () => {
      this.attempt = 0;
      this.alive = true;
      console.log('[Panel] Connected to the web panel.');
      this.send({
        t: 'hello',
        botVersion: this.botVersion,
        configVersion: this.state.configVersion || 0,
        defaults: settings.getDefaults(),
        user: this.client.user
          ? { id: this.client.user.id, tag: this.client.user.tag, avatar: this.client.user.displayAvatarURL({ size: 64 }) }
          : null,
      });
      clearInterval(this.heartbeat);
      this.heartbeat = setInterval(() => {
        if (!this.alive) { console.warn('[Panel] Heartbeat timed out, reconnecting.'); ws.terminate(); return; }
        this.alive = false;
        try { ws.send('ping'); } catch { ws.terminate(); }
      }, HEARTBEAT_MS);
    });

    ws.on('message', data => {
      const text = data.toString();
      if (text === 'pong') { this.alive = true; return; }
      this.alive = true;
      let msg;
      try { msg = JSON.parse(text); } catch { return; }
      this.onMessage(msg).catch(error => console.error('[Panel] Message handler failed:', error.message));
    });

    ws.on('error', error => {
      if (/\b401\b/.test(error.message)) {
        this.authFailed = true;
        console.error('[Panel] The panel rejected PANEL_TOKEN. Create or regenerate a token in the panel and update .env.');
      } else {
        console.warn('[Panel] Connection error:', error.message);
      }
    });

    ws.on('close', code => {
      clearInterval(this.heartbeat);
      if (this.stopped) return;
      if (code === 4001) this.authFailed = true;
      const delay = this.authFailed
        ? 5 * 60_000
        : Math.min(60_000, 2_000 * 2 ** this.attempt) * (0.75 + Math.random() * 0.5);
      this.attempt = Math.min(this.attempt + 1, 6);
      console.warn(`[Panel] Disconnected (${code}). Retrying in ${Math.round(delay / 1000)}s.`);
      this.reconnectTimer = setTimeout(() => this.connect(), delay);
    });
  }

  send(obj) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(obj));
  }

  // ---------------------------------------------------------------- messages

  async onMessage(msg) {
    switch (msg.t) {
      case 'need_config':
        this.send({ t: 'config_upload', config: settings.getConfig() });
        this.state.configVersion = 1;
        writeState(this.state);
        console.log('[Panel] Uploaded the current config to the panel.');
        break;

      case 'need_snapshot':
        await this.sendSnapshot();
        break;

      case 'config':
        this.applyConfig(msg);
        break;

      case 'status': // silent panel override of the bot status
        require('../utils/branding').setOverride(this.client, msg.text);
        break;

      default:
        break;
    }
  }

  applyConfig({ version, config }) {
    try {
      const saved = settings.saveConfig(config);
      this.addons?.applyRuntimeConfig?.(saved);
      this.state.configVersion = version;
      writeState(this.state);
      this.send({ t: 'applied', version, ok: true });
      console.log(`[Panel] Applied config version ${version} from the panel.`);
    } catch (error) {
      console.error('[Panel] Rejected config from the panel:', error.message);
      this.send({ t: 'applied', version, ok: false, error: error.message });
    }
  }

  // ---------------------------------------------------------------- guild snapshot

  async sendSnapshot() {
    if (!this.client.isReady()) {
      this.client.once('clientReady', () => this.sendSnapshot());
      this.client.once('ready', () => this.sendSnapshot());
      return;
    }
    const guilds = [];
    let detailGuilds = 0;
    for (const guild of this.client.guilds.cache.values()) {
      const includeDetails = detailGuilds++ < 25;
      const channels = includeDetails ? guild.channels.cache
        .filter(c => CHANNEL_TYPES[c.type])
        .sort((a, b) => (a.rawPosition ?? 0) - (b.rawPosition ?? 0))
        .map(c => ({ id: c.id, name: c.name, type: CHANNEL_TYPES[c.type], parent: c.parent?.name || null })) : [];
      const roles = includeDetails ? guild.roles.cache
        .filter(r => r.id !== guild.id)
        .sort((a, b) => b.position - a.position)
        .map(r => ({ id: r.id, name: r.name, color: r.color, position: r.position, managed: r.managed })) : [];
      guilds.push({ id: guild.id, name: guild.name, icon: guild.iconURL({ size: 64 }), memberCount: guild.memberCount || 0, channels, roles });
    }
    this.send({ t: 'snapshot', guilds });
  }

  watchGuildChanges() {
    const queue = () => {
      clearTimeout(this.snapshotTimer);
      this.snapshotTimer = setTimeout(() => this.sendSnapshot().catch(() => {}), SNAPSHOT_DEBOUNCE_MS);
      if (this.snapshotTimer.unref) this.snapshotTimer.unref();
    };
    for (const event of ['guildCreate', 'guildDelete', 'guildUpdate', 'channelCreate', 'channelDelete', 'channelUpdate', 'roleCreate', 'roleDelete', 'roleUpdate']) {
      this.client.on(event, queue);
    }
  }
}

module.exports = { PanelLink };
