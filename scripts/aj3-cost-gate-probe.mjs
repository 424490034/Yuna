#!/usr/bin/env node
/**
 * AJ3 场景 2 探针 v2：WS-X 成本硬闸轮前拦截端到端（三段式）。
 * 语义：轮前判定 = 已耗 vs 预算 → 首轮必放行（已耗 0），首轮消费后次轮拦截。
 * 流程：注入 sessionBudgetUsd=0.0001 → T1 放行 → T2 同线程拦截 → 恢复 0 → T3 放行。
 * 用法：node scripts/aj3-cost-gate-probe.mjs [modelEntryId]
 */

const SERVE_PORT = 13114;
const WIN_ID = 'ide-probe-aj3';

/** RPC 直发（nodeServer POST） */
async function rpc(url, body) {
  const resp = await fetch(`http://127.0.0.1:${SERVE_PORT}/api${url}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return resp.json();
}

/** 读设置 */
async function readSettings() {
  const r = await rpc('/ide/settings/rpc', { action: 'get', yunaWinId: WIN_ID });
  return r.settings ?? {};
}

/** 写设置补丁 */
async function writeSettings(patch) {
  const r = await rpc('/ide/settings/rpc', { action: 'set', settings: patch, yunaWinId: WIN_ID });
  if (!r.ok) {
    throw new Error(`settings set 失败: ${JSON.stringify(r)}`);
  }
}

/** 轮询本轮结束（isRunning 空闲且消息数较上次增加） */
async function pollTurn(threadId, prevCount, maxSecs = 180) {
  for (let i = 0; i < (maxSecs * 1000) / 3000; i++) {
    await new Promise((r) => setTimeout(r, 3000));
    const msgs = await rpc('/ide/chat/rpc', { action: 'threads:messages', args: [threadId], yunaWinId: WIN_ID });
    const messages = msgs.messages ?? [];
    const running = await rpc('/ide/chat/rpc', { action: 'chat:isRunning', args: [threadId], yunaWinId: WIN_ID }).catch(() => null);
    const busy = running?.running ?? running?.data ?? false;
    if (messages.length > prevCount && !busy) {
      const last = messages[messages.length - 1];
      const text = last ? (typeof last.content === 'string' ? last.content : JSON.stringify(last.content)) : '';
      return { messages, last, text, count: messages.length };
    }
  }
  return { messages: [], last: null, text: '', count: prevCount, timeout: true };
}

/** 主流程 */
const entryId = process.argv[2] ?? 'ocm-custom-custom54-deepseek-v4-flash';
const out = { scenario: 'ws-x-cost-gate-v2', steps: [] };

// 1. 注入极小预算并回读确认
let settings = await readSettings();
const originalCostGate = settings?.agent?.costGate ?? null;
await writeSettings({ agent: { ...(settings.agent ?? {}), costGate: { sessionBudgetUsd: 0.0001, dailyBudgetUsd: 0 } } });
settings = await readSettings();
const effectiveBudget = settings?.agent?.costGate?.sessionBudgetUsd ?? null;
out.steps.push({ step: 'inject', originalCostGate, effectiveBudget });

// 2. 建线程 + 发送 T1（预期放行）
const createResp = await rpc('/ide/chat/rpc', { action: 'threads:create', args: [], yunaWinId: WIN_ID });
if (!createResp.ok) throw new Error(`threads:create 失败: ${JSON.stringify(createResp)}`);
const threadId = createResp.id;
await rpc('/ide/chat/rpc', { action: 'threads:setModelId', args: [threadId, entryId], yunaWinId: WIN_ID });
await rpc('/ide/chat/rpc', { action: 'chat:send', args: [{ threadId, text: '用一句话介绍你自己。', mode: 'agent', modelId: entryId }], yunaWinId: WIN_ID });
const t1 = await pollTurn(threadId, 0);
const pass1 = t1.count >= 2 && !/预算|耗尽|拒付/i.test(t1.text);
out.steps.push({ step: 'T1', count: t1.count, text: t1.text.slice(0, 200), pass1 });

// 3. 同线程 T2（预期拦截：首轮已耗 ~0.0014 > 0.0001）
await rpc('/ide/chat/rpc', { action: 'chat:send', args: [{ threadId, text: '再介绍一次你的能力。', mode: 'agent', modelId: entryId }], yunaWinId: WIN_ID });
const t2 = await pollTurn(threadId, t1.count);
const intercept2 = /预算|budget|耗尽|拒付/i.test(t2.text);
out.steps.push({ step: 'T2', count: t2.count, text: t2.text.slice(0, 400), intercept2 });

// 4. 恢复 0（不限）→ T3（预期放行）
await writeSettings({ agent: { ...(settings.agent ?? {}), costGate: { sessionBudgetUsd: 0, dailyBudgetUsd: 0 } } });
await rpc('/ide/chat/rpc', { action: 'chat:send', args: [{ threadId, text: '回复两个字：成功。', mode: 'agent', modelId: entryId }], yunaWinId: WIN_ID });
const t3 = await pollTurn(threadId, t2.count, 120);
const pass3 = t3.count >= 1 && !/预算.*耗尽|拒付/i.test(t3.text);
out.steps.push({ step: 'T3', count: t3.count, text: t3.text.slice(0, 200), pass3 });

out.verdict = { effectiveBudget, pass1, intercept2, pass3, scenarioOk: pass1 && intercept2 && pass3 };
console.log(JSON.stringify(out, null, 2));
