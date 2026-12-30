// v111 (Marshall, Dec 30): pictures for YouTube, drawn on a canvas. A 1280x720 thumbnail, and a tall 1080x1920 card for a
// Short whose lower part is see-through so his camera sits behind it.
const F = '"Segoe UI", Inter, system-ui, Arial, sans-serif', Y = '#ffd42a', G = '#3fd673';
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.textBaseline = 'alphabetic'; return [c, x]; }
const font = (x, size, w = 700) => { x.font = `${w} ${Math.round(size)}px ${F}`; };
function fit(x, t, max, size, w = 700, min = 24) { let s = size; font(x, s, w); while (s > min && x.measureText(t).width > max) { s -= 2; font(x, s, w); } return s; }
function lines(x, t, max) { const out = []; let l = ''; for (const w of String(t).split(/\s+/)) { const n = l ? `${l} ${w}` : w; if (l && x.measureText(n).width > max) { out.push(l); l = w; } else l = n; } if (l) out.push(l); return out; }
function box(x, l, t, w, h, r, fill, stroke, sw) { x.beginPath(); x.roundRect(l, t, w, h, r); if (fill) { x.fillStyle = fill; x.fill(); } if (stroke) { x.strokeStyle = stroke; x.lineWidth = sw; x.stroke(); } }
function green(x, w, h) { const g = x.createLinearGradient(0, 0, w * 0.5, h); g.addColorStop(0, '#1d6a3c'); g.addColorStop(1, '#0c3520'); x.fillStyle = g; x.fillRect(0, 0, w, h); }

