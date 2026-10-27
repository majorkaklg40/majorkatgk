// Сбор статистики: просмотры и реакции — с публичной страницы t.me/s/<канал>,
// комментарии — через getUpdates бота (бот должен быть админом в группе обсуждений).
// node scripts/stats.js           — обновить data/posts.json и вывести отчёт по рубрикам
// node scripts/stats.js --json    — отчёт в JSON
const fs = require('fs');
const path = require('path');
const { DATA, CHANNEL_SLUG, tg, readPosts, writePosts, args } = require('./lib');

const COMMENTS_FILE = path.join(DATA, 'comments.json');
const COMMENT_WEIGHT = 3; // комментарий ценнее реакции
const MATURE_HOURS = 24;  // раньше суток пост ещё набирает просмотры

function parseCount(s) {
  const m = String(s).trim().match(/^([\d.]+)\s*([KM]?)$/i);
  if (!m) return 0;
  const mult = { '': 1, K: 1e3, M: 1e6 }[m[2].toUpperCase()];
  return Math.round(parseFloat(m[1]) * mult);
}

async function scrapePage(before) {
  const url = `https://t.me/s/${CHANNEL_SLUG}${before ? `?before=${before}` : ''}`;
  const html = await (await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } })).text();
  const result = {};
  const blocks = html.split('<div class="tgme_widget_message_wrap').slice(1);
  for (const b of blocks) {
    const id = b.match(/data-post="[^/]+\/(\d+)"/);
    if (!id) continue;
    const views = b.match(/tgme_widget_message_views">([^<]+)</);
    let reactions = 0;
    for (const r of b.matchAll(/<span class="tgme_reaction[^"]*">(?:<i[^>]*>(?:<b>[^<]*<\/b>)?<\/i>)?([\d.KMkm]+)<\/span>/g)) reactions += parseCount(r[1]);
    result[+id[1]] = { views: views ? parseCount(views[1]) : 0, reactions };
  }
  return result;
}

async function scrapeChannel(minId) {
  const all = {};
  let before;
  for (let page = 0; page < 10; page++) {
    const chunk = await scrapePage(before);
    const ids = Object.keys(chunk).map(Number);
    if (!ids.length) break;
    Object.assign(all, chunk);
    const oldest = Math.min(...ids);
    if (oldest <= minId) break;
    before = oldest;
  }
  return all;
}

async function collectComments() {
  const store = fs.existsSync(COMMENTS_FILE) ? JSON.parse(fs.readFileSync(COMMENTS_FILE, 'utf8')) : { offset: 0, counts: {}, samples: {} };
  if (!process.env.TELEGRAM_BOT_TOKEN) return store;
  try {
    for (;;) {
      const updates = await tg('getUpdates', { offset: store.offset, limit: 100, timeout: 0, allowed_updates: ['message'] });
      if (!updates.length) break;
      for (const u of updates) {
        store.offset = u.update_id + 1;
        const msg = u.message;
        const parent = msg && msg.reply_to_message;
        if (!parent || !parent.is_automatic_forward) continue;
        const postId = parent.forward_origin && parent.forward_origin.message_id;
        if (!postId) continue;
        store.counts[postId] = (store.counts[postId] || 0) + 1;
        if (msg.text) (store.samples[postId] = store.samples[postId] || []).push(msg.text.slice(0, 200));
      }
    }
  } catch (e) {
    console.error('Комментарии не собраны:', e.message);
  }
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(COMMENTS_FILE, JSON.stringify(store, null, 2), 'utf8');
  return store;
}

function median(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

(async () => {
  const a = args();
  const posts = readPosts();
  const minId = posts.length ? Math.min(...posts.map(p => p.message_id)) : Infinity;
  const scraped = await scrapeChannel(isFinite(minId) ? minId : 0);
  const comments = await collectComments();

  for (const p of posts) {
    const s = scraped[p.message_id];
    if (s) { p.views = s.views; p.reactions = s.reactions; }
    p.comments = comments.counts[p.message_id] || 0;
  }
  const medViews = median(posts.filter(p => p.views).map(p => p.views)) || 1;
  const now = Date.now();
  for (const p of posts) {
    if (!p.views) { p.score = null; continue; }
    const engagement = (p.reactions + COMMENT_WEIGHT * p.comments) / p.views;
    p.score = +(engagement * 100 * Math.sqrt(p.views / medViews)).toFixed(2);
    p.mature = (now - new Date(p.date).getTime()) / 36e5 >= MATURE_HOURS;
  }
  writePosts(posts);

  const byRubric = {};
  for (const p of posts.filter(p => p.score !== null && p.mature)) {
    const r = (byRubric[p.rubric] = byRubric[p.rubric] || { posts: 0, score: 0, views: 0, reactions: 0, comments: 0, withImage: 0 });
    r.posts++; r.score += p.score; r.views += p.views; r.reactions += p.reactions; r.comments += p.comments; r.withImage += p.has_image ? 1 : 0;
  }
  const report = Object.entries(byRubric).map(([rubric, r]) => ({
    rubric, posts: r.posts,
    avg_score: +(r.score / r.posts).toFixed(2),
    avg_views: Math.round(r.views / r.posts),
    avg_reactions: +(r.reactions / r.posts).toFixed(1),
    avg_comments: +(r.comments / r.posts).toFixed(1),
  })).sort((x, y) => y.avg_score - x.avg_score);

  const top = posts.filter(p => p.score !== null && p.mature).sort((x, y) => y.score - x.score).slice(0, 5)
    .map(p => ({ id: p.message_id, rubric: p.rubric, topic: p.topic, score: p.score, views: p.views, reactions: p.reactions, comments: p.comments }));
  const last = posts.slice(-6).map(p => ({ id: p.message_id, date: p.date, rubric: p.rubric, topic: p.topic }));
  const recentComments = Object.fromEntries(Object.entries(comments.samples).slice(-5).map(([k, v]) => [k, v.slice(-5)]));

  const out = { median_views: medViews, rubrics: report, top_posts: top, last_posts: last, recent_comments: recentComments };
  if (a.json) { console.log(JSON.stringify(out, null, 2)); return; }
  console.log(`Медиана просмотров: ${medViews}`);
  console.table(report);
  console.log('Топ-5 постов:'); console.table(top);
  console.log('Последние посты:'); console.table(last);
})().catch(e => { console.error('Ошибка:', e.message); process.exit(1); });
