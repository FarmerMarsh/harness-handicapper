// v111 (Marshall, Dec 30): talks to OBS Studio on the same computer through its built-in WebSocket server, so the recording
// view can start the recording, run the chapter clock from it and switch scenes as the cards change.
// The password is typed by him, stays in this browser, and is only ever sent (hashed) to 127.0.0.1.
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const sha = async (s) => b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
export const OBS_WHY = {
  auth: "OBS didn't accept the password. Copy it again from Tools > WebSocket Server Settings.",
  none: "Couldn't reach OBS. Check that OBS is open, its WebSocket server is on, and Chrome is allowed to connect to apps on this device.",
};
// on: { state(s), record(state) }. state: 'on' | 'lost'. record: 'started' | 'paused' | 'resumed' | 'stopped'
export function obsConnect({ port = 4455, pw = '' }, on = {}) {
  return new Promise((yes, no) => {
    let ws, ready = false, id = 0; const wait = new Map();
    try { ws = new WebSocket(`ws://127.0.0.1:${+port || 4455}`); } catch { no(new Error(OBS_WHY.none)); return; }
    // long enough for him to answer Chrome's permission question
    const giveUp = setTimeout(() => { ws.close(); no(new Error(OBS_WHY.none)); }, 30000);
    const send = (op, d) => ws.send(JSON.stringify({ op, d }));
    const ask = (requestType, requestData) => new Promise((res, rej) => {
      if (ws.readyState !== 1) { rej(new Error('OBS is not connected.')); return; }
      const requestId = `hh${++id}`, t = setTimeout(() => { wait.delete(requestId); rej(new Error("OBS didn't answer.")); }, 8000);
      wait.set(requestId, (d) => { clearTimeout(t); if (d.requestStatus && d.requestStatus.result) res(d.responseData || {}); else rej(new Error((d.requestStatus && d.requestStatus.comment) || 'OBS refused that.')); });
      send(6, { requestType, requestId, ...(requestData ? { requestData } : {}) });
    });
    ws.onmessage = async (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; } const d = m.d || {};
      if (m.op === 0) { const a = d.authentication, auth = a ? await sha((await sha(pw + a.salt)) + a.challenge) : null; if (ws.readyState === 1) send(1, { rpcVersion: 1, eventSubscriptions: 64, ...(auth ? { authentication: auth } : {}) }); }
      else if (m.op === 2) { ready = true; clearTimeout(giveUp); yes({ ask, close: () => { on = {}; ws.close(); }, get live() { return ws.readyState === 1; } }); }
      else if (m.op === 7) { const f = wait.get(d.requestId); wait.delete(d.requestId); if (f) f(d); }
      else if (m.op === 5 && d.eventType === 'RecordStateChanged') { const s = String((d.eventData || {}).outputState || '').replace('OBS_WEBSOCKET_OUTPUT_', '').toLowerCase(); if (['started', 'paused', 'resumed', 'stopped'].includes(s) && on.record) on.record(s, String((d.eventData || {}).outputPath || '').split(/[\\/]/).pop()); }
    };
    ws.onclose = (e) => { clearTimeout(giveUp); if (!ready) no(new Error(e.code === 4009 ? OBS_WHY.auth : OBS_WHY.none)); else if (on.state) on.state('lost'); };
  });
}
export const obsScenes = async (o) => { const r = await o.ask('GetSceneList'); return (r.scenes || []).map((s) => s.sceneName).reverse(); };
