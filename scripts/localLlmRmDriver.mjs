/**
 * 实机验收驱动 v2：在 IDE 渲染页内直接调用页面自身的 localLlmApi 契约方法。
 *
 * 用法：node scripts/localLlmRmDriver.mjs --call <apiMethod> <jsonArgs> [waitMs]
 * 例：  node scripts/localLlmRmDriver.mjs --call reChat '{"messages":[{"role":"user","content":"你好"}]}' 5000
 *
 * 原理：通过 preload 暴露的 require（nodeIntegration 开启）动态导入打包渲染层
 * localLlmApi 模块？不可行（dev 模块未暴露）。改为直接 HTTP：从渲染层读取 servePort
 * 后调用 /api<route>，body 采用 { args: [...] } 信封与主进程 handler 约定一致。
 */
const CDP = 'http://127.0.0.1:9323';
const mode = process.argv[2];
const apiPath = process.argv[3];
const argsJson = process.argv[4] ?? '[]';
const waitMs = Number(process.argv[5] ?? 200);
if (mode !== '--call' || !apiPath) {
  console.error('usage: localLlmRmDriver.mjs --call /local-llm/xxx "[argsJson]" [waitMs]');
  process.exit(1);
}

const targets = await fetch(`${CDP}/json/list`).then((r) => r.json());
const page = targets.find(
  (t) => t.type === 'page' && (t.title === 'Yuna IDE' || String(t.url).includes('/packages/ide/')),
);
if (!page) {
  console.error('NO_IDE_PAGE');
  process.exit(2);
}

const expression = `(async () => {
  try {
    // info 直连主进程 nodeServer（dev 端口 13115，被占时 +1 回退，可用 RM_PORT 覆盖）
    const port = ${process.env.RM_PORT ?? 13115};
    const r = await fetch('http://127.0.0.1:' + port + '/api${apiPath}', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(${argsJson}),
    });
    const t = await r.text();
    return JSON.stringify({ status: r.status, text: t.slice(0, 6000) });
  } catch (error) {
    return JSON.stringify({ error: String(error).slice(0, 200) });
  }
})()`;

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.onopen = resolve;
  ws.onerror = () => reject(new Error('WS_FAIL'));
});
ws.send(
  JSON.stringify({
    id: 1,
    method: 'Runtime.evaluate',
    params: { expression, awaitPromise: true, returnByValue: true },
  }),
);
const result = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('EVAL_TIMEOUT')), 120000);
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id === 1) {
      clearTimeout(timer);
      resolve(msg);
    }
  };
});
ws.close();
const value = result?.result?.result?.value;
if (value === undefined) {
  console.error('EVAL_EMPTY', JSON.stringify(result).slice(0, 600));
  process.exit(3);
}
const parsed = JSON.parse(value);
console.log(`STATUS ${parsed.status}`);
console.log(parsed.text);
if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
