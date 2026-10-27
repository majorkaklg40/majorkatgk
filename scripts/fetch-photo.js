// Поиск и скачивание фото со свободной лицензией (общественное достояние / CC0) с Wikimedia Commons
// и добавление в assets/photos/catalog.json.
// node scripts/fetch-photo.js --query "Albert Einstein 1921" --name einstein --tags "эйнштейн,наука" --desc "Портрет" [--pick 2] [--list]
// --list: только показать кандидатов; --pick N: взять N-го кандидата (по умолчанию 1-го)
const fs = require('fs');
const path = require('path');
const { ROOT, args } = require('./lib');

const DIR = path.join(ROOT, 'assets', 'photos');
const CATALOG = path.join(DIR, 'catalog.json');
const UA = 'MajorkaKalugaBot/1.0 (personal Telegram channel cards)';
const FREE = /public domain|^pd|cc0/i;

async function search(query) {
  const url = 'https://commons.wikimedia.org/w/api.php?' + new URLSearchParams({
    action: 'query', format: 'json', generator: 'search', gsrnamespace: '6', gsrlimit: '20', gsrsearch: query,
    prop: 'imageinfo', iiprop: 'url|size|mime|extmetadata', iiurlwidth: '1280',
  });
  const json = await (await fetch(url, { headers: { 'User-Agent': UA } })).json();
  const pages = Object.values((json.query || {}).pages || {}).sort((a, b) => a.index - b.index);
  return pages.map(p => {
    const i = p.imageinfo[0];
    const m = i.extmetadata || {};
    return {
      title: p.title, width: i.width, height: i.height, mime: i.mime,
      license: (m.LicenseShortName || {}).value || '', thumb: i.thumburl || i.url, page: i.descriptionurl,
    };
  }).filter(c => FREE.test(c.license) && /jpeg|png/.test(c.mime) && Math.min(c.width, c.height) >= 600);
}

(async () => {
  const a = args();
  if (!a.query) { console.error('Нужно: --query <поиск> --name <имя файла> --tags <теги через запятую>'); process.exit(1); }
  const found = await search(a.query);
  if (a.list || !found.length) {
    found.slice(0, 8).forEach((c, i) => console.log(`${i + 1}. ${c.title} | ${c.width}x${c.height} | ${c.license}`));
    if (!found.length) { console.error('Ничего со свободной лицензией не найдено'); process.exit(1); }
    return;
  }
  const c = found[(Number(a.pick) || 1) - 1];
  const ext = c.mime.includes('png') ? '.png' : '.jpg';
  const file = `${a.name}${ext}`;
  const res = await fetch(c.thumb, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`скачивание: HTTP ${res.status}`);
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(path.join(DIR, file), Buffer.from(await res.arrayBuffer()));

  const catalog = fs.existsSync(CATALOG) ? JSON.parse(fs.readFileSync(CATALOG, 'utf8')) : [];
  const entry = {
    file,
    tags: String(a.tags || '').split(',').map(s => s.trim()).filter(Boolean),
    description: a.desc || c.title.replace(/^File:/, ''),
    crop: a.crop || '',
    source: c.page,
    license: c.license,
  };
  const idx = catalog.findIndex(e => e.file === file);
  if (idx >= 0) catalog[idx] = entry; else catalog.push(entry);
  fs.writeFileSync(CATALOG, JSON.stringify(catalog, null, 2), 'utf8');
  console.log(`OK ${file} ← ${c.title} (${c.license})`);
})().catch(e => { console.error('Ошибка:', e.message); process.exit(1); });
