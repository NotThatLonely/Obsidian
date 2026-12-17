'use strict';
// Minecraft guild blocklist used by /guild ban, unban, invite, /guildaccept and !g invite.
const { store } = require('../utils/store');
const { cfg, say, logCard } = require('../utils/ui');

const bans = () => store('guildbans');
const find = ign => bans().data[String(ign).toLowerCase()];

async function handle(client, interaction, action, ign) {
  const db = bans();
  const key = ign.toLowerCase();
  const reason = interaction.options.getString('reason') || 'No reason provided';
  let note;
  if (action === 'ban') {
    db.data[key] = { ign, reason, by: interaction.user.id, at: Date.now() };
    db.save();
    note = client.sendMinecraftCommand?.(`/g kick ${ign}`) ? 'Blocklisted and kick sent.' : 'Blocklisted. The Minecraft bot is offline, so no kick was sent.';
  } else {
    if (!db.data[key]) return say(interaction, `**${ign}** is not guild-banned.`);
    delete db.data[key];
    db.save();
    note = 'Removed from the blocklist.';
  }
  await say(interaction, `✅ ${note}`);
  const banned = action === 'ban';
  await logCard(client, cfg().guildBan.logChannelId, {
    author: `GUILD • MEMBER ${banned ? 'BANNED' : 'UNBANNED'}`,
    title: banned ? '🔨 Guild Member Banned' : '♻️ Guild Member Unbanned',
    description: `**${ign}** has been ${banned ? 'banned from' : 'unbanned from'} the **Guild**.`,
    tone: banned ? 'danger' : 'success',
    thumbnail: `https://mc-heads.net/avatar/${encodeURIComponent(ign)}/128`,
    fields: [['⛏ Minecraft IGN', `**${ign}**`], [`🛠 ${banned ? 'Banned' : 'Unbanned'} By`, `${interaction.user}`], ['📝 Reason', reason, false]]
  });
}

module.exports = { handle, find };
