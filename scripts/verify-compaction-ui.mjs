#!/usr/bin/env node
/**
 * UI 链路压缩与 token 曲线实测探针（真实页面 + 流式场景）：
 * CDP 连接 IDE 页面（:9223）→ 注入 subscribeChat 采集器（delta/context_usage/done）
 * → yunaShell.invoke('chat:send') 驱动 N 轮流式对话 → 输出流式事件量、权威用量序列与压缩标记。
 * 用法：node scripts/verify-compaction-ui.mjs <modelEntryId> [rounds] [--window tokens]
 */
import WebSocket from 'ws';

const CDP_PORT = 9223;
const SERVE_PORT = 13114;
const WIN_ID = 'ide-probe-ui';

// info 进程级看门狗：任何未预料的挂起（ws 冻结/页面假死）20 分钟硬退出，不留僵尸会话
const watchdog = setTimeout(() => {
  console.error(JSON.stringify({ error: '看门狗超时 20min，强制退出' }));
  process.exit(2);
}, 20 * 60_000);
watchdog.unref();

/** 解析 --window 参数 */
const windowArgIdx = process.argv.indexOf('--window');
const injectWindowValue = windowArgIdx >= 0 ? Number(process.argv[windowArgIdx + 1]) : null;
const positional = process.argv.slice(2).filter((a, i, arr) => a !== '--window' && arr[i - 1] !== '--window');
const entryId = positional[0];
const rounds = Number(positional[1] ?? 6);

if (!entryId) {
  console.error(JSON.stringify({ error: '用法: node verify-compaction-ui.mjs <modelEntryId> [rounds] [--window tokens]' }));
  process.exit(1);
}

/** RPC 直发（nodeServer POST，供设置注入与消息回读；10s 超时兜底） */
async function rpc(url, body) {
  const resp = await fetch(`http://127.0.0.1:${SERVE_PORT}/api${url}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  return resp.json();
}

/** 页面上下文 eval（单连接单发，awaitPromise） */
async function evalPage(expression, timeoutMs = 30000) {
  const list = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`, { signal: AbortSignal.timeout(5_000) }).then((r) => r.json());
  // info 固定选最新就绪页：优先 title 非「加载失败」的 ide.html（重启后旧失败 target 可能残留）
  const pages = list.filter((t) => t.type === 'page' && t.url.includes('ide.html'));
  const page = pages.find((t) => !t.title.includes('失败')) ?? pages[0];
  if (!page?.webSocketDebuggerUrl) {
    throw new Error(`IDE 页面 target 不存在（targets: ${list.map((t) => `${t.type}:${t.title}`).join(', ')}）`);
  }
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    const timer = setTimeout(() => {
      try { ws.close(); } catch { /* ignore */ }
      reject(new Error(`eval 超时 ${timeoutMs}ms`));
    }, timeoutMs);
    ws.on('open', () => {
      ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } }));
    });
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.id !== 1) return;
      clearTimeout(timer);
      const r = msg.result;
      if (r?.exceptionDetails) {
        ws.close();
        reject(new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text));
        return;
      }
      ws.close();
      resolve(r?.result?.value ?? null);
    });
    ws.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

/** 读 settings / 写 settings（复用 settings RPC） */
async function readSettings() {
  const r = await rpc('/ide/settings/rpc', { action: 'get', yunaWinId: WIN_ID });
  return r.settings ?? {};
}

async function writeSettings(patch) {
  const r = await rpc('/ide/settings/rpc', { action: 'set', settings: patch, yunaWinId: WIN_ID });
  if (!r.ok) throw new Error(`settings set 失败: ${r.error}`);
}

/** 注入窗口上限（返回原值） */
async function injectWindow(entry, windowValue) {
  const settings = await readSettings();
  const entries = settings?.models?.entries;
  const idx = entries.findIndex((e) => e?.id === entry);
  if (idx < 0) throw new Error(`条目不存在: ${entry}`);
  const original = entries[idx].contextWindowTokens ?? null;
  await writeSettings({
    models: { ...settings.models, entries: entries.map((e, i) => (i === idx ? { ...e, contextWindowTokens: windowValue } : e)) },
  });
  return original;
}

/** 页面就绪等待（reload 兜底；单次探测 5s 超时，总等待 60s 上限） */
async function waitShellReady() {
  for (let attempt = 0; attempt < 2; attempt++) {
    const ready = await evalPage(`!!window.yunaShell`, 6000).catch(() => false);
    if (ready) return true;
    if (attempt === 0) {
      await evalPage(`location.reload(); 'reloading'`, 6000).catch(() => null);
    }
    for (let i = 0; i < 15; i++) {
      await new Promise((r) => setTimeout(r, 3000));
      if (await evalPage(`!!window.yunaShell`, 6000).catch(() => false)) return true;
    }
  }
  return false;
}

// info 1. 页面就绪（必要时 reload；等 yunaShell 可用，总兜底 2 分钟）
const shellReady = await waitShellReady();
if (!shellReady) {
  console.error(JSON.stringify({ error: 'yunaShell 不可用（页面未就绪）' }));
  process.exit(1);
}
console.log(JSON.stringify({ step: 'page-ready' }));

