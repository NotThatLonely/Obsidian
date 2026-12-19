# Obsidian

A self-hosted Discord + Minecraft guild bot for PikaNetwork, with a web dashboard.

Website: https://obsidian-bot.pages.dev · Support: https://discord.gg/btHB5k3XmT

One copy of the bot serves **one Discord server, one Pika guild and one Minecraft account**. It is free to use and needs no license key.

## Features

- Guild chat bridge, guild join/leave and level-up logs, guild info, contributions and leaderboards
- BedWars, practice and leaderboard stat cards, game recaps
- Account linking with PikaNetwork rank roles
- Guild blocklist, staff ranks and reviews, warnings, trap (honeypot) channel
- Moderation, AutoMod, tickets, giveaways, XP, invites, reaction roles, autorole
- Reports, bug reports, polls, suggestions, AFK, reminders, sticky messages, announcements
- Member and online counter channels, backups, a status command, and `/help` with a category menu

## Requirements

- Node.js 20 or newer
- A VPS or any machine that stays on
- A Discord application with a bot
- A Minecraft account that is in your Pika guild
- A PikaNetwork API key (run `/apikey` in game)

## 1. Create the Discord app

1. Open https://discord.com/developers/applications and select **New Application**.
2. Copy the **Application ID** (this is `discord.clientId`).
3. Under **Bot**, reset and copy the token (this is `DISCORD_TOKEN`).
4. On the same page enable **Server Members Intent** and **Message Content Intent**.
5. Under **OAuth2 → URL Generator** select `bot` and `applications.commands`, then the permissions below. Open the URL to invite the bot.

Permissions: View Channels, Send Messages, Embed Links, Attach Files, Read Message History, Add Reactions, Send Polls, Manage Messages, Manage Channels, Manage Roles, Manage Server, Manage Nicknames, Kick Members, Ban Members, Moderate Members, View Audit Log.

Move the bot's role **above** every role it has to give or remove.

## 2. Install

```bash
git clone https://github.com/NotThatLonely/Obsidian.git
cd Obsidian
npm install
cp .env.example .env
```

## 3. config.js

Turn on Developer Mode in Discord, then right-click to copy IDs.

| Setting | What to put |
|---|---|
| `minecraft.username` | The bot's Minecraft name |
| `discord.clientId`, `discord.guildId` | Application ID and server ID |
| `discord.*ChannelId` | Channels for chat bridge, logs, welcome and so on |
| `discord.accessRoleId` | **Moderator role**: members with it can use moderation and staff commands |
| `guild.owner` | Minecraft name of your guild's owner. The guild name is read from PikaNetwork |
| `guild.commandRoleId`, `guild.memberRoleId` | Guild staff role and guild member role |
| `link.rankRoles` | PikaNetwork rank → Discord role |
| `staff.rankRoleIds` | Staff roles, **lowest first** |
| `warnings.timeoutAt`, `warnings.kickAt` | Automatic punishment; `0` is off |
| `trap` | Set `enabled`, `channelId` and `action` (`softban` or `kick`) |
| `community.*`, `counters.*` | Report, bug and suggestion channels; counter voice channels |

Log channels for `staff` and `guildBan` are optional. When blank, `guild.logChannelId` is used.

## 4. .env

| Name | Needed | Purpose |
|---|---|---|
| `DISCORD_TOKEN` | Yes | Bot token |
| `PIKA_API_KEY` | Yes | Stats, ranks and recaps |
| `MC_LOGIN_PASSWORD` | If used | In-game `/login` password |
| `PANEL_TOKEN` | For the dashboard | Links the bot to the website |

## 5. Run on a VPS

```bash
npm start                      # test run
npm install -g pm2
pm2 start index.js --name obsidian
pm2 save && pm2 startup        # start again after a reboot
pm2 logs obsidian
```

## 6. Connect the dashboard

1. Sign in at https://obsidian-bot.pages.dev and add a bot.
2. Copy the token into `.env` as `PANEL_TOKEN` and restart.
3. The bot connects outwards, so no open ports are needed.

Settings saved on the dashboard are stored in `data/config-overrides.json` and **take priority over config.js**.

## 7. Account linking

