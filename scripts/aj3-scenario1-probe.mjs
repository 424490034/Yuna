#!/usr/bin/env node
/**
 * AJ3 场景 1 探针：WS-U thinking-presence padding 端到端。
 * 流程：建线程（思考关）→ T1 → 开思考 → T2 → 读回两轮消息 → 断言 wire 补齐。
 * 前置：mock 中转已就绪 :18790，默认模型 ocm-aj3-mock-deepseek-v4-flash（思考关）。
 * 用法：node scripts/aj3-scenario1-probe.mjs
 */

const SERVE_PORT = 13114;
const WIN_ID = 'ide-probe-aj3';
const ENTRY = 'ocm-aj3-mock-deepseek-v4-flash';

async function rpc(url, body) {
  const resp = await fetch(`http://127.0.0.1:${SERVE_PORT}/api${url}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return resp.json();
}

async function readSettings() {
  return (await rpc('/ide/settings/rpc', { action: 'get', yunaWinId: WIN_ID })).settings ?? {};
}
async function writeSettings(patch) {
  const r = await rpc('/ide/settings/rpc', { action: 'set', settings: patch, yunaWinId: WIN_ID });
  if (!r.ok) throw new Error(`set 失败: ${JSON.stringify(r)}`);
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

/** 提取消息里的 thinking/reasoning 块存在性 */
function hasReasoning(msg) {
  if (typeof msg?.content !== 'string') return false;
  try {
    const parsed = JSON.parse(msg.content);
    return Array.isArray(parsed?.reasoning) && parsed.reasoning.length > 0;
  } catch {
    return false;
  }
}

const out = { scenario: 'ws-u-padding', steps: [] };

// T1：思考关
const cr = await rpc('/ide/chat/rpc', { action: 'threads:create', args: [], yunaWinId: WIN_ID });
const threadId = cr.id;
out.threadId = threadId;
await rpc('/ide/chat/rpc', { action: 'threads:setModelId', args: [threadId, ENTRY], yunaWinId: WIN_ID });
await rpc('/ide/chat/rpc', { action: 'chat:send', args: [{ threadId, text: 'T1：用一句话回答 1+1 等于几。', mode: 'agent', modelId: ENTRY }], yunaWinId: WIN_ID });
const t1 = await pollStable(threadId, 2);
const t1Assistant = [...t1.messages].reverse().find((m) => m.role === 'assistant');
out.T1 = { count: t1.count, assistantHasReasoning: hasReasoning(t1Assistant), lastText: t1Assistant?.content?.slice(0, 120) ?? '' };

// 开思考
const settings = await readSettings();
await writeSettings({
  models: { ...(settings.models ?? {}), thinkingByModelId: { ...(settings.models?.thinkingByModelId ?? {}), [ENTRY]: 'max' } },
});
out.steps.push({ step: 'thinking-on', ok: true });

// T2：思考开（窗口内含 T1 无思考 assistant 轮 → 应触发补占位）
await rpc('/ide/chat/rpc', { action: 'chat:send', args: [{ threadId, text: 'T2：再回答 2+2 等于几。', mode: 'agent', modelId: ENTRY }], yunaWinId: WIN_ID });
const t2 = await pollStable(threadId, t1.count + 2);
const t2Assistant = [...t2.messages].reverse().find((m) => m.role === 'assistant');
out.T2 = { count: t2.count, assistantHasReasoning: hasReasoning(t2Assistant), lastText: t2Assistant?.content?.slice(0, 120) ?? '' };

out.verdict = {
  t1NoThinkingStored: out.T1.assistantHasReasoning === false,
  t2Completed: out.T2.assistantHasReasoning === true,
  note: '补齐证据看 wire dump #2 的 assistantTurnsWithThinking（应为 1，落库消息无 thinking）',
};
console.log(JSON.stringify(out, null, 2));
