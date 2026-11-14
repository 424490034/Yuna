/**
 * CDP Runtime.evaluate 便捷探针（start:debug:ide 实机验证用）
 * 用法: node scripts/cdp-eval.mjs '<js expression>' [--await]
 * 表达式在 IDE 主窗口页面上下文执行；--await 等待 Promise
 */
import WebSocket from 'ws';

const arg = process.argv[2] ?? '';
const awaitPromise = process.argv.includes('--await');
const list = await fetch('http://127.0.0.1:9223/json/list').then((r) => r.json());
const pages = list.filter((t) => t.type === 'page' && t.url.includes('ide.html'));
// 优先 editor surface / 带 projectPath 的新窗口（workspace:openPath 打开的目标）
const page =
  pages.find((t) => t.url.includes('surface=editor')) ??
  pages.find((t) => t.url.includes('projectPath=')) ??
  pages[pages.length - 1];
if (!page) {
  console.error('IDE page target not found');
  process.exit(2);
}
const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false });
let id = 0;
const send = (method, params) =>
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
    let expression = arg;
    if (arg.startsWith('@')) {
      const { readFile } = await import('node:fs/promises');
      expression = await readFile(arg.slice(1), 'utf-8');
    }
    const result = await send('Runtime.evaluate', {
      expression,
      awaitPromise,
      returnByValue: true,
      userGesture: true,
    });
    if (result.exceptionDetails) {
      console.error('EXCEPTION:', JSON.stringify(result.exceptionDetails, null, 2));
      process.exitCode = 1;
    } else {
      console.log(JSON.stringify(result.result.value ?? result.result, null, 2));
    }
  } catch (e) {
    console.error('ERROR:', e.message);
    process.exitCode = 1;
  } finally {
    ws.close();
    process.exit(process.exitCode ?? 0);
  }
});