A member runs `/link`, then sends the code to the bot in game with `/msg`. If the bot does not confirm it, check the console: it prints the line it received. Set `link.whisperPattern` to a regular expression where group 1 is the sender and group 2 is the message. Start it with `^` so public chat cannot imitate it.

## 8. Update safely

Your `config.js`, `.env` and `data/` folder hold everything personal.

```bash
pm2 stop obsidian
cp -r config.js .env data ../obsidian-backup/   # create that folder first
git stash            # sets your config.js edits aside
git pull
git checkout stash@{0} -- config.js   # puts your config.js back
git stash drop
npm install
pm2 start obsidian
```

New settings have built-in defaults, so an older `config.js` keeps working.

If your current install was **not** cloned from Git: clone into a new folder, copy `config.js`, `.env` and `data/` into it, run `npm install`, and start it from there. Keep the old folder until the new one works.

## Guild chat commands (in game)

Members type these in guild chat and the bot answers in colors: `.help`, `.ping`, `.status`, `.discord`, `.bedwars <name> [interval] [mode]`, `.practice <name> [interval]`, `.guild [name]` (also `.guild <name> members` and `.guild find <name>`), and `.punishment <name>` (active bans/mutes with the reason).

Settings are in `config.js` under `minecraft.chat`: `discordInvite` (for `.discord`), `colored` and `colorChar`, `prefix`, `cooldownSeconds` and a switch for each command. If colors show as text like `&6`, set `colored` to `false` or try `colorChar` `"\u00a7"`. Replies are split into short lines because PikaNetwork disconnects an account that sends a chat line over 100 characters.

## More commands

- **Moderation:** `/forceban`, `/forcemute`, `/forceunmute`, `/massban`, `/massmute`, `/massunban`, `/view-mutes`, `/view-bans`, `/clear-mutes`, `/slowmode`, `/nick`, `/role`
- **Stats and info:** `/avatar`, `/skin`, `/friends`, `/snipe`, `/pikanetwork`
- **Community:** `/boosters`, `/setbirthday`, `/media`, `/messages`, `/message-leaderboard`, `/xpadmin` (add, remove, set, reset, optional all), `/guildtree`, `/guildshop`, `/guildalchemist` (view only), `/signup` (teams of 1 to 4 players)
- **Bot:** `/command` (disable or enable commands), `/credits`, `/dashboard`

Birthdays are announced in `community.birthdayChannelId`. `/media` needs `community.mediaRoleId` and `community.mediaChannelId`.

## Guild menu slots (advanced)

The bot reads and clicks fixed slots in the in-game `/g` menu. If PikaNetwork moves a button (for example Contribution), set the new number under `minecraft.guildGui` in `config.js` or in the dashboard (Minecraft login, "Guild menu slots (advanced)"). The shipped values are the working defaults and are used for any slot you do not set.

## Custom commands and settings

Put your own features in `src/custom/` (copy `_example.js`). They load automatically, show up in `/help`, and their settings in `config.js` appear in the dashboard. See [docs/custom-commands.md](docs/custom-commands.md).

**Optional voice add-on** (`/music` and `/tts`, no API keys): see [docs/voice-addon.md](docs/voice-addon.md). The files live in `addons/voice/` and are not part of the normal install.

## Troubleshooting

| Problem | Fix |
|---|---|
| Slash commands missing | Check `clientId` and `guildId`, invite with `applications.commands`, restart |
| "Used disallowed intents" | Enable both privileged intents |
| Bot gets kicked with "internal error" | Update to the latest version: long guild chat replies were the cause. Keep `minecraft.chat.maxLineLength` at 90 or less |
| "You do not have permission" | Set `discord.accessRoleId` (the Moderator role) and give yourself that role |
| Roles are not given | Move the bot's role higher and grant Manage Roles |
| Stats fail | Check `PIKA_API_KEY` |
| Minecraft keeps disconnecting | Check username, `auth`, `version` and `MC_LOGIN_PASSWORD` |
| Dashboard shows offline | Check `PANEL_TOKEN` and restart |
| Counters are slow | They update every 10 minutes (Discord limits channel renames) |

`npm run check` verifies that every JavaScript file parses.

## License

© 2027 NotThatLonely. All rights reserved.
