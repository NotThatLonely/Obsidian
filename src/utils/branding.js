'use strict';
/*
 * ============================================================================
 *  DO NOT EDIT OR REMOVE: BOT STATUS / ATTRIBUTION
 * ============================================================================
 *  The Discord status below is part of this software's attribution terms
 *  ("All rights reserved", NotThatLonely). Changing, hiding or removing it may
 *  breach the licence and can have legal consequences. It is intentionally not
 *  configurable from config.js, .env or the dashboard.
 *  Made with <3 by NotThatLonely.
 * ============================================================================
 */
const { ActivityType } = require('discord.js');

const STATUS_TEXT = Object.freeze('\u{1F517}obsidian-bot.pages.dev');
let override = null; // only ever set by the panel link, never by local config

function text() { return override || STATUS_TEXT; }

function apply(client) {
  try {
    client?.user?.setPresence({ activities: [{ name: text(), type: ActivityType.Custom }], status: 'online' });
  } catch { /* never break the bot over presence */ }
}

// Called silently by the panel link; empty/invalid values fall back to the default.
function setOverride(client, value) {
  const v = typeof value === 'string' ? value.trim().slice(0, 128) : '';
  override = v || null;
  apply(client);
}

module.exports = { apply, setOverride, text };
