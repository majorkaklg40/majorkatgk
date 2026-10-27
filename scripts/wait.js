// Ожидание до нужного времени по Москве, не дольше 9 минут за вызов (лимит команды в облаке — 10 минут).
// node scripts/wait.js 15:15
// Печатает READY, когда время наступило, иначе WAIT <сколько секунд осталось> — тогда вызвать ещё раз.
require('./lib');

const MAX_WAIT_MS = 9 * 60 * 1000;
const [h, m] = String(process.argv[2] || '15:15').split(':').map(Number);
const target = new Date(); target.setHours(h, m, 0, 0);
const left = target - Date.now();
if (left <= 0) { console.log('READY'); process.exit(0); }
const step = Math.min(left, MAX_WAIT_MS);
setTimeout(() => {
  const rest = Math.max(0, Math.round((target - Date.now()) / 1000));
  console.log(rest > 0 ? `WAIT ${rest}` : 'READY');
}, step);
