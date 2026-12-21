'use strict';

const fs = require('node:fs');
const path = require('node:path');
require('dotenv').config();
const configModule = require('../../config');
// Values set in .env always win over config.js and the panel (the Minecraft name and guild owner live in .env).
const ENV_FIRST = ['MC_USERNAME', 'GUILD_OWNER'];
const fromEnv = Object.fromEntries(ENV_FIRST.filter(k => String(process.env[k] || '').trim()).map(k => [k, process.env[k].trim()]));
const OVERRIDES_PATH = path.join(__dirname, '..', '..', 'data', 'config-overrides.json');

function clone(value) { return JSON.parse(JSON.stringify(value)); }
function isPlainObject(value) { return value && typeof value === 'object' && !Array.isArray(value); }

// Keep an immutable schema/default snapshot for validation and dashboard hints.
// configModule remains the shared object imported by existing ticket/giveaway/
// moderation modules, so dashboard edits also reach those existing features.
// Feature defaults sit underneath config.js, so an older config.js keeps working after an update.
const featureDefaults = require('./featureDefaults');
function fill(base, over) {
  if (!isPlainObject(over)) return clone(base);
  const out = clone(base);
  for (const [key, value] of Object.entries(over)) {
    out[key] = isPlainObject(out[key]) && isPlainObject(value) ? fill(out[key], value) : clone(value);
  }
  return out;
}
const defaults = fill(featureDefaults, configModule);
// An owner's own rank list replaces the example one instead of adding to it.
if (configModule.link?.rankRoles) defaults.link.rankRoles = clone(configModule.link.rankRoles);
const defaultSnapshot = clone(defaults);

function merge(base, override) {
  if (!isPlainObject(override)) return clone(base);
  const out = clone(base);
  for (const [key, value] of Object.entries(override)) {
    if (!(key in base)) continue;
    out[key] = isPlainObject(base[key]) && isPlainObject(value) ? merge(base[key], value) : clone(value);
  }
  return out;
}

function syncObjectInPlace(target, source) {
  for (const key of Object.keys(target)) {
    if (!(key in source)) delete target[key];
  }
  for (const [key, value] of Object.entries(source)) {
    if (isPlainObject(target[key]) && isPlainObject(value)) syncObjectInPlace(target[key], value);
    else target[key] = clone(value);
  }
}

