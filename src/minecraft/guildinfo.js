const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function clean(text) {
    return String(text ?? '')
        .replace(/§[0-9a-fk-or]/gi, '')
        .trim();
}

function simplifyNBT(nbt) {
    if (!nbt) return null;

    try {
        return require('prismarine-nbt').simplify(nbt);
    } catch {
        return null;
    }
}

function getItemName(item) {
    const data = simplifyNBT(item?.nbt);

    return clean(
        data?.display?.Name ||
        item?.customName ||
        item?.name ||
        ''
    );
}

function getItemLore(item) {
    const data = simplifyNBT(item?.nbt);
    const lore = data?.display?.Lore;

    return Array.isArray(lore)
        ? lore.map(line => clean(line))
        : [];
}

function extractGuildData(item) {
    const name = getItemName(item);
    const lore = getItemLore(item);

    const getLine = pattern =>
        lore.find(line => pattern.test(line)) || '';

    const number = value =>
        Number(String(value).replace(/,/g, ''));

    const leader = getLine(/Leader:/i)
        .replace(/^.*?Leader:\s*/i, '')
        .replace(/<[^>]*>\s*/g, '')
        .trim();

    const creationDate = getLine(/Creation date:/i)
        .replace(/^.*?Creation date:\s*/i, '')
        .trim();

    const level = getLine(/Level:/i)
        .match(/Level:\s*([\d,]+)/i);

    const experience = getLine(/Experience:/i)
        .match(/Experience:\s*([\d,]+)\s*\/\s*([\d,]+)/i);

    const points = getLine(/Guild Points:/i)
        .match(/Guild Points:\s*([\d,]+)/i);

    const coins = getLine(/Guild Coins:/i)
        .match(/Guild Coins:\s*([\d,]+)\s*\/\s*([\d,]+)/i);

    return {
        name,
        leader,
        creationDate,

        level: level ? number(level[1]) : null,

        experience: {
            current: experience ? number(experience[1]) : null,
            required: experience ? number(experience[2]) : null
        },

        guildPoints: points ? number(points[1]) : null,

        guildCoins: {
            current: coins ? number(coins[1]) : null,
            maximum: coins ? number(coins[2]) : null
        },

        description: lore.slice(0, 4).join(' '),

        rawLore: lore
    };
}

function printGuildInfo(info) {
    console.log('\n========== GUILD INFO ==========');
    console.log(`Name: ${info.name}`);
    console.log(`Leader: ${info.leader}`);
    console.log(`Created: ${info.creationDate}`);
    console.log(`Level: ${info.level}`);

    console.log(
        `Experience: ${info.experience.current}/${info.experience.required}`
    );

    console.log(`Guild Points: ${info.guildPoints}`);

    console.log(
        `Guild Coins: ${info.guildCoins.current}/${info.guildCoins.maximum}`
    );

    console.log('================================\n');
}

function createGuildInfo(bot) {
    async function extract() {
        try {
            console.log('[GuildInfo] Opening guild menu...');

            bot.chat('/g');
            await sleep(1500);

            const window = bot.currentWindow;

            if (!window) {
                console.log('[GuildInfo] No GUI opened.');
                return null;
            }

            // Guild info item: x2, y3 = slot 19
            const item = window.slots[require('./guildgui').slot('guildInfoSlot')];

            if (!item) {
                console.log('[GuildInfo] Item not found at the guild info slot.');
                return null;
            }

            const info = extractGuildData(item);

            printGuildInfo(info);

            return info;

        } catch (err) {
            console.error('[GuildInfo] Error:', err.message);
            return null;
        }
    }

    return { extract };
}

module.exports = createGuildInfo;