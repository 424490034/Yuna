/**
 * 用 CDP Input 域派发真实按键（trusted 事件）
 */
import WebSocket from 'ws';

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

const key = process.argv[2] ?? 'Enter';
ws.on('open', async () => {
  try {
    await send('Input.insertText', { text: '' });
    // keyDown + keyUp
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
    console.log('sent real Enter');
  } catch (e) {
    console.error('ERR', e.message);
  } finally {
    ws.close();
    process.exit(0);
  }
});
