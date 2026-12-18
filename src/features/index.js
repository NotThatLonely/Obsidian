'use strict';
// Registry and event wiring for the newer features.
const files = ['link', 'recap', 'staff', 'moderation', 'community', 'server', 'counting', 'extra', 'help'];
let commands;
function load() {
  if (!commands) commands = new Map(files.flatMap(f => require(`./${f}`).commands).map(c => [c.data.name, c]));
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
  if (!interaction.isChatInputCommand()) return false;
  const command = get(interaction.commandName);
  if (!command) return false;
  const { say } = require('../utils/ui');
  if (!interaction.inGuild() || (command.can && !command.can(interaction.member))) {
    await say(interaction, '❌ You do not have permission to use this command.');
    return true;
  }
  const started = Date.now();
  try { await command.execute(interaction, client); require('./extra').recordTime(interaction.commandName, Date.now() - started); }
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
  client.once('ready', () => {
    reminders(); counters(); trap(); birthdays();
    setInterval(reminders, 30_000).unref();
    setInterval(counters, 10 * 60_000).unref();
    setInterval(trap, 60_000).unref();
    setInterval(birthdays, 30 * 60_000).unref();
  });
}

module.exports = { get, builders, handleInteraction, start };
