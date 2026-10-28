// Ответы подписчикам в комментариях (стиль — REPLIES.md).
// node scripts/reply.js --list                         — собрать новые комментарии и показать, кто ждёт ответа (JSON)
// node scripts/reply.js --id 123 --text "Брат, по делу"  — ответить на комментарий 123 [--dry — только показать]
// node scripts/reply.js --skip 123 [--reason "спам"]    — пропустить комментарий без ответа
const { tg, readPosts, args } = require('./lib');
const { collect, load, save } = require('./comments');

const SENT_KEEP = 40; // сколько последних ответов помнить, чтобы не повторяться

function find(store, id) {
  const c = store.inbox.find(x => String(x.message_id) === String(id));
  if (!c) throw new Error(`комментария ${id} нет среди ожидающих (уже обработан или старше 48 ч)`);
  return c;
}

function done(store, c, status, extra = {}) {
  store.handled[`${c.chat_id}:${c.message_id}`] = status;
  store.inbox = store.inbox.filter(x => x !== c);
  if (status === 'replied') {
    store.sent = [...(store.sent || []), { date: new Date().toISOString(), to: c.message_id, user_id: c.user_id, post_id: c.post_id, ...extra }].slice(-SENT_KEEP);
  }
  save(store);
}

(async () => {
  const a = args();
  if (a.list) {
    const store = await collect();
    const posts = Object.fromEntries(readPosts().map(p => [p.message_id, `${p.rubric}: ${p.topic} — ${p.preview}`]));
    const sentToday = (store.sent || []).filter(s => Date.now() - new Date(s.date).getTime() < 24 * 36e5);
    console.log(JSON.stringify({
      waiting: store.inbox.map(c => ({ ...c, post: posts[c.post_id] || '' })),
      recent_replies: (store.sent || []).slice(-15).map(s => s.text),
      replied_today_by_user: sentToday.reduce((m, s) => ({ ...m, [s.user_id]: (m[s.user_id] || 0) + 1 }), {}),
    }, null, 2));
    return;
  }

  const store = load();
  if (a.skip) {
    const c = find(store, a.skip);
    done(store, c, 'skipped');
    console.log(`Пропущен ${c.message_id}${a.reason ? ` (${a.reason})` : ''}`);
    return;
  }
  if (a.id && typeof a.text === 'string') {
    const c = find(store, a.id);
    if (a.dry) { console.log(`[dry] → ${c.from}: «${c.text}»\n${a.text}`); return; }
    await tg('sendMessage', {
      chat_id: c.chat_id,
      text: a.text,
      reply_parameters: { message_id: c.message_id, allow_sending_without_reply: false },
      link_preview_options: { is_disabled: true },
    });
    done(store, c, 'replied', { text: a.text });
    console.log(`Ответ отправлен ${c.from} (${c.message_id})`);
    return;
  }
  console.error('Нужно: --list | --id <id> --text "<ответ>" [--dry] | --skip <id> [--reason]');
  process.exit(1);
})().catch(e => { console.error('Ошибка:', e.message); process.exit(1); });
