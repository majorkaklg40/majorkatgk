const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { ROOT, DATA, CHANNEL, tg, readPosts } = require('./lib');

const queueFile = path.join(DATA, 'queue.json');
const moscowDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow' });

function git(...argv) {
  execFileSync('git', argv, { cwd: ROOT, stdio: 'inherit' });
}

function saveHistory(message, ...files) {
  git('add', '--', ...files);
  git('commit', '-m', message);
  git('push', 'origin', 'HEAD:main');
}

function verifyFile(file, directory, extension, sha256) {
  const validPath = new RegExp(`^${directory}/[A-Za-z0-9_-]+\\.${extension}$`);
  if (typeof file !== 'string' || !validPath.test(file)) {
    throw new Error(`Проверь путь к файлу в папке ${directory}`);
  }
  const contents = fs.readFileSync(path.join(ROOT, file));
  if (createHash('sha256').update(contents).digest('hex') !== sha256) {
    throw new Error(`Файл изменился после согласования: ${file}`);
  }
  return contents;
}

async function checkBot() {
  if (!process.env.TELEGRAM_BOT_TOKEN) throw new Error('Не задан секрет TELEGRAM_BOT_TOKEN');
  if (CHANNEL.toLowerCase() !== '@kalugamajorka') throw new Error('Указан другой канал');
  const bot = await tg('getMe');
  if (!bot.is_bot || bot.username?.toLowerCase() !== 'mojorik_agent') {
    throw new Error('Токен принадлежит другому боту');
  }
  const member = await tg('getChatMember', { chat_id: CHANNEL, user_id: bot.id });
  if (!(member.status === 'creator' || (member.status === 'administrator' && member.can_post_messages))) {
    throw new Error('У @Mojorik_agent нет права публикации в канале');
  }
  console.log('Проверено: @Mojorik_agent может публиковать в @kalugamajorka');
}

async function main() {
  if (process.argv.includes('--check')) {
    await checkBot();
    return;
  }
  if (process.env.GITHUB_ACTIONS !== 'true' || process.env.GITHUB_EVENT_NAME !== 'schedule') {
    throw new Error('Публикацию запускает GitHub Actions по расписанию');
  }

  const day = moscowDate.format(new Date());
  const queue = JSON.parse(fs.readFileSync(queueFile, 'utf8'));
  const today = queue.filter(post => post.date === day);
  if (!today.some(post => post.approved === true)) {
    console.log(`На ${day} нет согласованного поста`);
    return;
  }
  if (today.length !== 1) throw new Error(`В очереди несколько записей на ${day}`);
  const post = today[0];
  if (readPosts().some(record => moscowDate.format(new Date(record.date)) === day)) {
    console.log(`Пост от ${day} уже есть в журнале`);
    return;
  }
  if (post.publishing_started_at) {
    throw new Error(`Уже была попытка отправки ${day}. Проверь канал перед повтором.`);
  }
  if (post.at !== '15:15' || !post.rubric || !post.topic) throw new Error('Проверь время, рубрику и тему');
  const text = verifyFile(post.text, 'drafts', 'html', post.text_sha256).toString('utf8').trim();
  if (!text || text.length > (post.image ? 1024 : 4096)) throw new Error('Проверь длину текста');
  if (post.image) verifyFile(post.image, 'images', 'png', post.image_sha256);

  const start = Date.parse(`${day}T15:15:00+03:00`);
  const end = Date.parse(`${day}T15:30:00+03:00`);
  if (Date.now() < start - 10 * 60_000 || Date.now() >= end) {
    throw new Error('Плановый запуск вне времени отправки');
  }
  await checkBot();
  await delay(Math.max(0, start - Date.now()));
  if (Date.now() >= end) throw new Error('Время отправки прошло');

  // Запись на GitHub переживает перезапуск после отправки или сбой связи с Telegram.
  post.publishing_started_at = new Date().toISOString();
  fs.writeFileSync(queueFile, JSON.stringify(queue, null, 2) + '\n', 'utf8');
  saveHistory(`Начата публикация ${day}`, 'data/queue.json');
  if (Date.now() >= end) throw new Error('Время отправки прошло во время записи в GitHub');

  execFileSync(process.execPath, [path.join(__dirname, 'queue.js')], { cwd: ROOT, stdio: 'inherit' });
  saveHistory(`Публикация ${day}: ${post.topic}`, 'data/queue.json', 'data/posts.json');
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
