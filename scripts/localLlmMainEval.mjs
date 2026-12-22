/**
 * 实机测试直连主进程：通过 --inspect 在 Electron 主进程内执行表达式。
 *
 * 用法：node scripts/localLlmMainEval.mjs "<expression>"
 * 前提：实例以 `--inspect=9331` 启动（端口可经 YUNA_RM_INSPECT 覆盖）。
 * 说明：主进程可直接 require dist 内的服务运行时，走真实的
 *      nodeServer handler 链路（与渲染层 axios 命中的是同一处理函数）。
 */
const expr = process.argv[2];
const port = process.env.YUNA_RM_INSPECT ?? '9331';

// 用原生 http 拉取 inspector 目标列表，避免全局 fetch 走代理
function getJson(url) {
  return new Promise((resolve, reject) => {
    const http = require('node:http');
    http
      .get(url, (res) => {
        let d = '';
        res.on('data', (c) => (d += c));
        res.on('end', () => {
          try {
            resolve(JSON.parse(d));
          } catch {
            reject(new Error('BAD_JSON ' + d.slice(0, 100)));
          }
        });
      })
      .on('error', reject);
  });
}

const list = await getJson(`http://127.0.0.1:${port}/json/list`);
const main = list.find((t) => String(t.url).includes('main.js')) ?? list[0];
if (!main) {
  console.log('NO_MAIN_TARGET');
  process.exit(2);
}

const ws = new WebSocket(main.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.onopen = resolve;
  ws.onerror = () => reject(new Error('WS_FAIL'));
});
ws.send(
  JSON.stringify({
    id: 1,
    method: 'Runtime.evaluate',
    params: { expression: expr, returnByValue: true, awaitPromise: true },
  }),
);
const msg = await new Promise((resolve) => {
  const timer = setTimeout(() => resolve({ timeout: true }), 120000);
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id === 1) {
      clearTimeout(timer);
      resolve(m);
    }
  };
});
ws.close();
if (msg.timeout) {
  console.log('EVAL_TIMEOUT');
  process.exit(3);
}
const v = msg?.result?.result;
if (msg?.result?.exceptionDetails) {
  console.log('EVAL_ERROR', JSON.stringify(msg.result.exceptionDetails.exception ?? {}).slice(0, 400));
} else if (typeof v?.value === 'string') {
  console.log(v.value);
} else {
  console.log(JSON.stringify(v?.value ?? v).slice(0, 3000));
}