let current;
function load() {
  let overrides = {};
  try { overrides = JSON.parse(fs.readFileSync(OVERRIDES_PATH, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') console.warn(`[Config] Could not read overrides: ${error.message}`); }
  current = merge(defaults, overrides);
  syncObjectInPlace(configModule, current);
  return current;
}
function getConfig() { if (!current) load(); return current; }
function getDefaults() { return clone(defaultSnapshot); }
function get(pathString, fallback) {
  const found = pathString.split('.').reduce((value, key) => value == null ? undefined : value[key], getConfig());
  return found === undefined ? fallback : found;
}
function sameShape(defaultValue, nextValue, pathName = 'config') {
  if (Array.isArray(defaultValue)) {
    if (!Array.isArray(nextValue)) throw new Error(`${pathName} must be an array.`);
    if (nextValue.length > 250) throw new Error(`${pathName} has too many entries.`);
    return nextValue.map((v, i) => {
      if (defaultValue.length === 0) {
        if (typeof v !== 'string' && typeof v !== 'number') throw new Error(`${pathName}[${i}] must be text or a number.`);
        return String(v).slice(0, 200);
      }
      return sameShape(defaultValue[0], v, `${pathName}[${i}]`);
    });
  }
  if (isPlainObject(defaultValue)) {
    if (!isPlainObject(nextValue)) throw new Error(`${pathName} must be an object.`);
    const result = {};
    for (const [key, value] of Object.entries(nextValue)) {
      if (!(key in defaultValue)) continue;
      result[key] = sameShape(defaultValue[key], value, `${pathName}.${key}`);
    }
    for (const [key, value] of Object.entries(defaultValue)) {
      if (!(key in result)) result[key] = clone(value);
    }
    return result;
  }
  if (typeof defaultValue === 'boolean') {
    if (typeof nextValue !== 'boolean') throw new Error(`${pathName} must be true or false.`);
    return nextValue;
  }
  if (typeof defaultValue === 'number') {
    const num = Number(nextValue);
    if (!Number.isFinite(num) || num < 0 || num > 2147483647) throw new Error(`${pathName} must be a valid positive number.`);
    return num;
  }
  if (defaultValue === null) return nextValue === null || nextValue === '' ? null : String(nextValue).slice(0, 2000);
  if (typeof defaultValue === 'string') return String(nextValue ?? '').slice(0, 2000);
  return clone(defaultValue);
}
function saveConfig(nextConfig) {
  const validated = sameShape(defaultSnapshot, nextConfig, 'config');
  fs.mkdirSync(path.dirname(OVERRIDES_PATH), { recursive: true });
  const temp = `${OVERRIDES_PATH}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(validated, null, 2), 'utf8');
  fs.renameSync(temp, OVERRIDES_PATH);
  current = validated;
  syncObjectInPlace(configModule, current);
  applyEnvironment();
  return current;
}
function applyEnvironment() {
  const c = getConfig();
  const map = {
    MC_HOST: c.minecraft.host, MC_PORT: c.minecraft.port, MC_USERNAME: c.minecraft.username,
    MC_AUTH: c.minecraft.auth, MC_VERSION: c.minecraft.version || '',
    AUTO_RECONNECT: c.minecraft.autoReconnect, RECONNECT_DELAY: c.minecraft.reconnectDelayMs,
    DEBUG_CHAT: c.minecraft.debugChat, DISCORD_ENABLED: c.discord.enabled,
    CLIENT_ID: c.discord.clientId, GUILD_ID: c.discord.guildId,
    DISCORD_GUILD_CHANNEL_ID: c.discord.guildChatChannelId, DISCORD_COMMAND_CHANNEL_ID: c.discord.commandChannelId,
    DISCORD_GUILD_BANK_CHANNEL_ID: c.discord.guildBankChannelId, DISCORD_ACCESS_ROLE_ID: c.discord.accessRoleId,
    DISCORD_GUILD_LEVEL_CHANNEL_ID: c.discord.guildLevelChannelId, JOIN_LEAVE_CHANNEL_ID: c.discord.joinLeaveChannelId,
    DISCORD_LOG_CHANNEL_ID: c.discord.logChannelId, WELCOME_CHANNEL_ID: c.discord.welcomeChannelId,
    LEAVE_CHANNEL_ID: c.discord.leaveChannelId, GUILD_MEMBER_CHECK_INTERVAL: c.discord.guildMemberCheckIntervalMs,
    GUILD_OWNER: c.guild.owner, GUILD_COMMAND_ROLE_ID: c.guild.commandRoleId,
    GUILD_MEMBER_ROLE_ID: c.guild.memberRoleId, GUILD_REMOVE_ROLE_ID: c.guild.removeRoleId,
    GUILD_LOG_CHANNEL_ID: c.guild.logChannelId, GUILD_CHAT_BRIDGE: c.guild.chatBridgeEnabled,
    GUILD_CHAT_BRIDGE_CHANNEL_ID: c.guild.chatBridgeChannelId, PREFIX: c.bot.prefix,
    STRANGE_ACCESS_ROLE_ID: c.bot.strangeAccessRoleId,
    LOG_MESSAGE_DELETE: c.logging.messageDelete, LOG_MESSAGE_EDIT: c.logging.messageEdit,
    LOG_MEMBER_JOIN: c.logging.memberJoin, LOG_MEMBER_LEAVE: c.logging.memberLeave,
    LOG_BANS: c.logging.bans, LOG_VOICE: c.logging.voice, LOG_ROLE_UPDATE: c.logging.roleUpdate,
  };
  for (const [key, value] of Object.entries(map)) {
    if (key in fromEnv) { process.env[key] = fromEnv[key]; continue; }
    if (value !== undefined && value !== null && String(value) !== '') process.env[key] = String(value);
    else delete process.env[key];
  }
}
function listEditablePaths(obj = getConfig(), prefix = '', out = []) {
  for (const [key, value] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (isPlainObject(value) && Object.keys(value).length && !['colors', 'emojis'].includes(key)) listEditablePaths(value, full, out);
    else out.push({ path: full, value: clone(value), type: Array.isArray(value) ? 'array' : (value === null ? 'null' : typeof value) });
  }
  return out;
}
load();
module.exports = { load, getConfig, getDefaults, get, saveConfig, applyEnvironment, listEditablePaths, OVERRIDES_PATH };
