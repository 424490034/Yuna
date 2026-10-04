#!/usr/bin/env node
/**
 * T8 CDP 探针：R1 usage 锚回写 + R4 轮末压缩验证。
 * 流程：建线程 → chat:send（mode:'agent'）→ 轮询回读最后 assistant 消息 usage 字段 + 消息条数对照。
 * 用法：node scripts/context-parity-probe.mjs <modelEntryId>
 */
import { readFileSync } from 'fs';

const SERVE_PORT = 13114;
const WIN_ID = 'ide-probe-parity';

const entryId = process.argv[2];
if (!entryId) {
  console.error(JSON.stringify({ error: '用法: node context-parity-probe.mjs <modelEntryId> [prompt]' }));
  process.exit(1);
}
const promptText =
  process.argv[3] ?? '请只回答一个词：ping。不要执行任何工具。';

/** RPC 直发（nodeServer POST） */
async function rpc(url, body) {
  const resp = await fetch(`http://127.0.0.1:${SERVE_PORT}/api${url}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return resp.json();
}

// info 1. 建干净线程
const createResp = await rpc('/ide/chat/rpc', { action: 'threads:create', args: [], yunaWinId: WIN_ID });
if (!createResp.ok) throw new Error(`threads:create 失败: ${createResp.error}`);
const threadId = createResp.id;
console.log(JSON.stringify({ step: 'create', threadId }));

// info 2. 发送 agent 轮
const sendResp = await rpc('/ide/chat/rpc', {
  action: 'chat:send',
  args: [{ threadId, text: promptText, mode: 'agent', modelId: entryId }],
  yunaWinId: WIN_ID,
});
if (!sendResp.ok) throw new Error(`chat:send 失败: ${sendResp.error}`);

// info 3. 轮询（最长 90s）：等 assistant 落库且 usage 出现
let messages = [];
let assistant = null;
for (let i = 0; i < 45; i++) {
  await new Promise((r) => setTimeout(r, 2000));
  const msgs = await rpc('/ide/chat/rpc', { action: 'threads:messages', args: [threadId], yunaWinId: WIN_ID });
  messages = msgs.messages ?? [];
  const last = [...messages].reverse().find((m) => m.role === 'assistant');
  if (last?.usage || (last?.content && i > 4)) {
    assistant = last;
    if (last?.usage) break;
  }
}

// info 4. 断言输出
const text = typeof assistant?.content === 'string'
  ? assistant.content
  : JSON.stringify(assistant?.content ?? '');
console.log(JSON.stringify({
  step: 'assert',
  threadId,
  messageCount: messages.length,
  hasUsage: !!assistant?.usage,
  usage: assistant?.usage ?? null,
  preview: text.slice(0, 200),
}, null, 2));
