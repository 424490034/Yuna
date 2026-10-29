#!/usr/bin/env node
/**
 * AJ3 场景 1 探针 v2：跨通道制造「无思考 assistant 轮」+ 思考开请求 → padding 触发。
 * 流程：建线程 → setModelId=openai 通道（deepseek-v4-flash via customb2）→ T1（无思考块落库）
 *      → setModelId=mock anthropic 通道 + 思考 max → T2（窗口含 T1 无思考轮 → 应补占位）
 * 用法：node scripts/aj3-scenario1-v2.mjs
 */

const SERVE_PORT = 13114;
const WIN_ID = 'ide-probe-aj3';
const OPENAI_ENTRY = 'ocm-custom-customb2-deepseek-v4-flash';
const MOCK_ENTRY = 'ocm-aj3-mock-deepseek-v4-flash';

async function rpc(url, body) {
  const resp = await fetch(`http://127.0.0.1:${SERVE_PORT}/api${url}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return resp.json();
}

async function pollStable(threadId, minCount, maxSecs = 90) {
  let lastCount = -1;
  let stable = 0;
  let messages = [];
  for (let i = 0; i < (maxSecs * 1000) / 2000; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    const msgs = await rpc('/ide/chat/rpc', { action: 'threads:messages', args: [threadId], yunaWinId: WIN_ID });
    messages = msgs.messages ?? [];
    if (messages.length >= minCount && messages.length === lastCount) {
      stable += 1;
      if (stable >= 3) break;
    } else {
      stable = 0;
      lastCount = messages.length;
    }
  }
  return { messages, count: messages.length };
}

function hasReasoning(msg) {
  if (typeof msg?.content !== 'string') return false;
  try {
    const parsed = JSON.parse(msg.content);
    return Array.isArray(parsed?.reasoning) && parsed.reasoning.length > 0;
  } catch {
    return false;
  }
}

const out = { scenario: 'ws-u-padding-v2', steps: [] };

// T1：openai 通道（无思考块）
const cr = await rpc('/ide/chat/rpc', { action: 'threads:create', args: [], yunaWinId: WIN_ID });
const threadId = cr.id;
out.threadId = threadId;
await rpc('/ide/chat/rpc', { action: 'threads:setModelId', args: [threadId, OPENAI_ENTRY], yunaWinId: WIN_ID });
await rpc('/ide/chat/rpc', { action: 'chat:send', args: [{ threadId, text: 'T1：用一句话回答 1+1 等于几。', mode: 'agent', modelId: OPENAI_ENTRY }], yunaWinId: WIN_ID });
const t1 = await pollStable(threadId, 2);
const t1Assistant = [...t1.messages].reverse().find((m) => m.role === 'assistant');
out.T1 = { count: t1.count, assistantHasReasoning: hasReasoning(t1Assistant) };

// 切 mock 通道 + 思考 max → T2
await rpc('/ide/chat/rpc', { action: 'threads:setModelId', args: [threadId, MOCK_ENTRY], yunaWinId: WIN_ID });
const s = await rpc('/ide/settings/rpc', { action: 'get', yunaWinId: WIN_ID });
await rpc('/ide/settings/rpc', {
  action: 'set',
  settings: { models: { ...(s.settings?.models ?? {}), thinkingByModelId: { ...(s.settings?.models?.thinkingByModelId ?? {}), [MOCK_ENTRY]: 'max' } } },
  yunaWinId: WIN_ID,
});
await rpc('/ide/chat/rpc', { action: 'chat:send', args: [{ threadId, text: 'T2：再回答 2+2 等于几。', mode: 'agent', modelId: MOCK_ENTRY }], yunaWinId: WIN_ID });
const t2 = await pollStable(threadId, t1.count + 2);
const t2Assistant = [...t2.messages].reverse().find((m) => m.role === 'assistant');
out.T2 = { count: t2.count, assistantHasReasoning: hasReasoning(t2Assistant), lastText: t2Assistant?.content?.slice(0, 150) ?? '' };

console.log(JSON.stringify(out, null, 2));
