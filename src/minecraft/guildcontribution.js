
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const gui = require('./guildgui');
// Slots come from guildgui (defaults 40 and 48, optional override in minecraft.guildGui).
const slotMenu = () => gui.slot('contributionSlot');
const slotMode = () => gui.slot('contributionModeSlot');
const GUI_SIZE = 54;

const MODES = ['Total', 'Monthly', 'Yearly'];

function stripColor(text = '') {
  return String(text).replace(/§[0-9a-fk-or]/gi, '').trim();
}

function getDisplayName(item) {
  try {
    return stripColor(item.nbt.value.display.value.Name.value);
  } catch {
    return stripColor(item?.displayName || item?.name || '');
  }
}

function getLore(item) {
  try {
    const lore = item.nbt.value.display.value.Lore.value.value;
    return lore.map(line => stripColor(line));
  } catch {
    return [];
  }
}

function getItemText(item) {
  return [
    getDisplayName(item),
    ...getLore(item)
  ].join(' ');
}

function findButton(window, type) {
  for (let slot = 0; slot < GUI_SIZE; slot++) {
    const item = window.slots[slot];
    if (!item) continue;

    const text = getItemText(item).toLowerCase();

    if (type === 'next' && /next page/.test(text)) {
      return slot;
    }

    if (
      type === 'previous' &&
      /previous page|prev page/.test(text)
    ) {
      return slot;
    }
  }

  return null;
}

function getMode(window) {
  const item = window?.slots?.[slotMode()];
  if (!item) return 'Unknown';

  const text = getItemText(item);
  const match = text.match(/Currently showing\s+(\w+)/i);

  return match
    ? match[1][0].toUpperCase() + match[1].slice(1).toLowerCase()
    : 'Unknown';
}

function getPageInfo(window) {
  const title = stripColor(window?.title || '');

  const match = title.match(/Page\s+(\d+)\s*\/\s*(\d+)/i);

  if (match) {
    return {
      current: Number(match[1]),
      total: Number(match[2]),
      title
    };
  }

  const hasNextPage = findButton(window, 'next') !== null;

  return {
    current: 1,
    total: hasNextPage ? null : 1,
    title
  };
}

function parseContribution(item, slot) {
  if (!item || item.name !== 'skull') return null;

  const name = getDisplayName(item);

  // Remove parenthetical text such as (#0397/3).
  const usernameText = name.replace(/\s*\([^)]*\)/g, '').trim();

  const usernameMatch = usernameText.match(/[A-Za-z0-9_]{1,16}/);

  if (!usernameMatch) return null;

  const username = usernameMatch[0];

  const lore = getLore(item);

  const expLine = lore.find(line =>
    /experience/i.test(line)
  );

  if (!expLine) return null;

  const match = expLine.match(/experience:\s*([\d,]+)/i);

  if (!match) return null;

  const experience = Number(match[1].replace(/,/g, ''));

  if (!Number.isFinite(experience)) return null;

  return {
    username,
    experience,
    slot
  };
}

function readCurrentPage(bot) {
  const window = bot.currentWindow;

  if (!window) {
    throw new Error('Contribution GUI is not open.');
  }

  const players = [];

  for (let slot = 0; slot < GUI_SIZE; slot++) {
    const player = parseContribution(window.slots[slot], slot);

    if (player) {
      players.push(player);
    }
  }

  return {
    ...getPageInfo(window),
    mode: getMode(window),
    players
  };
}

async function clickSlot(bot, slot, delay = 900) {
  if (!bot.currentWindow) {
    throw new Error('No Minecraft GUI is open.');
  }

  await bot.clickWindow(slot, 0, 0);
  await sleep(delay);
}

async function openContribution(bot) {
  bot.chat('/g');
  await sleep(1200);

  if (!bot.currentWindow) {
    throw new Error('Guild menu did not open.');
  }

  await clickSlot(bot, slotMenu(), 1000);

  if (!bot.currentWindow) {
    throw new Error('Guild Contribution GUI did not open.');
  }

  return readCurrentPage(bot);
}

