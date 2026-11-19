// График для поста в фирменном стиле (1080x1350, чёрно-бело-серая гамма, Unbounded).
// node scripts/chart.js --spec charts/x.json --out images/x.png
// Формат spec:
// {
//   "label": "ДЕНЬГИ",                       // надпись сверху
//   "title": "Заголовок графика",            // до 2 строк
//   "unit": " ₽",                            // подпись к значениям
//   "bars": [{ "x": "1", "y": 7000 }, ...],  // столбцы слева направо, последний подсвечивается
//   "lines": [{ "y": 45000, "text": "1 месяц расходов" }],  // пунктирные ориентиры
//   "xcaption": "месяцы",                    // подпись под осью
//   "values": true,                          // подписать значение над каждым столбцом
//   "footer": "Вывод одной строкой"          // крупно под графиком
// }
const fs = require('fs');
const path = require('path');
const { createCanvas, GlobalFonts } = require('@napi-rs/canvas');
const { ROOT, args } = require('./lib');

const FONTS = path.join(ROOT, 'assets', 'fonts');
GlobalFonts.registerFromPath(path.join(FONTS, 'Unbounded-ExtraBold.ttf'), 'Main');
GlobalFonts.registerFromPath(path.join(FONTS, 'Unbounded-SemiBold.ttf'), 'SansBold');
GlobalFonts.registerFromPath(path.join(FONTS, 'Unbounded-Regular.ttf'), 'Brand');

const WHITE = '#f2f2f2', GREY = '#9a9a9a', DIM = '#3a3a3a', DARK = '#0a0a0a';
const W = 1080, H = 1350, PAD = 100;

const fmt = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

function wrap(ctx, text, maxWidth) {
  const lines = [];
  let line = '';
  for (const word of text.split(/[ \n\t]+/)) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) { lines.push(line); line = word; } else line = test;
  }
  lines.push(line);
  return lines;
}

function grain(ctx) {
  const d = ctx.getImageData(0, 0, W, H);
  for (let i = 0; i < d.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 14;
    d.data[i] += n; d.data[i + 1] += n; d.data[i + 2] += n;
  }
  ctx.putImageData(d, 0, 0);
}

const a = args();
if (!a.spec || !a.out) { console.error('Нужно: --spec <json> --out <png>'); process.exit(1); }
const s = JSON.parse(fs.readFileSync(a.spec, 'utf8'));
const unit = s.unit || '';
const c = createCanvas(W, H);
const ctx = c.getContext('2d');
ctx.fillStyle = DARK; ctx.fillRect(0, 0, W, H);
ctx.textBaseline = 'alphabetic';

// шапка
ctx.fillStyle = GREY; ctx.font = '32px Brand';
ctx.fillText((s.label || 'ГРАФИК').toUpperCase().split('').join(' '), PAD, 110);
ctx.fillStyle = WHITE; ctx.font = '58px Main';
let y = 210;
for (const l of wrap(ctx, s.title || '', W - PAD * 2)) { ctx.fillText(l, PAD, y); y += 72; }

// область графика
const top = y + 90, bottom = H - (s.footer ? 400 : 260);
const left = PAD, right = W - PAD;
const maxY = Math.max(...s.bars.map(b => b.y), ...(s.lines || []).map(l => l.y)) * 1.12;
const Y = v => bottom - (v / maxY) * (bottom - top);

// столбцы: от тёмно-серого к белому, последний — белый с подписью
const n = s.bars.length, gap = 14;
const bw = (right - left - gap * (n - 1)) / n;
s.bars.forEach((b, i) => {
  const t = n > 1 ? i / (n - 1) : 1;
  const g = Math.round(70 + t * 110);
  ctx.fillStyle = i === n - 1 ? WHITE : `rgb(${g},${g},${g})`;
  const x = left + i * (bw + gap);
  ctx.fillRect(x, Y(b.y), bw, bottom - Y(b.y));
  ctx.fillStyle = GREY; ctx.font = '24px Brand'; ctx.textAlign = 'center';
  ctx.fillText(String(b.x), x + bw / 2, bottom + 40);
  ctx.textAlign = 'left';
});

// ориентиры поверх столбцов
for (const l of s.lines || []) {
  const ly = Y(l.y);
  ctx.strokeStyle = WHITE; ctx.lineWidth = 3; ctx.setLineDash([14, 12]);
  ctx.beginPath(); ctx.moveTo(left, ly); ctx.lineTo(right, ly); ctx.stroke();
  ctx.setLineDash([]);
  ctx.font = '26px SansBold';
  const txt = `${l.text} · ${fmt(l.y)}${unit}`;
  const tw = ctx.measureText(txt).width;
  ctx.fillStyle = DARK; ctx.fillRect(left, ly - 44, tw + 20, 36);
  ctx.fillStyle = WHITE; ctx.fillText(txt, left + 6, ly - 16);
}

// значения: "values": true — над каждым столбцом (для 3–6 столбцов), иначе только у последнего
if (s.values) {
  ctx.textAlign = 'center';
  s.bars.forEach((b, i) => {
    ctx.font = i === n - 1 ? '40px Main' : '34px SansBold';
    ctx.fillStyle = i === n - 1 ? WHITE : GREY;
    ctx.fillText(`${fmt(b.y)}${unit}`, left + i * (bw + gap) + bw / 2, Y(b.y) - 20);
  });
} else {
  const last = s.bars[n - 1];
  ctx.font = '40px Main'; ctx.fillStyle = WHITE; ctx.textAlign = 'right';
  ctx.fillText(`${fmt(last.y)}${unit}`, right, Y(last.y) - 20);
}
ctx.textAlign = 'left';

// ось
ctx.strokeStyle = DIM; ctx.lineWidth = 2;
ctx.beginPath(); ctx.moveTo(left, bottom); ctx.lineTo(right, bottom); ctx.stroke();
if (s.xcaption) { ctx.fillStyle = GREY; ctx.font = '24px Brand'; ctx.fillText(s.xcaption, left, bottom + 80); }

// вывод
if (s.footer) {
  ctx.fillStyle = WHITE; ctx.font = '40px SansBold';
  let fy = bottom + 170;
  for (const l of wrap(ctx, s.footer, W - PAD * 2)) { ctx.fillText(l, PAD, fy); fy += 54; }
}

ctx.font = '28px Brand'; ctx.fillStyle = GREY;
ctx.fillText('M A J O R K A   K A L U G A', PAD, H - 90);
grain(ctx);
fs.mkdirSync(path.dirname(path.resolve(a.out)), { recursive: true });
fs.writeFileSync(a.out, c.toBuffer('image/png'));
console.log('Готово:', a.out);
