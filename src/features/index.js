'use strict';
// Registry and event wiring for the newer features.
const files = ['link', 'recap', 'staff', 'moderation', 'community', 'server', 'counting', 'extra', 'purchase', 'help'];
let commands;
let customModules;
// Your own features: every .js file in src/custom (not starting with _) is loaded. A broken file is skipped, it never stops the bot.
function custom() {
  if (customModules) return customModules;
  customModules = [];
  const dir = require('node:path').join(__dirname, '..', 'custom');
  let names = [];
  try { names = require('node:fs').readdirSync(dir).filter(n => n.endsWith('.js') && !n.startsWith('_')); } catch { /* no folder */ }
  for (const name of names) {
    try {
      const mod = require(require('node:path').join(dir, name));
      if (!Array.isArray(mod.commands) && typeof mod.start !== 'function') throw new Error('export { commands: [...] } or { start(client) }');
      customModules.push({ name, mod });
    } catch (error) { console.warn(`[Custom] Skipped ${name}: ${error.message}`); }
  }
  if (customModules.length) console.log(`[Custom] Loaded: ${customModules.map(m => m.name).join(', ')}`);
  return customModules;
}
function load() {
  if (!commands) {
    commands = new Map(files.flatMap(f => require(`./${f}`).commands).map(c => [c.data.name, c]));
    for (const { name, mod } of custom()) {
      for (const c of mod.commands || []) {
        if (!c?.data?.name || typeof c.execute !== 'function') { console.warn(`[Custom] ${name}: a command needs data and execute`); continue; }
        if (commands.has(c.data.name)) { console.warn(`[Custom] ${name}: /${c.data.name} already exists, skipped`); continue; }
        commands.set(c.data.name, { category: 'Custom', ...c });
      }
    }
  }
  return commands;
}
const get = name => load().get(name);
const builders = () => [...load().values()].map(c => c.data.toJSON());

async function handleInteraction(client, interaction) {
  if (interaction.isStringSelectMenu() && interaction.customId.startsWith('ob:help:')) {
    await require('./help').menu(client, interaction);
    return true;
  }
  if (interaction.isButton() && interaction.customId.startsWith('ob:restore:')) {
    await require('./server').restoreButton(interaction);
    return true;
  }
  if (interaction.isButton() && interaction.customId.startsWith('ob:ack:')) return true; // answered by the command that sent it
  if (interaction.isAutocomplete()) {
    const ac = get(interaction.commandName);
    if (ac?.autocomplete) { await ac.autocomplete(interaction); return true; }
    return false;
  }
  if (!interaction.isChatInputCommand()) return false;
  const command = get(interaction.commandName);
  if (!command) return false;
  const { say } = require('../utils/ui');
  if (!interaction.inGuild() || (command.can && !command.can(interaction.member))) {
    await say(interaction, '❌ You do not have permission to use this command.');
    return true;
  }
  try { await command.execute(interaction, client); }
  catch (error) {
    console.error(`/${interaction.commandName}:`, error);
    await say(interaction, `❌ ${error.message}`).catch(() => {});
  }
  return true;
}

function start(client) {
  const safely = (name, fn) => () => Promise.resolve().then(fn).catch(error => console.warn(`[${name}] ${error.message}`));
  const server = require('./server');
  const moderation = require('./moderation');
  const reminders = safely('Reminders', () => require('./community').runReminders(client));
  const counters = safely('Counters', () => server.updateCounters(client));
  const trap = safely('Trap', () => moderation.ensureTrapWarning(client));
  const birthdays = safely('Birthdays', () => require('./extra').runBirthdays(client));
  for (const { name, mod } of custom()) { try { mod.start?.(client); } catch (error) { console.warn(`[Custom] ${name} start failed: ${error.message}`); } }
  client.once('ready', () => {
    reminders(); counters(); trap(); birthdays();
    setInterval(reminders, 30_000).unref();
    setInterval(counters, 10 * 60_000).unref();
    setInterval(trap, 60_000).unref();
    setInterval(birthdays, 30 * 60_000).unref();
  });
}

module.exports = { get, builders, handleInteraction, start };
