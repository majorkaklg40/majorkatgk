// Сбор комментариев из группы обсуждений канала через getUpdates бота.
// Один сборщик на всех: статистика (stats.js) берёт отсюда счётчики, автоответы (reply.js) — входящие.
// node scripts/comments.js        — забрать новые сообщения и показать, сколько новых комментариев
// Хранилище data/comments.json:
//   offset   — следующий update_id для getUpdates
//   counts   — { id поста в канале: число комментариев }
//   samples  — { id поста: последние тексты комментариев } (для аналитики)
//   threads  — { id автопересланного поста в группе: id поста в канале }
//   inbox    — комментарии, ждущие решения (ответить или пропустить)
//   handled  — { "chat:message": "replied" | "skipped" }
const fs = require('fs');
const path = require('path');
const { DATA, CHANNEL, tg } = require('./lib');

const FILE = path.join(DATA, 'comments.json');
const SAMPLES_PER_POST = 20;
const INBOX_TTL_HOURS = 48; // старше — уже не отвечаем, выглядит странно

function load() {
  const s = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : {};
  return { offset: 0, counts: {}, samples: {}, threads: {}, inbox: [], handled: {}, ...s };
}

function save(store) {
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(store, null, 2), 'utf8');
}

// id поста в канале, к которому относится сообщение в группе
function postIdOf(store, msg) {
  const parent = msg.reply_to_message;
  if (parent && parent.is_automatic_forward && parent.forward_origin) return parent.forward_origin.message_id;
  if (msg.message_thread_id && store.threads[msg.message_thread_id]) return store.threads[msg.message_thread_id];
  return null;
}

async function collect() {
  const store = load();
  if (!process.env.TELEGRAM_BOT_TOKEN) return store;
  let me, channelId;
  try {
    me = await tg('getMe');
    channelId = (await tg('getChat', { chat_id: CHANNEL })).id;
    for (;;) {
      const updates = await tg('getUpdates', { offset: store.offset, limit: 100, timeout: 0, allowed_updates: ['message'] });
      if (!updates.length) break;
      for (const u of updates) {
        store.offset = u.update_id + 1;
        const msg = u.message;
        if (!msg || !['group', 'supergroup'].includes(msg.chat.type)) continue;
        if (msg.is_automatic_forward && msg.forward_origin) {
          store.threads[msg.message_id] = msg.forward_origin.message_id;
          continue;
        }
        // пропускаем наш канал (и админов, пишущих от его имени) и ботов;
        // подписчики, которые комментируют от имени своего канала, — нормальные комментаторы
        const asChannel = msg.sender_chat && msg.sender_chat.id !== msg.chat.id;
        if (asChannel && msg.sender_chat.id === channelId) continue;
        if (msg.sender_chat && !asChannel) continue; // анонимный админ группы
        if (!asChannel && (!msg.from || msg.from.is_bot)) continue;
        const postId = postIdOf(store, msg);
        if (!postId) continue;
        const text = msg.text || msg.caption || '';
        store.counts[postId] = (store.counts[postId] || 0) + 1;
        if (text) {
          const list = (store.samples[postId] = store.samples[postId] || []);
          list.push(text.slice(0, 200));
          if (list.length > SAMPLES_PER_POST) list.splice(0, list.length - SAMPLES_PER_POST);
        }
        const parent = msg.reply_to_message;
        store.inbox.push({
          chat_id: msg.chat.id,
          message_id: msg.message_id,
          post_id: postId,
          date: new Date(msg.date * 1000).toISOString(),
          from: asChannel ? msg.sender_chat.title : [msg.from.first_name, msg.from.last_name].filter(Boolean).join(' '),
          username: (asChannel ? msg.sender_chat.username : msg.from.username) || '',
          user_id: asChannel ? msg.sender_chat.id : msg.from.id,
          as_channel: Boolean(asChannel),
          text: text.slice(0, 1000),
          kind: msg.text ? 'text' : msg.sticker ? 'sticker' : msg.photo ? 'photo' : msg.voice ? 'voice' : msg.video_note ? 'video_note' : 'other',
          // кому отвечает: посту, нашему боту или другому подписчику
          reply_to: !parent || parent.is_automatic_forward ? 'post' : parent.from && parent.from.id === me.id ? 'bot' : 'user',
          reply_to_text: parent && !parent.is_automatic_forward ? (parent.text || parent.caption || '').slice(0, 300) : '',
        });
      }
    }
  } catch (e) {
    console.error('Комментарии не собраны:', e.message);
  }
  const cutoff = Date.now() - INBOX_TTL_HOURS * 36e5;
  store.inbox = store.inbox.filter(c => new Date(c.date).getTime() >= cutoff && !store.handled[`${c.chat_id}:${c.message_id}`]);
  save(store);
  return store;
}

module.exports = { collect, load, save };

if (require.main === module) {
  collect().then(s => console.log(`Комментариев ждут ответа: ${s.inbox.length}`));
}