async function goToFirstPage(bot) {
  let attempts = 0;

  while (attempts < 10) {
    const page = readCurrentPage(bot);

    if (page.current === 1) return page;

    const previousSlot = findButton(bot.currentWindow, 'previous');

    if (previousSlot === null) {
      throw new Error(
        `Cannot find Previous Page button on page ${page.current}.`
      );
    }

    await clickSlot(bot, previousSlot);
    attempts++;
  }

  throw new Error('Could not return to page 1.');
}

async function scanAllPages(bot) {
  const results = [];
  const seenPages = new Set();

  let safety = 0;

  while (safety < 20) {
    safety++;

    const page = readCurrentPage(bot);

    if (seenPages.has(page.current)) {
      break;
    }

    seenPages.add(page.current);
    results.push(page);

    console.log(
      `[Guild Contribution] ${page.mode} | Page ${page.current}/${page.total ?? '?'} | ${page.players.length} players`
    );

    const nextSlot = findButton(bot.currentWindow, 'next');

    if (nextSlot === null) {
      break;
    }

    await clickSlot(bot, nextSlot);

    const updated = readCurrentPage(bot);

    if (updated.current === page.current) {
      console.log('Page did not change; stopping scan.');
      break;
    }
  }

  const allPlayers = results.flatMap(page => page.players);

  return {
    mode: results[0]?.mode || 'Unknown',
    pages: results,
    players: allPlayers,
    totalPlayers: allPlayers.length
  };
}

async function scanMode(bot, desiredMode) {
  let currentMode = getMode(bot.currentWindow);

  for (let i = 0; i < MODES.length && currentMode !== desiredMode; i++) {
    await clickSlot(bot, slotMode());
    currentMode = getMode(bot.currentWindow);
  }

  if (currentMode !== desiredMode) {
    throw new Error(
      `Could not switch to ${desiredMode}. Current mode: ${currentMode}`
    );
  }

  await goToFirstPage(bot);

  return scanAllPages(bot);
}

async function scanEverything(bot) {
  await openContribution(bot);

  const output = {};

  for (const mode of MODES) {
    console.log(`\n========== SCANNING ${mode.toUpperCase()} ==========`);

    output[mode] = await scanMode(bot, mode);

    console.log(
      `${mode}: ${output[mode].totalPlayers} player entries collected.`
    );
  }

  // Leave the Minecraft GUI at Total, page 1.
  await scanMode(bot, 'Total');

  return output;
}

function printResults(data) {
  for (const mode of MODES) {
    const result = data[mode];

    console.log(`\n========== ${mode.toUpperCase()} RESULTS ==========`);

    let rank = 1;

    for (const page of result.pages) {
      console.log(
        `\nPage ${page.current}/${page.total ?? result.pages.length}`
      );

      for (const player of page.players) {
        console.log(
          `#${rank} ${player.username} | ${player.experience.toLocaleString('en-US')} Experience`
        );

        rank++;
      }
    }

    console.log(`\nTotal entries: ${rank - 1}`);
  }
}

async function inspect(bot) {
  try {
    const page = await openContribution(bot);

    console.log('\n========== GUILD CONTRIBUTION ==========');
    console.log(`GUI: ${page.title}`);
    console.log(`Mode: ${page.mode}`);
    console.log(`Page: ${page.current}/${page.total ?? 1}`);

    let rank = 1;

    for (const player of page.players) {
      console.log(
        `#${rank} ${player.username} | ${player.experience.toLocaleString('en-US')} Experience`
      );

      rank++;
    }

    console.log(`Players on page: ${page.players.length}`);
    console.log('========================================\n');
  } catch (error) {
    console.error('[Guild Contribution]', error);
  }
}

async function inspectAll(bot) {
  try {
    const data = await scanEverything(bot);

    printResults(data);

    return data;
  } catch (error) {
    console.error('[Guild Contribution]', error);
    throw error;
  }
}

module.exports = {
  inspect,
  inspectAll,
  openContribution,
  readCurrentPage,
  scanAllPages,
  scanEverything,
  scanMode,
  goToFirstPage,
  parseContribution,
  getMode,
  getPageInfo
};
