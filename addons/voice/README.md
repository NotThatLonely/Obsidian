# Voice add-on: /music and /tts

An optional add-on. The main bot works without it. It adds two slash commands (no `?`, `.` or `!` commands) and needs **no API keys**. YouTube, SoundCloud and many other sites work through [yt-dlp](https://github.com/yt-dlp/yt-dlp).

- `/music`: play YouTube, SoundCloud, audio links and radio streams, search by name, queue, skip votes, loop, volume
- `/tts`: speak text in a voice channel in about 40 languages, using Google Translate's voice

## What you need

- The bot already has the Voice States intent turned on, so nothing to change in the Discord developer portal.
- **ffmpeg** on the machine. Many hosts have it. Check with `ffmpeg -version` in the console. If it is missing, install with `--ffmpeg` (step 2), which downloads a copy of about 70 MB.
- About 16 MB of disk for the packages, about 35 MB for yt-dlp (downloaded on first use into `data/bin`), and 50 to 100 MB of extra RAM while playing.
- The bot's role needs **Connect** and **Speak** in the voice channel.

## Install

1. **Copy the files.** Unzip `Obsidian-voice-addon.zip` into the bot folder, the one that holds `package.json`. It adds these files and replaces nothing else:
   - `src/custom/voice.js`
   - `src/custom/voice/` (the add-on code)
   - `add-voice-deps.js`
   - `docs/voice-addon.md`
2. **Add the packages.** In the bot's console run `node add-voice-deps.js`.
   - Host has no ffmpeg: `node add-voice-deps.js --ffmpeg`
   - No console, but the host installs packages from `package.json` when the bot starts (Katabump does): run the script on your computer with `--no-install` and upload the changed `package.json`, or add the lines from the next section by hand.
3. **Restart the bot.** The log shows `[Voice] /music and /tts loaded.` The commands appear in Discord after the restart (press Ctrl+R in Discord if they do not show).

Files in `src/custom` are not touched when you update the bot, so the add-on survives updates.

### Packages, if you add them by hand

```json
"@discordjs/voice": "^0.19.2",
"opusscript": "^0.0.8",
"libsodium-wrappers": "^0.8.4"
```

Add `"ffmpeg-static": "^5.3.0"` only if the host has no ffmpeg.

## Using it

Join a voice channel, then:

| Command | What it does |
|---|---|
| `/music play <link or words>` | Plays a YouTube or SoundCloud link (videos and playlists), a direct audio link (.mp3, .ogg and so on) or a radio stream. Words search YouTube. |
| `/music search <words>` | Shows 5 results and lets you pick one. |
| `/music pause`, `resume`, `skip`, `stop`, `leave` | Controls. Skip is a vote unless you are a DJ. |
| `/music queue [page]`, `/music nowplaying` | See what is coming and what is playing. |
| `/music volume <0-150>`, `loop <off/track/queue>`, `shuffle`, `clear`, `remove <position>` | DJ controls. |
| `/tts say <text> [language]` | Speaks the text after the current track. Pick the language from the list. |
| `/tts stop` | Clears queued speech. |

Everyone counts as a DJ until you set a DJ role. Members with Manage Server, and staff, are always DJs.

## Settings

Optional. Add a `voice` block to `config.js` and restart. Anything you leave out uses its default.

```js
voice: {
  djRoleId: '',          // role that controls the player, empty = everyone
  skipRatio: 0.55,       // share of listeners needed to skip by vote
  defaultVolume: 50,     // 0 to 150
  maxQueue: 100,
  maxMinutes: 0,         // longest track in minutes, 0 = no limit
  idleLeaveSeconds: 120, // leave when the queue stays empty
  aloneLeaveSeconds: 60, // leave when everyone else left the channel
  youtube: true,         // YouTube links and searches, see the note below
  searchSource: 'youtube', // what plain words search: 'youtube' or 'soundcloud'
  ytdlpPath: '',         // path to yt-dlp, empty = look in PATH, then data/bin
  ytdlpAutoDownload: true, // download yt-dlp when it is missing
  ytdlpArgs: [],         // extra yt-dlp options, for example ['--cookies', 'data/cookies.txt']
  ttsMaxChars: 600,
  ttsCooldownSeconds: 5
}
```

## Good to know

- **No keys.** TTS uses Google Translate's public web endpoint, and yt-dlp reads the sites' public pages. Both are unofficial, so Google, YouTube or SoundCloud can change or block them without warning. If `/tts` says Google is rate limiting, wait a minute.
- **yt-dlp.** The first time you play a site link, the add-on downloads the official yt-dlp release for your system from GitHub into `data/bin`, checks it against the SHA-256 list published with that release, and refreshes it weekly (sites change often and old versions stop working). To manage it yourself, install yt-dlp, set `ytdlpPath` or put it in PATH, and set `ytdlpAutoDownload: false`. Supported: Linux (x64 and arm64), Windows, macOS.
- **YouTube** is on by default. It can stop working whenever YouTube changes, it may ask for a login check on some videos (`ytdlpArgs` with a cookies file helps), and it may go against YouTube's terms, so it is your choice and your risk. Set `youtube: false` to turn it off.
- Long TTS text is split into parts of about 190 characters (Google's limit per request), so messages up to `ttsMaxChars` work.
- The bot refuses links that point to private or local addresses.
- The bot leaves when it is alone or idle, and the queue is not saved across restarts.

## Remove it

Delete `src/custom/voice.js` and `src/custom/voice/`, run `node add-voice-deps.js --remove`, then restart.

## Troubleshooting

| Message in the log or Discord | Fix |
|---|---|
| `[Voice] Add-on files are present but its packages are missing` | Step 2: run `node add-voice-deps.js`, or add the packages to `package.json`. |
| `yt-dlp is not installed` or a download error | The host cannot reach GitHub. Upload yt-dlp yourself and set `ytdlpPath`. |
| Silence, or ffmpeg errors | The host has no ffmpeg. Use `node add-voice-deps.js --ffmpeg`. |
| `Could not join that voice channel` | Give the bot's role Connect and Speak, and check the channel is not full. |
| Commands missing | Restart the bot, then press Ctrl+R in Discord. The log line `[Custom] Loaded: voice.js` should show. |
