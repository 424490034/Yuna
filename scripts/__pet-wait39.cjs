// 等待调试会话就绪 + 开窗 + 等挂载
const WebSocket = require('ws');

const rootCount = () =>
  new Promise((resolve) => {
    fetch('http://127.0.0.1:9223/json').then((r) => r.json()).then((targets) => {
      const pet = targets.find((t) => t.type === 'page' && t.url.includes('kkDesktopRoute'));
      if (!pet) { resolve(-1); return; }
      const ws = new WebSocket(pet.webSocketDebuggerUrl, { maxPayload: 16 * 1024 * 1024 });
      const t2 = setTimeout(() => { ws.terminate(); resolve(-2); }, 8000);
      ws.on('open', () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: `document.getElementById('root')?.children.length ?? 0`, returnByValue: true } })));
      ws.on('message', (d) => { const m = JSON.parse(d.toString()); if (m.id === 1) { clearTimeout(t2); ws.close(); resolve(m.result?.result?.value ?? 0); } });
      ws.on('error', () => { clearTimeout(t2); resolve(-3); });
    }).catch(() => resolve(-4));
  });

(async () => {
  const deadline = Date.now() + 8 * 60 * 1000;
  while (Date.now() < deadline) {
    try { await fetch('http://127.0.0.1:13114/api/ai/petDesktop/status', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(3000) }); break; } catch { await new Promise((r) => setTimeout(r, 4000)); }
  }
  console.log('SERVER UP');
  await fetch('http://127.0.0.1:13114/api/ai/petDesktop/open', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  while (Date.now() < deadline) {
    const n = await rootCount();
    if (n > 0) { console.log('MOUNTED'); process.exit(0); }
    await new Promise((r) => setTimeout(r, 8000));
  }
  console.log('NOT MOUNTED');
  process.exit(1);
})();
