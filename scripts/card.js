// Генерация картинки-карточки для поста (1080x1350, чёрно-бело-серая гамма).
// node scripts/card.js --out images/x.png --text "Текст цитаты" [--author "Имя"] [--label "ЦИТАТА ДНЯ"]
//   [--photo assets/photos/x.jpg] [--crop x,y,w,h] [--layout bottom|full|circle]
// По умолчанию фирменный стиль: шрифт Unbounded, фото снизу. Кадрирование берётся из assets/photos/catalog.json.
// Фото переводится в ч/б и мягко растворяется в чёрном фоне.
// Шрифты лежат в assets/fonts (лицензия OFL), поэтому скрипт одинаково работает на Windows и в облаке.
const fs = require('fs');
const path = require('path');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');
const { ROOT, args } = require('./lib');

const FONTS = path.join(ROOT, 'assets', 'fonts');
GlobalFonts.registerFromPath(path.join(FONTS, 'Unbounded-ExtraBold.ttf'), 'Main');
GlobalFonts.registerFromPath(path.join(FONTS, 'Unbounded-SemiBold.ttf'), 'SansBold');
GlobalFonts.registerFromPath(path.join(FONTS, 'Unbounded-Regular.ttf'), 'Brand');

// шрифт текста: семейство, множитель межстрочного, регистр
const FONT_STYLES = {
  main: { family: 'Main', lh: 1.25, max: 70, upper: false },
};

const WHITE = '#f2f2f2', GREY = '#9a9a9a', DARK = '#0a0a0a';
const W = 1080, H = 1350, PAD = 100;

function wrap(ctx, text, maxWidth) {
  const lines = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/)) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = word; } else line = test;
    }
    lines.push(line);
  }
  return lines;
}

// ч/б + контраст, на отдельном холсте нужного размера (cover)
// focusY — где по высоте главный объект (лицо), доля от 0 до 1: туда центрируется кадр
async function monoPhoto(file, crop, w, h, focusY = 0.5) {
  const img = await loadImage(file);
  const [sx, sy, sw, sh] = crop ? crop.split(',').map(Number) : [0, 0, img.width, img.height];
  const scale = Math.max(w / sw, h / sh);
  const dw = sw * scale, dh = sh * scale;
  const c = createCanvas(w, h);
  const x = c.getContext('2d');
  const dy = Math.min(0, Math.max(h - dh, h / 2 - dh * focusY));
  x.drawImage(img, sx, sy, sw, sh, (w - dw) / 2, dy, dw, dh);
  const d = x.getImageData(0, 0, w, h);
  // автоуровни: растягиваем яркость между 2-м и 98-м перцентилем
  const hist = new Array(256).fill(0);
  const lum = new Float32Array(w * h);
  for (let i = 0, j = 0; i < d.data.length; i += 4, j++) {
    lum[j] = 0.299 * d.data[i] + 0.587 * d.data[i + 1] + 0.114 * d.data[i + 2];
    hist[lum[j] | 0]++;
  }
  let acc = 0, lo = 0, hi = 255;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc < w * h * 0.02) lo = v; if (acc < w * h * 0.98) hi = v; }
  for (let i = 0, j = 0; i < d.data.length; i += 4, j++) {
    let v = Math.min(255, Math.max(0, (lum[j] - lo) * 255 / Math.max(1, hi - lo)));
    v = 255 * Math.pow(v / 255, 1.15); // чуть глубже тени
    d.data[i] = d.data[i + 1] = d.data[i + 2] = v;
  }
  x.putImageData(d, 0, 0);
  return c;
}

function grain(ctx) {
  const d = ctx.getImageData(0, 0, W, H);
  for (let i = 0; i < d.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 14;
    d.data[i] += n; d.data[i + 1] += n; d.data[i + 2] += n;
  }
  ctx.putImageData(d, 0, 0);
}

