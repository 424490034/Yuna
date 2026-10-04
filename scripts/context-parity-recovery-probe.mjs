#!/usr/bin/env node
/**
 * T8 R2 溢出自愈探针：注入小窗口 → 发送（预期溢出错误→自动压缩→重试）→ 断言恢复成功事件/最终成功 → 恢复设置。
 * 用法：node scripts/context-parity-recovery-probe.mjs <modelEntryId> <windowTokens>
 */
import { readFileSync } from 'fs';

const SERVE_PORT = 13114;
const WIN_ID = 'ide-probe-parity';

const entryId = process.argv[2];
const windowValue = Number(process.argv[3] ?? 12000);
if (!entryId) {
  console.error(JSON.stringify({ error: '用法: node context-parity-recovery-probe.mjs <modelEntryId> <windowTokens>' }));
  process.exit(1);
}

/** RPC 直发 */
async function rpc(url, body) {
  const resp = await fetch(`http://127.0.0.1:${SERVE_PORT}/api${url}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return resp.json();
}

/** 读 settings */
async function readSettings() {
  const r = await rpc('/ide/settings/rpc', { action: 'get', yunaWinId: WIN_ID });
  return r.settings ?? {};
}

/** 注入窗口上限（返回原值） */
async function injectWindow(value) {
  const settings = await readSettings();
  const entries = settings?.models?.entries;
  const idx = (entries ?? []).findIndex((e) => e?.id === entryId);
  if (idx < 0) throw new Error(`条目不存在: ${entryId}`);
  const original = entries[idx].contextWindowTokens ?? null;
  await rpc('/ide/settings/rpc', {
    action: 'set',
    settings: {
      models: {
        ...settings.models,
        entries: entries.map((e, i) => (i === idx ? { ...e, contextWindowTokens: value } : e)),
      },
    },
    yunaWinId: WIN_ID,
  });
  return original;
}

// info 1. 注入小窗口
const original = await injectWindow(windowValue);
console.log(JSON.stringify({ step: 'inject', windowValue, original }));

// info 2. 复用已有长历史线程（含 usage 锚 32k tokens 的线程）
const threadId = 'thread-1791043261185-72b8bb';
const prior = await rpc('/ide/chat/rpc', { action: 'threads:messages', args: [threadId], yunaWinId: WIN_ID });
const priorCount = (prior.messages ?? []).length;
console.log(JSON.stringify({ step: 'reuse-thread', threadId, priorCount }));

// info 3. 发送（预期：32k system+历史 超出 12k 窗口 → provider 溢出错误 → 自动压缩 → 重试）
const sendResp = await rpc('/ide/chat/rpc', {
  action: 'chat:send',
  args: [{ threadId, text: '请只回答一个词：pong。不要执行任何工具。', mode: 'agent', modelId: entryId }],
  yunaWinId: WIN_ID,
});
if (!sendResp.ok) throw new Error(`chat:send 失败: ${sendResp.error}`);
console.log(JSON.stringify({ step: 'send', ok: true }));

// info 4. 轮询（最长 150s）：等**新的** assistant 带 usage 落库（恢复成功标志；基线=发送前消息数）
let finalAssistant = null;
let finalCount = priorCount;
for (let i = 0; i < 75; i++) {
  await new Promise((r) => setTimeout(r, 2000));
  const msgs = await rpc('/ide/chat/rpc', { action: 'threads:messages', args: [threadId], yunaWinId: WIN_ID });
  const list = msgs.messages ?? [];
  finalCount = list.length;
  if (list.length > priorCount) {
    const last = [...list].reverse().find((m) => m.role === 'assistant');
    if (last?.usage) {
      finalAssistant = last;
      break;
    }
    // info 新消息出现但无 usage：失败态消息（failed 落库）→ 取出供断言
    if (last && i > 20) {
      finalAssistant = last;
      break;
    }
  }
}

// info 5. 恢复设置
await injectWindow(original);
console.log(JSON.stringify({ step: 'restore', original }));

// info 6. 断言
const text = typeof finalAssistant?.content === 'string'
  ? finalAssistant.content
  : JSON.stringify(finalAssistant?.content ?? '');
console.log(JSON.stringify({
  step: 'assert',
  recovered: !!finalAssistant?.usage,
  messageCount: finalCount,
  priorCount,
  usage: finalAssistant?.usage ?? null,
  preview: text.slice(0, 250),
}, null, 2));
