#!/usr/bin/env node
/**
 * 压缩与 token 曲线实测探针（多轮对话）：
 * 建线程 → N 轮 chat:send（mode:'agent'）→ 每轮回读最后 assistant usage 与消息条数，
 * 输出每轮 input/cacheRead/cacheWrite 曲线与压缩标记出现情况。
 * 可选 --window <tokens>：注入手填窗口（压缩阈值随之收紧，验证压缩真实触发），结束后恢复原值。
 * 用法：node scripts/verify-compaction-live.mjs <modelEntryId> [rounds] [promptPrefix] [--window tokens]
 */
import { readFileSync } from 'fs';

const SERVE_PORT = 13114;
const WIN_ID = 'ide-probe-compaction';

/** 解析 --window 参数 */
const windowArgIdx = process.argv.indexOf('--window');
const injectWindowValue = windowArgIdx >= 0 ? Number(process.argv[windowArgIdx + 1]) : null;

const positional = process.argv.slice(2).filter((a, i, arr) => a !== '--window' && arr[i - 1] !== '--window');
const entryId = positional[0];
if (!entryId) {
  console.error(JSON.stringify({ error: '用法: node verify-compaction-live.mjs <modelEntryId> [rounds] [promptPrefix] [--window tokens]' }));
  process.exit(1);
}
const rounds = Number(positional[1] ?? 6);
const promptPrefix = positional[2] ?? '请直接输出一段约 400 字的中文说明文（主题见下），不要使用任何工具，不要提问。主题：';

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
async function injectWindow(entry, windowValue) {
  const settings = await readSettings();
  const entries = settings?.models?.entries;
  if (!Array.isArray(entries)) {
    throw new Error('models.entries 不存在');
  }
  const idx = entries.findIndex((e) => e?.id === entry);
  if (idx < 0) {
    throw new Error(`条目不存在: ${entry}`);
  }
  const original = entries[idx].contextWindowTokens ?? null;
  await writeSettings({
    models: {
      ...settings.models,
      entries: entries.map((e, i) => (i === idx ? { ...e, contextWindowTokens: windowValue } : e)),
    },
  });
  return original;
}

const TOPICS = ['城市夜间的灯光与人的生活节奏', '航海时代罗盘的演进', '竹子在东方造物中的角色', '冰川消融对河流生态的影响', '传统木构建筑的榫卯智慧', '沙漠植物的水分策略', '铁路沿线小镇的兴衰', '蜂群分工与信息素通信', '瓷器釉色的化学原理', '候鸟迁徙的导航机制'];

/** 等待本轮 assistant 落库且带 usage（末条为 assistant 且连续两次轮询稳定；最长 180s） */
async function waitForTurn(threadId, baseCount) {
  let stableCount = 0;
  let lastSnapshot = '';
  for (let i = 0; i < 90; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    const msgs = await rpc('/ide/chat/rpc', { action: 'threads:messages', args: [threadId], yunaWinId: WIN_ID });
    const messages = msgs.messages ?? [];
    const last = messages[messages.length - 1];
    const grew = messages.length > baseCount;
    const snapshot = `${messages.length}:${last?.id ?? ''}`;
    if (grew && last?.role === 'assistant' && snapshot === lastSnapshot) {
      stableCount += 1;
      if (stableCount >= 2) {
        return { messages, assistant: last };
      }
    } else {
      stableCount = 0;
    }
    lastSnapshot = snapshot;
  }
  const msgs = await rpc('/ide/chat/rpc', { action: 'threads:messages', args: [threadId], yunaWinId: WIN_ID });
  return { messages: msgs.messages ?? [], assistant: null };
}

// info 0. 可选注入手填窗口（压缩阈值随之收紧；原值可能为 null，用独立标志区分「未注入」）
let windowInjected = false;
let originalWindow = null;
if (injectWindowValue !== null && Number.isFinite(injectWindowValue) && injectWindowValue > 0) {
  originalWindow = await injectWindow(entryId, injectWindowValue);
  windowInjected = true;
  console.log(JSON.stringify({ step: 'inject', entryId, windowValue: injectWindowValue, originalWindow }));
}

// info 1. 建干净线程
const createResp = await rpc('/ide/chat/rpc', { action: 'threads:create', args: [], yunaWinId: WIN_ID });
if (!createResp.ok) throw new Error(`threads:create 失败: ${createResp.error}`);
const threadId = createResp.id;
console.log(JSON.stringify({ step: 'create', threadId, entryId, rounds }));

const curve = [];
let baseCount = 0;
for (let round = 1; round <= rounds; round++) {
  const topic = TOPICS[(round - 1) % TOPICS.length];
  const sendResp = await rpc('/ide/chat/rpc', {
    action: 'chat:send',
    args: [{ threadId, text: `${promptPrefix}${topic}`, mode: 'agent', modelId: entryId }],
    yunaWinId: WIN_ID,
  });
  if (!sendResp.ok) {
    curve.push({ round, error: sendResp.error });
    break;
  }
  const { messages, assistant } = await waitForTurn(threadId, baseCount);
  baseCount = messages.length;
  // info 压缩标记识别：fallback 标记 / 摘要回注 / 预算裁剪占位
  const compactionMarked = messages.filter(
    (m) => typeof m.content === 'string' && (m.content.includes('[CONTEXT COMPACTION]') || m.content.includes('[历史摘要]') || m.content.includes('早期工具结果已按预算裁剪')),
  ).length;
  const usage = assistant?.usage ?? null;
  curve.push({
    round,
    messageCount: messages.length,
    compactionMarked,
    usage,
    ok: !!assistant,
  });
  console.error(`[round ${round}] messages=${messages.length} marked=${compactionMarked} usage=${JSON.stringify(usage)}`);
}

// info 压缩后死路告警卡识别（deadEnd 误报检查）
const finalMsgs = await rpc('/ide/chat/rpc', { action: 'threads:messages', args: [threadId], yunaWinId: WIN_ID });
const deadEndCards = (finalMsgs.messages ?? []).filter(
  (m) => typeof m.content === 'string' && m.content.includes('建议缩小任务范围'),
).length;

console.log(JSON.stringify({ step: 'curve', threadId, curve, deadEndCards }, null, 2));

// info 恢复原窗口
if (windowInjected) {
  await injectWindow(entryId, originalWindow);
  console.log(JSON.stringify({ step: 'restore', entryId, windowValue: originalWindow }));
}