(async () => {
  const a = args();
  if (!a.out || !a.text) { console.error('Нужно: --out <png> --text <текст>'); process.exit(1); }
  // фирменный стиль канала: Unbounded + ч/б фото снизу
  const fs_ = FONT_STYLES[a.font] || FONT_STYLES.main;
  if (a.photo && !a.crop) {
    // кадрирование берём из каталога фото, если там есть запись
    const cat = path.join(path.dirname(path.resolve(a.photo)), 'catalog.json');
    if (fs.existsSync(cat)) {
      const entry = JSON.parse(fs.readFileSync(cat, 'utf8')).find(e => e.file === path.basename(a.photo));
      if (entry && entry.crop) a.crop = entry.crop;
      if (entry && entry.focusY !== undefined && a.focus === undefined) a.focus = entry.focusY;
    }
  }
  const layout = a.photo ? (a.layout || 'bottom') : 'none';
  const focus = a.focus !== undefined ? Number(a.focus) : 0.5;
  const c = createCanvas(W, H);
  const ctx = c.getContext('2d');
  ctx.fillStyle = DARK; ctx.fillRect(0, 0, W, H);

  // область под текст зависит от раскладки
  let areaTop = 260, areaBottom = a.author ? H - 300 : H - 220;

  if (layout === 'bottom') {
    const ph = 760;
    ctx.drawImage(await monoPhoto(a.photo, a.crop, W, ph, focus), 0, H - ph);
    const g = ctx.createLinearGradient(0, H - ph, 0, H);
    g.addColorStop(0, 'rgba(10,10,10,1)'); g.addColorStop(0.45, 'rgba(10,10,10,0.55)'); g.addColorStop(1, 'rgba(10,10,10,0.75)');
    ctx.fillStyle = g; ctx.fillRect(0, H - ph, W, ph);
    areaBottom = H - 560;
  } else if (layout === 'full') {
    ctx.drawImage(await monoPhoto(a.photo, a.crop, W, H, focus), 0, 0);
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(10,10,10,0.85)'); g.addColorStop(0.15, 'rgba(10,10,10,0.5)'); g.addColorStop(0.5, 'rgba(10,10,10,0.72)'); g.addColorStop(1, 'rgba(10,10,10,0.92)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    areaTop = 560;
  } else if (layout === 'circle') {
    const r = 240, cx = W / 2, cy = 410;
    const photo = await monoPhoto(a.photo, a.crop, r * 2, r * 2, focus);
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
    ctx.drawImage(photo, cx - r, cy - r);
    const g = ctx.createRadialGradient(cx, cy, r * 0.55, cx, cy, r);
    g.addColorStop(0, 'rgba(10,10,10,0)'); g.addColorStop(1, 'rgba(10,10,10,0.85)');
    ctx.fillStyle = g; ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    ctx.restore();
    ctx.strokeStyle = GREY; ctx.lineWidth = 2; ctx.globalAlpha = 0.5;
    ctx.beginPath(); ctx.arc(cx, cy, r + 18, 0, Math.PI * 2); ctx.stroke(); ctx.globalAlpha = 1;
    areaTop = 740;
  }

  const center = layout === 'circle';
  ctx.textAlign = center ? 'center' : 'left';
  const tx = center ? W / 2 : PAD;
  ctx.textBaseline = 'top';

  // метка
  ctx.fillStyle = GREY; ctx.font = '32px Brand';
  const label = (a.label || 'ЦИТАТА ДНЯ').toUpperCase().split('').join(' ');
  if (layout === 'circle') ctx.fillText(label, tx, 90);
  else ctx.fillText(label, tx, layout === 'full' ? 110 : 110);

  // основной текст с подбором размера
  const text = fs_.upper ? a.text.toUpperCase() : a.text;
  let size = fs_.max, lines;
  for (; size >= 36; size -= 2) {
    ctx.font = `${size}px ${fs_.family}`;
    lines = wrap(ctx, text, W - PAD * 2);
    if (lines.length * size * fs_.lh <= areaBottom - areaTop) break;
  }
  ctx.fillStyle = WHITE;
  const blockH = lines.length * size * fs_.lh;
  let y = layout === 'full' ? areaBottom - blockH : areaTop + (areaBottom - areaTop - blockH) / 2;
  for (const l of lines) { ctx.fillText(l, tx, y); y += size * fs_.lh; }

  if (a.author) {
    const ay = layout === 'bottom' ? areaBottom + 40 : H - 270;
    ctx.fillStyle = GREY; ctx.fillRect(center ? W / 2 - 40 : PAD, ay, 80, 3);
    ctx.font = '40px SansBold'; ctx.fillStyle = WHITE;
    ctx.fillText(a.author, tx, ay + 28);
  }

  ctx.font = '28px Brand'; ctx.fillStyle = GREY;
  ctx.fillText('M A J O R K A   K A L U G A', tx, H - 130);

  grain(ctx);
  fs.mkdirSync(path.dirname(path.resolve(a.out)), { recursive: true });
  fs.writeFileSync(a.out, c.toBuffer('image/png'));
  console.log(`Картинка: ${path.resolve(a.out)}`);
})().catch(e => { console.error('Ошибка:', e.message); process.exit(1); });
