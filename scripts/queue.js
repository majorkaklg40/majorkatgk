// Очередь готовых постов на конкретные даты (data/queue.json).
// node scripts/queue.js --check         — только показать, есть ли пост на сегодня
// node scripts/queue.js                 — опубликовать сегодняшний пост сразу и убрать из очереди
//                                          (сначала дождаться времени через scripts/wait.js)
// Запись: { "date": "ГГГГ-ММ-ДД", "at": "15:15", "text": "drafts/x.html", "rubric": "talk", "topic": "...", "image": "images/x.png", "photo": "x.jpg" }
// Выход: строка QUEUED — на сегодня есть пост (с --check) или он опубликован; строка EMPTY — на сегодня ничего нет.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { ROOT, DATA, args } = require('./lib');

const QUEUE = path.join(DATA, 'queue.json');

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const a = args();
const queue = fs.existsSync(QUEUE) ? JSON.parse(fs.readFileSync(QUEUE, 'utf8')) : [];
const idx = queue.findIndex(e => e.date === today());
if (idx < 0) { console.log('EMPTY'); process.exit(0); }
const e = queue[idx];
if (a.check) { console.log(`QUEUED ${JSON.stringify(e)}`); process.exit(0); }

const argv = [path.join(__dirname, 'post.js'), '--text', e.text, '--rubric', e.rubric];
if (e.topic) argv.push('--topic', e.topic);
if (e.image) argv.push('--image', e.image);
if (e.photo) argv.push('--photo', e.photo);
const r = spawnSync(process.execPath, argv, { cwd: ROOT, encoding: 'utf8' });
process.stdout.write(r.stdout || '');
if (r.status !== 0) { process.stderr.write(r.stderr || ''); process.exit(1); }

queue.splice(idx, 1);
fs.writeFileSync(QUEUE, JSON.stringify(queue, null, 2), 'utf8');
console.log(`QUEUED ${e.text}`);
