#!/usr/bin/env node
/**
 * T7 CDP 探针：直连主进程 Inspector（:9230）eval JS 片段并输出结果。
 * 用法：node scripts/inspector-eval.mjs "<js 表达式>"
 * 每次调用独立连接、执行后立即退出（不污染目标进程）。
 */

import { readFileSync } from 'fs';
import WebSocket from 'ws';

const rawArg = process.argv[2];
if (!rawArg) {
  console.error(JSON.stringify({ error: '缺少表达式参数（内联 js 或 @文件路径）' }));
  process.exit(1);
}
// info @前缀从文件读表达式（规避 shell 转义链路），支持 --arg 追加参数透传
const expr = rawArg.startsWith('@') ? readFileSync(rawArg.slice(1), 'utf8') : rawArg;

// info Inspector ws endpoint 每次 /json/list 动态获取（端口可经 YUNA_DEBUG_INSPECT_PORT 覆盖）
const INSPECT_PORT = process.env.YUNA_DEBUG_INSPECT_PORT || '9230';
const list = await fetch(`http://127.0.0.1:${INSPECT_PORT}/json/list`).then((r) => r.json());
const target = list.find((t) => t.type === 'node');
if (!target?.webSocketDebuggerUrl) {
  console.error(JSON.stringify({ error: 'Inspector node target 不存在', list: list.map((t) => t.title) }));
  process.exit(1);
}

const ws = new WebSocket(target.webSocketDebuggerUrl);
const timer = setTimeout(() => {
  console.error(JSON.stringify({ error: 'eval 超时 15s' }));
  process.exit(1);
}, 15000);

ws.on('open', () => {
  ws.send(JSON.stringify({
    id: 1,
    method: 'Runtime.evaluate',
    params: { expression: expr, returnByValue: true, awaitPromise: true },
  }));
});

ws.on('message', (raw) => {
  const msg = JSON.parse(raw.toString());
  if (msg.id !== 1) {
    return;
  }
  clearTimeout(timer);
  const r = msg.result;
  if (r?.exceptionDetails) {
    console.log(JSON.stringify({ error: r.exceptionDetails.text, detail: r.exceptionDetails.exception?.description ?? '' }));
  } else {
    console.log(JSON.stringify({ result: r?.result?.value ?? null }));
  }
  ws.close();
  process.exit(0);
});

ws.on('error', (err) => {
  clearTimeout(timer);
  console.error(JSON.stringify({ error: err.message }));
  process.exit(1);
});
