#!/usr/bin/env node
/**
 * V3.2 warn 路径补测脚本：经 nodeServer HTTP RPC 驱动 agent 轮次。
 * 流程：注入窗口 → 建线程 → chat:send（mode:'agent'）→ 轮询 threads:messages → 恢复窗口 → 输出断言结果。
 * 用法：node scripts/context-gov-warn-probe.mjs
 */

const SERVE_PORT = 13114;
const WIN_ID = 'ide-probe-warn';

/** RPC 直发（nodeServer POST） */
async function rpc(url, body) {
  const resp = await fetch(`http://127.0.0.1:${SERVE_PORT}/api${url}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return resp.json();
}

/** 读 settings（含 models.entries） */
async function readSettings() {
  const r = await rpc('/ide/settings/rpc', { action: 'get', yunaWinId: WIN_ID });
  return r.settings ?? {};
}

/** 写 settings 部分补丁 */
async function writeSettings(patch) {
  const r = await rpc('/ide/settings/rpc', { action: 'set', settings: patch, yunaWinId: WIN_ID });
  if (!r.ok) {
    throw new Error(`settings set 失败: ${r.error}`);
  }
}

/** 注入窗口上限到指定条目（返回原值供恢复） */
async function injectWindow(entryId, windowValue) {
  const settings = await readSettings();
  const entries = settings?.models?.entries;
  if (!Array.isArray(entries)) {
    throw new Error('models.entries 不存在');
  }
  const idx = entries.findIndex((e) => e?.id === entryId);
  if (idx < 0) {
    throw new Error(`条目不存在: ${entryId}（现有: ${entries.map((e) => e?.id).join(', ')}）`);
  }
  const original = entries[idx].contextWindowTokens ?? null;
  await writeSettings({
    models: {
      ...settings.models,
      entries: entries.map((e, i) =>
        i === idx ? { ...e, contextWindowTokens: windowValue } : e,
      ),
    },
  });
  return original;
}

/** 主流程 */
const entryId = process.argv[2];
const windowValue = Number(process.argv[3] ?? 45000);
const promptText = process.argv[4] ?? '请输出你 system 提示中与上下文预算相关的告警块原文（如有）。不要执行其他操作。';

if (!entryId) {
  console.error(JSON.stringify({ error: '用法: node context-gov-warn-probe.mjs <modelEntryId> [windowTokens] [promptText]' }));
  process.exit(1);
}

// info 1. 注入窗口
const originalWindow = await injectWindow(entryId, windowValue);
console.log(JSON.stringify({ step: 'inject', entryId, windowValue, originalWindow }));

// info 2. 建干净线程
const createResp = await rpc('/ide/chat/rpc', {
  action: 'threads:create',
  args: [],
  yunaWinId: WIN_ID,
});
if (!createResp.ok) {
  throw new Error(`threads:create 失败: ${createResp.error}`);
}
const threadId = createResp.id;
console.log(JSON.stringify({ step: 'create', threadId }));

// info 3. 设置线程模型
await rpc('/ide/chat/rpc', {
  action: 'threads:setModelId',
  args: [threadId, entryId],
  yunaWinId: WIN_ID,
});

// info 4. 发送 agent 轮
const sendResp = await rpc('/ide/chat/rpc', {
  action: 'chat:send',
  args: [{ threadId, text: promptText, mode: 'agent', modelId: entryId }],
  yunaWinId: WIN_ID,
});
if (!sendResp.ok) {
  // 失败即恢复窗口
  await injectWindow(entryId, originalWindow);
  throw new Error(`chat:send 失败: ${sendResp.error}`);
}
console.log(JSON.stringify({ step: 'send', ok: true }));

// info 5. 轮询消息（最长 120s）
let assistantText = '';
for (let i = 0; i < 60; i++) {
  await new Promise((r) => setTimeout(r, 2000));
  const msgs = await rpc('/ide/chat/rpc', {
    action: 'threads:messages',
    args: [threadId],
    yunaWinId: WIN_ID,
  });
  const messages = msgs.messages ?? [];
  const assistant = [...messages].reverse().find((m) => m.role === 'assistant');
  if (assistant?.content) {
    assistantText = typeof assistant.content === 'string'
      ? assistant.content
      : JSON.stringify(assistant.content);
    if (i > 3) break; // 首次出现后再多采两轮确认稳定
  }
}

// info 6. 恢复窗口
await injectWindow(entryId, originalWindow);
console.log(JSON.stringify({ step: 'restore', originalWindow }));

// info 7. 断言输出
const hasWarn = assistantText.includes('接近模型上下文窗口的 60%');
const hasIndex = assistantText.includes('【可用技能】') || assistantText.includes('正文超出注入预算');
console.log(JSON.stringify({
  step: 'assert',
  threadId,
  hasWarn,
  hasIndex,
  preview: assistantText.slice(0, 600),
}, null, 2));
