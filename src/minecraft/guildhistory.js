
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

function getItemLore(item) {
    const data = simplifyNBT(item?.nbt);
    const lore = data?.display?.Lore;

    return Array.isArray(lore)
        ? lore.map(line => clean(line))
        : [];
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

function parseTransactions(item) {
    const name = getItemName(item);
    const lore = getItemLore(item);

    const transactions = [];

    for (const line of lore) {
        if (!line) continue;

        /*
         * Actual format:
         * #1 NotThatLonely: + 1 Guild Coins (10-02-2026 10:50)
         */

        const match = line.match(
            /^#(\d+)\s+(.+?):\s*([+-])\s*([\d,]+)\s+Guild Coins\s*\((\d{2}-\d{2}-\d{4})\s+(\d{2}):(\d{2})\)$/
        );

        if (!match) continue;

        const [
            ,
            number,
            player,
            sign,
            amountText,
            date,
            hour,
            minute
        ] = match;

        const amount = Number(amountText.replace(/,/g, ''));

        transactions.push({
            number: Number(number),

            player: player.trim(),

            action: sign === '+'
                ? 'Deposit'
                : 'Withdrawal',

            amount,

            signedAmount: sign === '+'
                ? amount
                : -amount,

            date,

            time: `${hour}:${minute}`,

            timestamp: `${date} ${hour}:${minute}`,

            raw: line
        });
    }

    return {
        title: name,
        total: transactions.length,
        transactions,
        rawLore: lore
    };
}

function printHistory(history) {
    console.log('\n========== GUILD TRANSACTION HISTORY ==========');

    console.log(`Title: ${history.title}`);
    console.log(`Transactions found: ${history.total}`);

    console.log('-----------------------------------------------');

    if (history.transactions.length === 0) {
        console.log('No transactions parsed.');
        console.log('\nRaw lore:');

        history.rawLore.forEach((line, index) => {
            console.log(`${index + 1}. ${line || '(blank)'}`);
        });
    }

    history.transactions.forEach(tx => {
        const amount = tx.signedAmount.toLocaleString('en-US');

        console.log(
            `#${tx.number} ${tx.player} | ${tx.action} | ${amount} Guild Coins | ${tx.timestamp}`
        );
    });

    console.log('===============================================\n');
}

function createGuildHistory(bot) {
    async function extract() {
        try {
            console.log('[GuildHistory] Opening guild menu...');

            bot.chat('/g');

            await sleep(1500);

            let window = bot.currentWindow;

            if (!window) {
                console.log('[GuildHistory] Guild menu did not open.');
                return null;
            }

            console.log(`[GuildHistory] Menu: ${window.title}`);

            // Bank Transactions button: x8, y4 = slot 34
            console.log('[GuildHistory] Clicking Bank Transactions...');

            await bot.clickWindow(require('./guildgui').slot('bankTransactionsSlot'), 0, 0);

            await sleep(1200);

            window = bot.currentWindow;

            if (!window) {
                console.log('[GuildHistory] Transaction GUI did not open.');
                return null;
            }

            console.log(`[GuildHistory] GUI: ${window.title}`);

            // Transaction paper: x5, y4 = slot 31
            const item = window.slots[require('./guildgui').slot('firstTransactionSlot')];

            if (!item) {
                console.log('[GuildHistory] No item found at the transaction slot.');
                return null;
            }

            const history = parseTransactions(item);

            printHistory(history);

            return history;

        } catch (err) {
            console.error('[GuildHistory] Error:', err.message);
            return null;
        }
    }

    return { extract };
}

module.exports = createGuildHistory;
