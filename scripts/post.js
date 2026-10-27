// Публикация поста в канал.
// node scripts/post.js --text drafts/2026-10-27_1212.html --rubric quote --topic "Дисциплина" [--image images/x.png] [--at 12:12 --detach] [--dry]
// --detach: процесс уходит в фон и сам ждёт времени --at (вызывающий сразу освобождается)
// Текст — HTML-разметка Telegram (<b>, <i>, <u>, <a>, <blockquote>).
const fs = require('fs');
const { ROOT, CHANNEL, tg, readPosts, writePosts, args } = require('./lib');

const CAPTION_LIMIT = 1024;

(async () => {
  const a = args();
  if (!a.text || !a.rubric) {
    console.error('Нужно: --text <файл> --rubric <рубрика> [--topic <тема>] [--image <png>] [--dry]');
    process.exit(1);
  }
  if (a.detach) {
    // перезапускаем себя фоновым процессом, чтобы он дождался --at независимо от вызвавшего
    const path = require('path');
    const { spawn } = require('child_process');
    const logDir = path.join(ROOT, 'logs');
    fs.mkdirSync(logDir, { recursive: true });
    const log = path.join(logDir, `publish_${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.log`);
    const out = fs.openSync(log, 'a');
    const argv = process.argv.slice(1).filter(x => x !== '--detach');
    spawn(process.execPath, argv, { cwd: ROOT, detached: true, stdio: ['ignore', out, out], windowsHide: true }).unref();
    console.log(`Публикация запланирована${a.at ? ` на ${a.at}` : ''}, лог: ${log}`);
    return;
  }
  const text = fs.readFileSync(a.text, 'utf8').trim();
  if (a.dry) {
    console.log(`[dry] ${text.length} символов, картинка: ${a.image || 'нет'}\n---\n${text}`);
    return;
  }
  if (a.at) {
    // ждём до указанного локального времени HH:MM (если оно уже прошло — публикуем сразу)
    const [h, m] = String(a.at).split(':').map(Number);
    const target = new Date(); target.setHours(h, m, 0, 0);
    const wait = target - Date.now();
    if (wait > 0) { console.log(`Жду до ${a.at} (${Math.round(wait / 1000)} с)…`); await new Promise(r => setTimeout(r, wait)); }
  }

  const ids = [];
  if (a.image && text.length <= CAPTION_LIMIT) {
    const m = await tg('sendPhoto', { chat_id: CHANNEL, caption: text, parse_mode: 'HTML' }, { photo: a.image });
    ids.push(m.message_id);
  } else {
    if (a.image) ids.push((await tg('sendPhoto', { chat_id: CHANNEL }, { photo: a.image })).message_id);
    const m = await tg('sendMessage', { chat_id: CHANNEL, text, parse_mode: 'HTML', link_preview_options: { is_disabled: true } });
    ids.push(m.message_id);
  }

  const posts = readPosts();
  posts.push({
    message_id: ids[ids.length - 1],
    message_ids: ids,
    date: new Date().toISOString(),
    rubric: a.rubric,
    topic: a.topic || '',
    has_image: Boolean(a.image),
    photo: a.photo || '',
    length: text.length,
    preview: text.replace(/<[^>]+>/g, '').slice(0, 120),
    views: null, reactions: null, comments: 0, score: null,
  });
  writePosts(posts);
  console.log(`Опубликовано: https://t.me/${CHANNEL.replace(/^@/, '')}/${ids[ids.length - 1]}`);
})().catch(e => { console.error('Ошибка:', e.message); process.exit(1); });
