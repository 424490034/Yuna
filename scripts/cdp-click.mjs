/**
 * CDP 真实点击（Input.dispatchMouseEvent）
 * 用法: node scripts/cdp-click.mjs <selector或dataKey> [right]
 * dataKey 形式: key:main:exp-t4/t4-file.txt
 */
import WebSocket from 'ws';

const target = process.argv[2] ?? '';
const right = process.argv.includes('--right');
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
      if (msg.id === mid) { ws.off('message', onMsg); msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result); }
    };
    ws.on('message', onMsg);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });

const findRect = `
  (() => {
    let el = null;
    if (${JSON.stringify(target.startsWith('key:'))}) {
      const k = ${JSON.stringify(target.slice(4))};
      el = [...document.querySelectorAll('[data-key]')].find((e) => e.getAttribute('data-key') === k);
    } else {
      el = document.querySelector(${JSON.stringify(target)});
    }
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x + Math.min(40, r.width / 2), y: r.y + r.height / 2 };
  })()
`;

ws.on('open', async () => {
  try {
    const rect = (await send('Runtime.evaluate', { expression: findRect, returnByValue: true })).result.value;
    if (!rect) { console.log('element-not-found'); process.exit(2); }
    const base = { x: rect.x, y: rect.y, button: right ? 'right' : 'left', clickCount: 1, pointerType: 'mouse' };
    await send('Input.dispatchMouseEvent', { ...base, type: 'mousePressed' });
    await send('Input.dispatchMouseEvent', { ...base, type: 'mouseReleased' });
    if (right) {
      await send('Input.dispatchMouseEvent', { ...base, type: 'mousePressed', button: 'right' });
      await send('Input.dispatchMouseEvent', { ...base, type: 'mouseReleased', button: 'right' });
    }
    console.log(JSON.stringify(rect));
  } catch (e) {
    console.error('ERR', e.message);
    process.exitCode = 1;
  } finally {
    ws.close();
    process.exit(process.exitCode ?? 0);
  }
});
