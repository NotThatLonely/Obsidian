# Custom commands, settings and functions

Obsidian is built so you can add your own features without editing the core files, and still control them from the web dashboard.

## 1. How it fits together

- **Commands** are small modules. Each exports a list of `{ category, data, execute, can }`. The bot collects them, registers them in your Discord server at startup, and routes each slash command to its `execute` function.
- **Settings** live in `config.js`. When the bot connects to the dashboard it reports its config, and the dashboard builds its pages from it. A new setting appears automatically after a restart. Values saved in the dashboard are stored in `data/config-overrides.json` and win over `config.js`.
- **`/help`** lists every command by category, and only the ones the member may use.

## 2. Add a command

1. Copy `src/custom/_example.js` to `src/custom/hello.js`. Files that start with `_` are ignored.
2. Edit it. A command looks like this:

```js
const { SlashCommandBuilder } = require('discord.js');
const settings = require('../utils/settings');
const { say } = require('../utils/ui');

module.exports = {
  commands: [{
    category: 'Custom',
    data: new SlashCommandBuilder().setName('hello').setDescription('Say hello'),
    can: member => member.permissions.has('ManageMessages'), // optional, leave out for everyone
    async execute(interaction, client) {
      const greeting = settings.getConfig().hello?.greeting || 'Hello';
      return say(interaction, `${greeting}, ${interaction.user}!`);
    }
  }]
};
```

3. Restart the bot (`pm2 restart obsidian`). The command is registered in your server and appears in `/help` under its category.

Rules the loader follows:
- Every `.js` file in `src/custom` is loaded. A file that throws is skipped with a `[Custom] Skipped ...` line in the log, and the bot keeps running.
- A command whose name already exists is skipped, so you cannot replace a built-in by accident.
- Updates replace the rest of `src` but never your `src/custom` files, so copy your folder across like `config.js`.
- Slash command names are lowercase, up to 32 characters, with letters, numbers, `-` and `_`.

Helpers you can use: `say(interaction, text)` (ephemeral reply), `embed(title, text)` (themed embed), `isStaff(member)`, `staffLevel(member)` from `src/utils/ui`; `store('name')` from `src/utils/store` for small JSON data saved in `data/features`.

## 3. Add a setting the dashboard can edit

1. Add a section to `config.js`:

```js
"hello": {
  "greeting": "Hello",          // text field
  "enabled": true,              // switch
  "channelId": ""               // channel picker (names ending in ChannelId or RoleId get pickers)
},
```

2. Read it in your code with `settings.getConfig().hello`. Read it each time the command runs, not once at startup, so dashboard changes apply without a restart.
3. Restart once. The setting shows up in the dashboard, under **Advanced** unless a page already covers it.
4. Optional polish on the website (`obsidian-bot` repo): add a nicer label in `public/assets/js/meta.js` (`LABEL_OVERRIDES`), a sentence in `public/assets/descriptions.json`, or a dedicated page in `GROUPS`.

The dashboard only accepts edits with the same shape as the bot's defaults, so a setting must exist in `config.js` before it can be changed there.

## 4. Add a function that runs by itself (timer or event)

Export a `start(client)` function from your file. It runs once when the bot starts:

```js
module.exports = {
  start(client) {
    client.on('guildMemberAdd', member => { /* ... */ });
    setInterval(() => { /* ... */ }, 60_000).unref();
  }
};
```

A file may export `commands`, `start`, or both.

## 5. Add a guild chat command (in game)

Edit `src/minecraft/chatcommands.js`:
1. Add the name to `COMMANDS`.
2. Add a handler to `handlers`, for example `async mycmd(bot, args) { guildSay(bot, [c('6', 'Hi')]); }`.
3. Add its usage text in the `help` handler and a switch in `minecraft.chat.commands` in `config.js`.

Always answer through `guildSay`. It keeps each chat line under 100 characters, which PikaNetwork requires.

## 6. Show it on the website

Add a row to `public/assets/commands.json` in the website repo (`name`, `description`, `category`, `usage`, `permissions`, `example`). The commands page is a fixed list. It does not discover custom commands by itself.

## 7. Turning commands off

`/command disable <name>` and `/command enable <name>` switch commands on and off in Discord. To remove a command for good, delete its entry from the module that defines it (or its file in `src/custom`).
