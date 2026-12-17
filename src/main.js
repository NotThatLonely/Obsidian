
'use strict';

require('dotenv').config();

const settings = require('./utils/settings');
settings.applyEnvironment();

const minecraft = require('./services/minecraft');
let stopping = false;

async function stop() {
  if (stopping) return;
  stopping = true;
  minecraft.stop();
}

async function start() {
  minecraft.start();
}

if (require.main === module) {
  process.once('SIGINT', () => {
    stop().finally(() => process.exit(0));
  });

  process.once('SIGTERM', () => {
    stop().finally(() => process.exit(0));
  });

  start().catch(async error => {
    console.error('[Startup Error]', error.stack || error.message);
    await stop().catch(() => {});
    process.exit(1);
  });
}

module.exports = minecraft;
