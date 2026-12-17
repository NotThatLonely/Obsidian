'use strict';
// Small JSON stores for the newer features, all under data/features/.
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '..', '..', 'data', 'features');
const cache = new Map();

function store(name) {
  if (cache.has(name)) return cache.get(name);
  const file = path.join(DIR, `${name}.json`);
  let data = {};
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) {
    if (error.code !== 'ENOENT') {
      console.error(`[Data] ${name}.json is unreadable, keeping a copy: ${error.message}`);
      try { fs.copyFileSync(file, `${file}.broken`); } catch { /* ignore */ }
    }
  }
  const api = {
    data,
    save() {
      fs.mkdirSync(DIR, { recursive: true });
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 2));
      fs.renameSync(`${file}.tmp`, file);
    }
  };
  cache.set(name, api);
  return api;
}

module.exports = { store };
