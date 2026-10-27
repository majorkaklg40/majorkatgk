// Общие утилиты: загрузка .env, вызовы Telegram Bot API, работа с журналом постов
const fs = require('fs');
const path = require('path');

// всё расписание канала — по Москве, даже если скрипт запущен в облаке (там UTC)
process.env.TZ = process.env.TZ || 'Europe/Moscow';

const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const POSTS_FILE = path.join(DATA, 'posts.json');

function loadEnv() {
  const file = path.join(ROOT, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
loadEnv();

const CHANNEL = process.env.CHANNEL || '@kalugamajorka';
const CHANNEL_SLUG = CHANNEL.replace(/^@/, '');

async function tg(method, params = {}, files = {}) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN не задан в .env');
  const url = `https://api.telegram.org/bot${token}/${method}`;
  let res;
  if (Object.keys(files).length) {
    const form = new FormData();
    for (const [k, v] of Object.entries(params)) form.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
    for (const [k, p] of Object.entries(files)) form.append(k, new Blob([fs.readFileSync(p)]), path.basename(p));
    res = await fetch(url, { method: 'POST', body: form });
  } else {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params) });
  }
  const json = await res.json();
  if (!json.ok) throw new Error(`${method}: ${json.description}`);
  return json.result;
}

function readPosts() {
  if (!fs.existsSync(POSTS_FILE)) return [];
  return JSON.parse(fs.readFileSync(POSTS_FILE, 'utf8'));
}

function writePosts(posts) {
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(POSTS_FILE, JSON.stringify(posts, null, 2), 'utf8');
}

function args() {
  const out = {};
  const a = process.argv.slice(2);
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith('--')) {
      const key = a[i].slice(2);
      out[key] = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true;
    }
  }
  return out;
}

module.exports = { ROOT, DATA, CHANNEL, CHANNEL_SLUG, tg, readPosts, writePosts, args };
