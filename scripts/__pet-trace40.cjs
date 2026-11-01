// 推送链路追踪：渲染层挂 pet.onEvent 监听 → 手动 update skin → 看渲染层是否收到事件与 DOM 变化
const WebSocket = require('ws');

const timer = setTimeout(() => { console.log('GLOBAL TIMEOUT'); process.exit(2); }, 120000);
process.on('exit', () => clearTimeout(timer));

let msgId = 0;
const pending = new Map();
let browserWs = null;

const sendBrowser = (method, params, sessionId) =>
  new Promise((resolve) => {
    const id = ++msgId;
    pending.set(id, resolve);
    browserWs.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
  });

(async () => {
  const version = await fetch('http://127.0.0.1:9223/json/version').then((r) => r.json());
  browserWs = new WebSocket(version.webSocketDebuggerUrl, { maxPayload: 64 * 1024 * 1024 });
  browserWs.on('message', (data) => {
    const m = JSON.parse(data.toString());
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  });
  await new Promise((r) => browserWs.once('open', r));
  const targets = await fetch('http://127.0.0.1:9223/json').then((r) => r.json());
  const pet = targets.find((t) => t.type === 'page' && t.url.includes('kkDesktopRoute'));
  const { result } = await sendBrowser('Target.attachToTarget', { targetId: pet.id, flatten: true });
  const sessionId = result.sessionId;
  const evalPage = async (expression) => {
    const resp = await sendBrowser('Runtime.evaluate', { expression, returnByValue: true }, sessionId);
    return resp.result?.result?.value;
  };
  // 渲染层装钩子（window.electron.pet.onEvent 的原生 ipcRenderer.on 无法旁挂——用记录器验证 onEvent 通道）
  await evalPage(`(() => { window.__petEvents = []; window.electron?.pet.onEvent((p) => window.__petEvents.push(JSON.stringify(p).slice(0, 80))); return 'hooked'; })()`);
  // 触发 settings 推送（发空 update 走 handler 推送）
  const resp = await fetch('http://127.0.0.1:13114/api/ai/petDesktop/settings/update', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ skin: 'orb' }) }).then((r) => r.json());
  console.log('update 返回 skin:', resp.settings.skin);
  await new Promise((r) => setTimeout(r, 2000));
  console.log('渲染层收到事件数:', await evalPage(`window.__petEvents.length`));
  console.log('事件样例:', await evalPage(`JSON.stringify(window.__petEvents.slice(0, 3))`));
  console.log('渲染后形态:', await evalPage(`(() => { const layer=[...document.querySelectorAll('div')].find(d=>getComputedStyle(d).zIndex==='10'); return JSON.stringify({ w: layer?Math.round(layer.getBoundingClientRect().width):0, winW: innerWidth }); })()`));
  process.exit(0);
})().catch((e) => { console.log('ERR', e.message); process.exit(1); });
