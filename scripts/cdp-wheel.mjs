/**
 * CDP 真实滚轮派发（实机验证用）：node scripts/cdp-wheel.mjs <x> <y> <deltaY> [times]
 */
import WebSocket from 'ws';

const x = Number(process.argv[2] ?? 200);
const y = Number(process.argv[3] ?? 500);
const deltaY = Number(process.argv[4] ?? 400);
const times = Number(process.argv[5] ?? 1);

const list = await fetch('http://127.0.0.1:9223/json/list').then((r) => r.json());
const pages = list.filter((t) => t.type === 'page' && t.url.includes('ide.html'));
const page = pages.find((t) => t.url.includes('surface=editor')) ?? pages[pages.length - 1];
const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false });
let id = 0;
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const mid = ++id;
    const onMsg = (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.id === mid) {
        ws.off('message', onMsg);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    };
    ws.on('message', onMsg);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });

ws.on('open', async () => {
  try {
    for (let i = 0; i < times; i += 1) {
      await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY, pointerType: 'mouse' });
      await new Promise((r) => setTimeout(r, 120));
    }
    console.log(JSON.stringify({ ok: true, x, y, deltaY, times }));
  } catch (e) {
    console.error('ERR', e.message);
  } finally {
    ws.close();
    process.exit(0);
  }
});
