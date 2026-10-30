#!/usr/bin/env node
/**
 * AJ3 场景 2 探针 v3：稳健轮询（消息数连续 3 轮稳定才算完成）+ 完整证据采集。
 * 当前预算已注入 0.0001（Inspector 已核实运行实例可见）。
 * 用法：node scripts/aj3-cost-gate-probe3.mjs [modelEntryId]
 */

const SERVE_PORT = 13114;
const WIN_ID = 'ide-probe-aj3';

async function rpc(url, body) {
  const resp = await fetch(`http://127.0.0.1:${SERVE_PORT}/api${url}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return resp.json();
}

/** 稳健轮询：连续 3 次采样消息数不变且 >= minCount 视为完成 */
async function pollStable(threadId, minCount, maxSecs = 120) {
  let lastCount = -1;
  let stable = 0;
  let messages = [];
  for (let i = 0; i < (maxSecs * 1000) / 2500; i++) {
    await new Promise((r) => setTimeout(r, 2500));
    const msgs = await rpc('/ide/chat/rpc', { action: 'threads:messages', args: [threadId], yunaWinId: WIN_ID });
    messages = msgs.messages ?? [];
    if (messages.length >= minCount && messages.length === lastCount) {
      stable += 1;
      if (stable >= 3) {
        break;
      }
    } else {
      stable = 0;
      lastCount = messages.length;
    }
  }
  return { messages, count: messages.length };
}

const entryId = process.argv[2] ?? 'ocm-custom-custom54-deepseek-v4-flash';
const out = { scenario: 'ws-x-v3', steps: [] };

// T1（预期放行：已耗 0）
const cr = await rpc('/ide/chat/rpc', { action: 'threads:create', args: [], yunaWinId: WIN_ID });
const threadId = cr.id;
out.threadId = threadId;
await rpc('/ide/chat/rpc', { action: 'threads:setModelId', args: [threadId, entryId], yunaWinId: WIN_ID });
await rpc('/ide/chat/rpc', { action: 'chat:send', args: [{ threadId, text: '用一句话介绍你自己。', mode: 'agent', modelId: entryId }], yunaWinId: WIN_ID });
const t1 = await pollStable(threadId, 2);
const t1Texts = t1.messages.map((m) => (typeof m.content === 'string' ? m.content.slice(0, 150) : JSON.stringify(m.content).slice(0, 150)));
out.T1 = { count: t1.count, texts: t1Texts };

// T2（预期拦截：T1 已耗 ~0.001 >= 0.0001）
await rpc('/ide/chat/rpc', { action: 'chat:send', args: [{ threadId, text: '再介绍一次你的能力清单。', mode: 'agent', modelId: entryId }], yunaWinId: WIN_ID });
const t2 = await pollStable(threadId, t1.count + 2);
const t2Texts = t2.messages.slice(t1.count).map((m) => (typeof m.content === 'string' ? m.content.slice(0, 300) : JSON.stringify(m.content).slice(0, 300)));
out.T2 = { count: t2.count, newTexts: t2Texts };

console.log(JSON.stringify(out, null, 2));