// d: { day, channel, news, tracks: [name], pod: { num, horse, where } }
export function thumbnail(d) {
  const [c, x] = canvas(1280, 720); green(x, 1280, 720); x.fillStyle = G; x.fillRect(0, 0, 18, 720);
  font(x, 44); const dw = x.measureText(d.day).width; box(x, 60, 46, dw + 48, 70, 10, Y); x.fillStyle = '#111'; x.fillText(d.day, 84, 97);
  if (d.channel) { x.fillStyle = '#fff'; fit(x, d.channel, 1140 - dw, 40, 700); x.textAlign = 'right'; x.fillText(d.channel, 1228, 95); x.textAlign = 'left'; }
  x.fillStyle = '#fff'; const big = d.news ? ['Harness news', '& picks'] : ['Harness', 'picks']; big.forEach((t, i) => { fit(x, t, 1150, d.pod ? 158 : 186, 800); x.fillText(t, 54, (d.pod ? 254 : 300) + i * (d.pod ? 138 : 174)); });
  x.fillStyle = Y; const tk = d.tracks.length > 4 ? `${d.tracks.length} tracks` : d.tracks.join('  ·  '); fit(x, tk, 1160, 66, 700); x.fillText(tk, 60, d.pod ? 502 : 590);
  if (d.pod) {   // the bottom right corner stays clear: YouTube puts the video's length there
    x.fillStyle = '#06200f'; x.fillRect(18, 534, 1262, 186); box(x, 60, 562, 130, 130, 14, Y); x.fillStyle = '#111'; x.textAlign = 'center'; fit(x, d.pod.num, 112, 88, 800); x.fillText(d.pod.num, 125, 659); x.textAlign = 'left';
    x.fillStyle = '#fff'; fit(x, d.pod.horse, 850, 74, 800); x.fillText(d.pod.horse, 220, 626); x.fillStyle = '#9ff2bb'; font(x, 38, 700); x.fillText(d.pod.where, 222, 682);
  }
  return c;
}
// s: { track, n, num, horse, sub, tiles: [{ l, v, rk }], pros, cons, bet, units, channel }
export function shortCard(s) {
  const [c, x] = canvas(1080, 1920), L = 64, W = 952; green(x, 1080, 1130); x.fillStyle = G; x.fillRect(0, 0, 14, 1130);
  let y = 150;   // clear of the phone's status bar and the Shorts controls
  x.fillStyle = '#e6f2e9'; fit(x, `${s.track}  ·  Race ${s.n}`, 610, 40, 600); x.fillText(`${s.track}  ·  Race ${s.n}`, L, y);
  font(x, 34); const t = 'Pick of the Day', tw = x.measureText(t).width; box(x, L + W - tw - 40, y - 44, tw + 40, 60, 10, Y); x.fillStyle = '#111'; x.fillText(t, L + W - tw - 20, y - 3);
  y += 50; box(x, L, y, 116, 116, 14, Y); x.fillStyle = '#111'; x.textAlign = 'center'; fit(x, s.num, 96, 78, 800); x.fillText(s.num, L + 58, y + 86); x.textAlign = 'left';
  x.fillStyle = '#fff'; fit(x, s.horse, W - 146, 82, 800); x.fillText(s.horse, L + 146, y + 84); y += 176;
  if (s.sub) { x.fillStyle = '#fff'; fit(x, s.sub, W, 42, 600); x.fillText(s.sub, L, y); y += 36; }
  const T = s.tiles.slice(0, 3); if (T.length) { const g = 18, w = (W - g * (T.length - 1)) / T.length; T.forEach((q, i) => { const l = L + i * (w + g); box(x, l, y, w, 158, 14, '#0a2c1a'); x.fillStyle = '#d5e8db'; fit(x, q.l, w - 40, 29, 600, 16); x.fillText(q.l, l + 20, y + 42); x.fillStyle = '#fff'; fit(x, q.v, w - 40, 58, 800); x.fillText(q.v, l + 20, y + 102); if (q.rk) { x.fillStyle = '#9ff2bb'; font(x, 28); x.fillText(q.rk, l + 20, y + 140); } }); y += 158; }
  y += 56; const room = 1090 - 84, part = (h, xs, col) => { if (!xs.length || y > room - 60) return; x.fillStyle = col; font(x, 32); x.fillText(h, L, y); y += 46; for (const p of xs) { font(x, 40, 600); x.fillStyle = '#fff'; for (const l of lines(x, p, W)) { if (y > room - 8) return; x.fillText(l, L, y); y += 50; } } y += 16; };
  part('The case', s.pros.slice(0, 2), '#9ff2bb'); part('What could beat us', s.cons.slice(0, 1), Y);
  x.fillStyle = '#06200f'; x.fillRect(14, 1024, 1066, 106); x.fillStyle = '#fff'; fit(x, s.bet, W - 170, 44, 800); x.fillText(s.bet, L, 1092); x.fillStyle = Y; font(x, 48, 800); x.textAlign = 'right'; x.fillText(s.units, L + W, 1093); x.textAlign = 'left';
  x.fillStyle = Y; x.fillRect(0, 1130, 1080, 8);
  if (s.channel) { font(x, 34); const w = x.measureText(s.channel).width; box(x, L, 1164, w + 40, 58, 10, 'rgba(6,32,15,.85)'); x.fillStyle = '#fff'; x.fillText(s.channel, L + 20, 1205); }
  return c;
}
// v112: a list of picks for a Short, top part only like the card above. p: { tag, title, rows: [{ t, text, u, hot }], total, channel }
export function picksCard(p) {
  const [c, x] = canvas(1080, 1920), L = 64, W = 952; green(x, 1080, 1130); x.fillStyle = G; x.fillRect(0, 0, 14, 1130);
  font(x, 34); const tw = x.measureText(p.tag).width; box(x, L, 84, tw + 40, 60, 10, Y); x.fillStyle = '#111'; x.fillText(p.tag, L + 20, 126);
  x.fillStyle = '#fff'; fit(x, p.title, W, 86, 800); x.fillText(p.title, L, 236);
  const max = 7, show = p.rows.length > max ? p.rows.slice(0, max - 1) : p.rows, more = p.rows.length - show.length, h = Math.min(132, 720 / (show.length + (more ? 1 : 0))), k = h / 132; let y = 278;
  for (const q of show) {
    box(x, L, y, W, h - 12, 12, q.hot ? '#06200f' : '#0a2c1a', q.hot ? Y : null, 4); font(x, 46 * Math.max(k, 0.85), 800); const uw = x.measureText(q.u).width; x.fillStyle = Y; x.textAlign = 'right'; x.fillText(q.u, L + W - 22, y + h * 0.56); x.textAlign = 'left';
    x.fillStyle = '#9ff2bb'; fit(x, q.t, W - uw - 70, 32 * Math.max(k, 0.85), 700); x.fillText(q.t, L + 22, y + h * 0.34); x.fillStyle = '#fff'; fit(x, q.text, W - uw - 70, 46 * Math.max(k, 0.8), 700, 20); x.fillText(q.text, L + 22, y + h * 0.75); y += h;
  }
  if (more) { x.fillStyle = '#fff'; font(x, 38, 700); x.fillText(`+ ${more} more in the full video`, L, y + h * 0.5); }
  x.fillStyle = '#06200f'; x.fillRect(14, 1024, 1066, 106); x.fillStyle = '#fff'; fit(x, 'Full breakdown in the long video', W - 200, 44, 800); x.fillText('Full breakdown in the long video', L, 1092); x.fillStyle = Y; font(x, 48, 800); x.textAlign = 'right'; x.fillText(p.total, L + W, 1093); x.textAlign = 'left';
  x.fillStyle = Y; x.fillRect(0, 1130, 1080, 8);
  if (p.channel) { font(x, 34); const w = x.measureText(p.channel).width; box(x, L, 1164, w + 40, 58, 10, 'rgba(6,32,15,.85)'); x.fillStyle = '#fff'; x.fillText(p.channel, L + 20, 1205); }
  return c;
}
export const png = (c) => new Promise((r) => c.toBlob(r, 'image/png'));