// info 2. 注入流式事件采集器
const installExpr = `(() => {
  if (window.__unsubProbe) window.__unsubProbe();
  window.__probe = { deltas: 0, contextUsage: [], doneCount: 0, errors: [], failEvents: [], eventKinds: {} };
  const mark = (t) => { window.__probe.eventKinds[t] = (window.__probe.eventKinds[t] ?? 0) + 1; };
  window.__unsubProbe = window.yunaShell.subscribeChat((p) => {
    const e = window.__probe;
    const t = p?.type ?? 'unknown';
    mark(t);
    if (t === 'delta') e.deltas += 1;
    else if (t === 'context_usage') e.contextUsage.push({ usedTokens: p.usedTokens, thresholdTokens: p.thresholdTokens, windowTokens: p.windowTokens, level: p.level, preCompactTokens: p.preCompactTokens, modelId: p.modelId });
    else if (t === 'done') e.doneCount += 1;
    else if (t === 'context_budget_exceeded') e.errors.push({ type: t, kind: p.kind });
    else if (t === 'context_overflow_recovered') e.errors.push({ type: t });
  });
  return 'installed';
})()`;
console.log(JSON.stringify({ step: 'install', result: await evalPage(installExpr) }));

// info 3. 可选注入窗口
let windowInjected = false;
let originalWindow = null;
if (injectWindowValue !== null && Number.isFinite(injectWindowValue) && injectWindowValue > 0) {
  originalWindow = await injectWindow(entryId, injectWindowValue);
  windowInjected = true;
  console.log(JSON.stringify({ step: 'inject', entryId, windowValue: injectWindowValue, originalWindow }));
}

// info 4. 建线程（页面链路）
const threadId = await evalPage(`window.yunaShell.invoke('threads:create').then((r) => r.id)`);
console.log(JSON.stringify({ step: 'create', threadId }));

const TOPICS = ['城市夜间的灯光与人的生活节奏', '航海时代罗盘的演进', '竹子在东方造物中的角色', '冰川消融对河流生态的影响', '传统木构建筑的榫卯智慧', '沙漠植物的水分策略', '铁路沿线小镇的兴衰', '蜂群分工与信息素通信'];

// info 5. 多轮流式对话（分轮 evalPage：每轮独立连接执行「发送 + 等 done + 返回快照」，实时打进度）
const curve = [];
for (let round = 1; round <= rounds; round++) {
  const topic = TOPICS[(round - 1) % TOPICS.length];
  const roundExpr = `(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const base = { d: window.__probe.deltas, c: window.__probe.contextUsage.length, done: window.__probe.doneCount };
    let sendOk = false;
    try {
      const r = await window.yunaShell.invoke('chat:send', {
        threadId: ${JSON.stringify(threadId)},
        text: '请直接输出一段约 500 字的中文说明文，主题：${topic}。不要使用任何工具，不要提问。',
        mode: 'agent',
        modelId: ${JSON.stringify(entryId)},
        streamNonce: ${round},
      });
      sendOk = !!(r && r.ok);
    } catch (err) {
      return JSON.stringify({ round: ${round}, error: String(err), base });
    }
    // info 等本轮 done（最长 90s；每 10s 内部回报一次存活）
    let done = false;
    for (let i = 0; i < 45; i++) {
      await sleep(2000);
      if (window.__probe.doneCount > base.done) { done = true; break; }
    }
    await sleep(800);
    return JSON.stringify({
      round: ${round},
      sendOk,
      streaming: done && window.__probe.deltas > base.d,
      deltaCount: window.__probe.deltas - base.d,
      contextUsage: window.__probe.contextUsage.slice(base.c),
      eventKinds: window.__probe.eventKinds,
    });
  })()`;
  const raw = await evalPage(roundExpr, 120_000);
  const snap = JSON.parse(raw);
  curve.push(snap);
  console.error(`[round ${round}] ${JSON.stringify({ streaming: snap.streaming, deltaCount: snap.deltaCount, usage: snap.contextUsage?.[0] ?? snap.error ?? null })}`);
}

// info 6. 回读消息（压缩标记 + 条数）
const msgs = await rpc('/ide/chat/rpc', { action: 'threads:messages', args: [threadId], yunaWinId: WIN_ID });
const messages = msgs.messages ?? [];
const compactionMarked = messages.filter((m) => typeof m.content === 'string' && (m.content.includes('[CONTEXT COMPACTION]') || m.content.includes('[历史摘要]') || m.content.includes('早期工具结果已按预算裁剪'))).length;
const deadEndCards = messages.filter((m) => typeof m.content === 'string' && m.content.includes('建议缩小任务范围')).length;
const lastUsage = [...messages].reverse().find((m) => m.role === 'assistant' && m.usage)?.usage ?? null;

console.log(JSON.stringify({
  step: 'curve',
  threadId,
  curve,
  summary: {
    messageCount: messages.length,
    compactionMarked,
    deadEndCards,
    lastUsage,
  },
}, null, 2));

// info 7. 恢复窗口
if (windowInjected) {
  await injectWindow(entryId, originalWindow);
  console.log(JSON.stringify({ step: 'restore', entryId, windowValue: originalWindow }));
}
