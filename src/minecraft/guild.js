
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function getSlot(x, y) {
    return (y - 1) * 9 + (x - 1);
}

function clean(value = '') {
    return String(value)
        .replace(/§x(?:§[0-9a-f]){6}/gi, '')
        .replace(/§[0-9a-fk-or]/gi, '')
        .replace(/&[0-9a-fk-or]/gi, '')
        .trim();
}

function getTitle(bot) {
    const title = bot.currentWindow?.title;

    if (typeof title === 'string') return clean(title);

    if (title && typeof title === 'object') {
        return clean(title.text || title.translate || '');
    }

    return clean(title);
}

// Read the NBT layout supplied by your actual server.
function getLore(item) {
    const raw =
        item?.nbt?.value?.display?.value?.Lore?.value?.value;

    if (!Array.isArray(raw)) return [];

    return raw.map(line => {
        if (line && typeof line === 'object' && 'value' in line) {
            return clean(line.value);
        }

        return clean(line);
    }).filter(Boolean);
}

function isUUID(value) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function getTextureUsername(item) {
    try {
        const texture =
            item?.nbt?.value?.SkullOwner?.value
                ?.Properties?.value
                ?.textures?.value?.value?.[0]
                ?.Value?.value;

        if (typeof texture !== 'string') return null;

        const decoded = Buffer.from(texture, 'base64').toString('utf8');
        const data = JSON.parse(decoded);

        return data.profileName || null;
    } catch {
        return null;
    }
}

function getUsername(item) {
    const ownerName =
        item?.nbt?.value?.SkullOwner?.value?.Name?.value;

    const candidates = [
        ownerName,
        getTextureUsername(item)
    ];

    for (const candidate of candidates) {
        if (
            typeof candidate === 'string' &&
            !isUUID(candidate) &&
            /^[a-zA-Z0-9_]{1,16}$/.test(candidate)
        ) {
            return candidate;
        }
    }

    const displayName =
        item?.nbt?.value?.display?.value?.Name?.value ||
        item?.customName ||
        '';

    const cleaned = clean(displayName)
        .replace(/<[^>]*>/g, '')
        .trim();

    const match = cleaned.match(/([a-zA-Z0-9_]{1,16})\s*$/);

    return match ? match[1] : null;
}

function isPlayerHead(item) {
    if (!item) return false;

    const name = String(item.name || '').toLowerCase();

    return (
        name === 'skull' ||
        name === 'player_head' ||
        name.includes('skull') ||
        name.includes('head')
    );
}

function getMember(item, isLeader = false) {
    if (!isPlayerHead(item)) return null;

    const username = getUsername(item);
    const lore = getLore(item);

    const roleLine = lore.find(line =>
        /^\s*role\s*:/i.test(line)
    );

    const statusLine = lore.find(line =>
        /^\s*status\s*:/i.test(line)
    );

    const serverLine = lore.find(line =>
        /^\s*server\s*:/i.test(line)
    );

    const role = roleLine
        ? clean(roleLine.split(':').slice(1).join(':'))
        : isLeader ? 'Leader' : 'Unknown';

    const statusText = statusLine
        ? clean(statusLine.split(':').slice(1).join(':'))
        : '';

    const server = serverLine
        ? clean(serverLine.split(':').slice(1).join(':'))
        : '';

    // Explicit Online means online.
    // Otherwise default to Offline, as requested.
    const online =
        /\bonline\b/i.test(statusText) ||
        lore.some(line => /^\s*Online\s*$/i.test(line));

    return {
        username: username || 'Unknown',
        role: role || 'Unknown',
        status: online ? 'Online' : 'Offline',
        server: server || '-',
        online,
        lore
    };
}

function getPageNames(window) {
    if (!window?.slots) return [];

    const names = [];

    // Leader only appears on page 1.
    const leader = getMember(
        window.slots[require('./guildgui').slot('membersLeaderSlot')],
        true
    );

    if (leader?.username && leader.username !== 'Unknown') {
        names.push(leader.username.toLowerCase());
    }

    for (let y = 3; y <= 5; y++) {
        for (let x = 2; x <= 8; x++) {
            const item = window.slots[getSlot(x, y)];

            if (!isPlayerHead(item)) continue;

            const member = getMember(item);

            if (
                member?.username &&
                member.username !== 'Unknown'
            ) {
                names.push(member.username.toLowerCase());
            }
        }
    }

    return [...new Set(names)].sort();
}

function waitForWindow(bot, titlePart, timeout = 10000) {
    return new Promise((resolve, reject) => {
        const started = Date.now();

        const timer = setInterval(() => {
            const title = getTitle(bot);

            if (
                bot.currentWindow &&
                title.toLowerCase().includes(titlePart.toLowerCase())
            ) {
                clearInterval(timer);
                resolve(bot.currentWindow);
            } else if (Date.now() - started > timeout) {
                clearInterval(timer);

                reject(new Error(
                    `Window not found: ${titlePart}. Current: ${title || 'None'}`
                ));
            }
        }, 100);
    });
}

