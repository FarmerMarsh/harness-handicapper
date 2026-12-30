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
  // reasons as bullets, always leaving room for what could beat him
  y += 54; const end = 1006, H = 46, risk = s.cons.slice(0, 1); font(x, 38, 600); const need = risk.length ? H + 14 + Math.min(2, lines(x, risk[0], W - 44).length) * 48 : 0;
  const part = (h, xs, col, stop) => { if (!xs.length) return; x.fillStyle = col; font(x, 33); x.fillText(h, L, y); y += H; for (const p of xs) { font(x, 38, 600); const ls = lines(x, p, W - 44); if (y + (ls.length - 1) * 48 > stop) continue; box(x, L, y - 22, 18, 18, 3, col); x.fillStyle = '#fff'; for (const l of ls) { x.fillText(l, L + 44, y); y += 48; } } y += 14; };
  part(`Why we like ${s.her ? 'her' : 'him'}`, s.pros, '#9ff2bb', end - need); part(`What could beat ${s.her ? 'her' : 'him'}`, risk, Y, end + 6);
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
// v113: the last few seconds of a Short, sending people to the full video. e: { channel, day, tracks, n, news }
export function endCard(e) {
  const [c, x] = canvas(1080, 1920), L = 84, W = 912; green(x, 1080, 1920); x.fillStyle = G; x.fillRect(0, 0, 14, 1920); let y = 420;
  font(x, 40); const dw = x.measureText(e.day).width; box(x, L, y - 48, dw + 44, 70, 10, Y); x.fillStyle = '#111'; x.fillText(e.day, L + 22, y + 2); y += 150;
  x.fillStyle = '#fff'; font(x, 104, 800); for (const l of ['Want the rest', 'of our picks?']) { x.fillText(l, L, y); y += 116; }
  y += 10; const xs = [e.n > 1 ? `All ${e.n} bets for today` : '', 'Why we like each horse', 'What could beat them', e.news ? 'Harness racing news' : ''].filter(Boolean);
  for (const t of xs) { box(x, L, y - 34, 26, 26, 4, Y); x.fillStyle = '#fff'; fit(x, t, W - 60, 52, 600); x.fillText(t, L + 56, y); y += 78; }
  y += 20; x.fillStyle = '#9ff2bb'; const tk = e.tracks.length > 4 ? `${e.tracks.length} tracks` : e.tracks.join('  ·  '); fit(x, tk, W, 48, 700); x.fillText(tk, L, y); y += 70;
  box(x, L, y, W, 210, 18, '#06200f', Y, 5); x.fillStyle = Y; font(x, 40, 700); x.fillText('Watch the full video', L + 40, y + 74); x.fillStyle = '#fff'; const ch = e.channel || 'On our channel'; fit(x, ch, W - 80, 76, 800); x.fillText(ch, L + 40, y + 160);
  return c;
}
export const png = (c) => new Promise((r) => c.toBlob(r, 'image/png'));
