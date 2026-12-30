// v117 (Marshall, Dec 30): the video kit. One zip with every picture, the title, description, chapters and clip times, so
// nothing has to be saved one at a time and Claude Code gets the same file names every day. Files are stored, not compressed.
const TAB = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = TAB[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
// files: [[name, Blob | string]]
export async function zip(files, when = new Date()) {
  const enc = new TextEncoder(), parts = [], dir = [], time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1), date = ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  let at = 0;
  for (const [name, body] of files) {
    const nm = enc.encode(name), data = typeof body === 'string' ? enc.encode(body) : new Uint8Array(await body.arrayBuffer()), c = crc(data);
    const head = (sig, extra) => { const h = new DataView(new ArrayBuffer(extra ? 46 : 30)); let o = 0; const u16 = (v) => { h.setUint16(o, v, true); o += 2; }, u32 = (v) => { h.setUint32(o, v, true); o += 4; };
      u32(sig); if (extra) u16(20); u16(20); u16(0x0800); u16(0); u16(time); u16(date); u32(c); u32(data.length); u32(data.length); u16(nm.length); u16(0); if (extra) { u16(0); u16(0); u16(0); u32(0); u32(at); } return new Uint8Array(h.buffer); };
    parts.push(head(0x04034b50, false), nm, data); dir.push(head(0x02014b50, true), nm); at += 30 + nm.length + data.length;
  }
  const size = dir.reduce((a, x) => a + x.length, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, at, true);
  return new Blob([...parts, ...dir, new Uint8Array(e.buffer)], { type: 'application/zip' });
}