module.exports = function createGuildExtractor(bot) {
    let running = false;

    async function extractOnline() {
        if (running) {
            console.log('[Guild] Extraction already running.');
            return null;
        }

        running = true;

        const members = new Map();

        let pages = 0;
        let guildName = 'Unknown';

        function addMember(item, location, isLeader = false) {
            const member = getMember(item, isLeader);

            if (!member) return;

            if (member.username === 'Unknown') {
                console.log(`[Guild] Username missing at ${location}`);
                return;
            }

            const key = member.username.toLowerCase();
            const existing = members.get(key);

            // Keep the most complete version of a player's data.
            if (
                !existing ||
                (member.online && !existing.online) ||
                (member.server !== '-' && existing.server === '-') ||
                (member.role !== 'Unknown' && existing.role === 'Unknown')
            ) {
                members.set(key, member);
            }
        }

        function scanCurrentPage(page) {
            const window = bot.currentWindow;

            if (!window?.title?.includes('Guild Members')) {
                throw new Error(
                    `Members GUI missing on page ${page}: ${getTitle(bot)}`
                );
            }

            console.log(`[Guild] Scanning page ${page}...`);

            if (page === 1) {
                addMember(
                    window.slots[require('./guildgui').slot('membersLeaderSlot')],
                    'leader',
                    true
                );
            }

            for (let y = 3; y <= 5; y++) {
                for (let x = 2; x <= 8; x++) {
                    addMember(
                        window.slots[getSlot(x, y)],
                        `page-${page}-${x}x${y}`
                    );
                }
            }

            console.log(
                `[Guild] Page ${page} scanned. Total detected: ${members.size}`
            );
        }

        try {
            console.log('[Guild] Opening guild menu...');

            bot.chat('/g');

            await waitForWindow(bot, 'Guild -');

            guildName = clean(
                getTitle(bot).replace(/^Guild\s*-\s*/, '')
            ).replace(/^["']|["']$/g, '');

            console.log(`[Guild] Guild: ${guildName}`);
            console.log('[Guild] Opening Members...');

            await sleep(700);

            // Original working coordinate: x2, y4 = slot 28.
            await bot.clickWindow(require('./guildgui').slot('membersSlot'), 0, 0);

            await waitForWindow(bot, 'Guild Members');

            // PAGE 1
            await sleep(700);

            scanCurrentPage(1);
            pages = 1;

            const page1Names = getPageNames(bot.currentWindow);

            console.log(
                `[Guild] Page 1 contains ${page1Names.length} identifiable players.`
            );

            // PAGE 2
            console.log('[Guild] Moving to page 2...');

            // Original next-page coordinate: x8, y6 = slot 53.
            await bot.clickWindow(require('./guildgui').slot('membersNextPageSlot'), 0, 0);

            // Wait for the actual member list to change.
            // Do not scan the old page just because the title is unchanged.
            let page2Loaded = false;
            const started = Date.now();

            while (Date.now() - started < 10000) {
                await sleep(200);

                const current = bot.currentWindow;

                if (
                    !current ||
                    !getTitle(bot).toLowerCase().includes('guild members')
                ) {
                    continue;
                }

                const currentNames = getPageNames(current);

                const changed =
                    currentNames.length > 0 &&
                    currentNames.join('|') !== page1Names.join('|');

                if (changed) {
                    page2Loaded = true;
                    break;
                }
            }

            if (!page2Loaded) {
                throw new Error(
                    'Page 2 did not visibly change after clicking the next-page arrow.'
                );
            }

            // Give the server a little extra time to finish updating lore.
            await sleep(400);

            scanCurrentPage(2);
            pages = 2;

            const allMembers = [...members.values()];

            const onlineMembers = allMembers.filter(
                member => member.online
            );

            console.log('\n========== GUILD MEMBERS ==========');
            console.log(`Guild: ${guildName}`);
            console.log(`Members detected: ${allMembers.length}`);
            console.log(`Online: ${onlineMembers.length}`);
            console.log(`Pages scanned: ${pages}`);
            console.log('-----------------------------------');

            allMembers.forEach((member, index) => {
                console.log(
                    `${index + 1}. ${member.username} | ${member.role} | ${member.status} | ${member.server}`
                );
            });

            console.log('===================================\n');

            return {
                guild: guildName,
                total: allMembers.length,
                online: onlineMembers.length,
                members: allMembers,
                pages
            };

        } catch (error) {
            console.error('[Guild] Error:', error.message);

            console.log(
                '[Guild DEBUG] Current GUI:',
                getTitle(bot) || 'None'
            );

            console.log(
                `[Guild DEBUG] Members collected before error: ${members.size}`
            );

            return null;

        } finally {
            if (bot.currentWindow) {
                try {
                    bot.closeWindow(bot.currentWindow);
                } catch {}
            }

            running = false;
        }
    }

    return { extractOnline };
};
