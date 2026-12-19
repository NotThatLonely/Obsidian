# Voice add-on: /music and /tts

Commands: `/music play|search|pause|resume|skip|stop|leave|queue|nowplaying|volume|loop|shuffle|clear|remove` and `/tts say|stop`.

## How it works

```
Discord  <->  Obsidian (queue, commands)  <->  audio server (Lavalink v4 or NodeLink v3)  <->  YouTube, SoundCloud, links, radio
```

The bot no longer downloads or converts audio itself. A separate **audio server** finds the track and streams it into the voice channel; the bot only sends it commands. No ffmpeg, no yt-dlp, no extra npm packages on the bot (it uses `ws`, already installed).

## 1. Get an audio server

Pick one and run it on your VPS (or any machine the bot can reach):

- **NodeLink v3** (Node.js, plays YouTube out of the box): https://github.com/PerformanC/NodeLink
- **Lavalink v4** (Java 17+): https://github.com/lavalink-devs/Lavalink. Add the official [youtube-source plugin](https://github.com/lavalink-devs/youtube-source) for YouTube, and the SoundCloud source is built in.

Note its host, port and password.

## 2. It is already built in

`/music` and `/tts` load automatically (`src/custom/voice`). The bot ships with a list of free public audio servers as defaults (see `voice.nodes` in `config.js`), so it works without any setup. To use your own server, add it first in `voice.nodes` or set `voice.lavalink`. No extra packages are needed (it uses `ws`).

The log shows `[Voice] Audio server connected (host:port)` and `[Voice] /music and /tts loaded.`

To turn it off, set `voice: { enabled: false }` in `config.js` or delete `src/custom/voice.js` and `src/custom/voice/`.

### Free public audio servers (copy all into `config.js`)

These are the defaults already in `config.js`. To change them, edit the `voice` block in the main settings object of `config.js` (inside `module.exports = { ... }`, as its own entry with a comma before it, never after the closing `};`). The bot tries them from the top and moves to the next if one is down.

```js
voice: {
  nodes: [
    { host: 'lavalink.nazha.online',        port: 443,  password: 'nazhafreelava',                  secure: true  },
    { host: 'lavalink-v4.triniumhost.com',  port: 443,  password: 'free',                           secure: true  },
    { host: 'lavalinkv4.serenetia.com',     port: 443,  password: 'https://dsc.gg/ajidevserver',    secure: true  },
    { host: 'lava-v4.millohost.my.id',      port: 443,  password: 'https://discord.gg/mjS5J2K3ep',  secure: true  },
    { host: 'lava4.millohost.my.id',        port: 443,  password: 'https://discord.gg/mjS5J2K3ep',  secure: true  },
    { host: 'free-lava.heavencloud.in',     port: 4000, password: 'heavencloud.in',                 secure: false },
    { host: 'lavalink.jirayu.net',          port: 443,  password: 'youshallnotpass',                secure: true  },
  ],
  searchSource: 'youtube',
},
```

These are run by strangers and can disappear or change passwords at any time (a 401 error means the password changed). Live status lists: free.lavalink.rf.gd/list and the lavalink-list repositories on GitHub. Add or remove entries as you like; only Lavalink v4 or NodeLink v3 servers work.

## Other settings (all optional, in the same `voice` block)

`djRoleId`, `skipRatio` (0.55), `defaultVolume` (50), `maxQueue` (100), `maxMinutes` (0 = no limit), `idleLeaveSeconds` (120), `aloneLeaveSeconds` (60), `youtube` (true; false = YouTube links refused), `ttsMaxChars` (600), `ttsCooldownSeconds` (5).

## Good to know

- Which sources work is decided by your audio server. YouTube may still answer some server IPs with a login check; the bot then says so and you can use SoundCloud, direct links or radio streams instead (`searchSource: 'soundcloud'`).
- `/tts` uses Google Translate's public voice URLs, played by the audio server. It can be rate limited.
- Links to private or local addresses are refused.
- If the audio server restarts, the bot reconnects and resumes the current track.
- The bot leaves when alone or idle. The queue is not saved across bot restarts.

## Troubleshooting

| Message | Fix |
|---|---|
| `Cannot reach the audio server at …` | The server is not running, or host/port/firewall is wrong. |
| `Audio server error 401` | The password does not match the server's. |
| `Could not join that voice channel` | Give the bot Connect and Speak, check the channel is not full. |
| Login check message | Try SoundCloud or a direct link. |
| Commands missing | Restart, then Ctrl+R in Discord. |

## Remove it

Delete `src/custom/voice.js` and `src/custom/voice/`, restart.
