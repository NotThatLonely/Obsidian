'use strict';
// Data backup and restore. Only .json files inside data/ are read or written; .env is never touched.
const fs = require('node:fs');
const path = require('node:path');

const DATA = path.join(__dirname, '..', '..', 'data');
const PENDING = path.join(DATA, 'restore-pending.json');
const NAME = /^(?:(?:features|legacy-addons)\/)?[a-z0-9_-]+\.json$/i;
const SKIP = new Set(['restore-pending.json', 'panel-state.json']);

function list() {
  const out = [];
  for (const dir of ['', 'features', 'legacy-addons']) {
    let entries = [];
    try { entries = fs.readdirSync(path.join(DATA, dir)); } catch { continue; }
    for (const file of entries) {
      const name = dir ? `${dir}/${file}` : file;
      if (NAME.test(name) && !SKIP.has(name)) out.push(name);
    }
  }
  return out;
}

function create() {
  const files = {};
  for (const name of list()) {
    try { files[name] = JSON.parse(fs.readFileSync(path.join(DATA, name), 'utf8')); } catch { /* skip unreadable */ }
  }
  return { type: 'obsidian-backup', version: 1, createdAt: new Date().toISOString(), files };
}

function validate(value) {
  if (value?.type !== 'obsidian-backup' || !value.files || typeof value.files !== 'object') throw new Error('wrong file type');
  for (const name of Object.keys(value.files)) {
    if (!NAME.test(name) || SKIP.has(name)) throw new Error(`unexpected file name ${name}`);
  }
  if (!Object.keys(value.files).length) throw new Error('the backup is empty');
  return value;
}

function stage(value) {
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(PENDING, JSON.stringify(validate(value)));
}

// Runs at startup, before anything reads data/.
function applyPending() {
  if (!fs.existsSync(PENDING)) return;
  try {
    const backup = validate(JSON.parse(fs.readFileSync(PENDING, 'utf8')));
    fs.writeFileSync(path.join(DATA, `before-restore-${Date.now()}.bak`), JSON.stringify(create()));
    for (const [name, content] of Object.entries(backup.files)) {
      fs.mkdirSync(path.dirname(path.join(DATA, name)), { recursive: true });
      fs.writeFileSync(path.join(DATA, name), JSON.stringify(content, null, 2));
    }
    console.log(`[Backup] Restored ${Object.keys(backup.files).length} data files.`);
  } catch (error) {
    console.error(`[Backup] Restore failed: ${error.message}`);
  }
  fs.rmSync(PENDING, { force: true });
}

module.exports = { create, validate, stage, applyPending };
