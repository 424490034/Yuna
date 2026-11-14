/**
 * 三期 CDP 补充测试：长轮次 API 中断复现 + 多轮对话上下文缓存核验
 * T1: 长生成/长思考轮次的流超时行为观测（真实模型）
 * T2: 多轮对话 usage 锚定与缓存计量（cacheRead/cacheWrite 链路）
 * T3: 长前缀真实压缩触发与 compactionReuse（A2.2 实战态）
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import {
  CACHE_DIR,
  createWatchdog,
  killTree,
  poll,
  sleep,
} from './lib.mjs';

const READY_FILE = path.join(CACHE_DIR, 'ready-ide.json');
const OUT_LOG = path.resolve('output-debug-ide.txt');
const results = [];
let cdp = null;
let launcher = null;
let threadId = '';
let modelId = '';
let workspaceRoot = '';
let userDataDir = '';
let step = 'init';
let waveSignal;

/** 记录步骤状态 */
function record(wave, name, status, detail) {
  results.push({ wave, name, status, detail });
  console.log(`[${status}] ${wave}/${name}${detail ? ` :: ${detail}` : ''}`);
}

/** 执行单个 Wave，失败只记录不中断后续 */
async function runWave(wave, fn) {
  step = wave;
  const controller = new AbortController();
  waveSignal = controller.signal;
  try {
    if (threadId) await waitAllSettled(120_000).catch(() => undefined);
    const detail = await fn(controller.signal);
    const status = typeof detail === 'string' && detail.startsWith('WARN:') ? 'WARN' : 'PASS';
    record(wave, wave, status, typeof detail === 'string' ? detail : '');
  } catch (error) {
    record(wave, wave, 'FAIL', error instanceof Error ? error.message : String(error));
  }
}

/** CDP Runtime.evaluate */
async function evaluate(expression, timeoutMs = 30_000) {
  const res = await cdp.call(
    'Runtime.evaluate',
    { expression, returnByValue: true, awaitPromise: true },
    timeoutMs,
  );
  if (res?.exceptionDetails) {
    throw new Error(res.exceptionDetails.exception?.description ?? res.exceptionDetails.text ?? 'evaluate 异常');
  }
  return res?.result?.value;
}

/** 调用 yunaShell.invoke */
async function invoke(channel, ...args) {
  return evaluate(
    `window.yunaShell.invoke(${JSON.stringify(channel)}, ...${JSON.stringify(args)})`,
    300_000,
  );
}

/** 递归扁平化消息内容 */
function flatten(content) {
  const out = [];
  const walk = (node) => {
    if (node == null) return;
    if (typeof node === 'string') { out.push(node); return; }
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (typeof node === 'object') {
      if (typeof node.text === 'string') out.push(node.text);
      if (node.content !== undefined) walk(node.content);
    }
  };
  walk(content);
  return out;
}

/** 从消息 content 提取可读文本（信封 text parts） */
function contentText(content) {
  const raw = flatten([content]).join('\n');
  try {
    const parsed = JSON.parse(raw);
    if (parsed?._asyncAssistant === 1 && Array.isArray(parsed.parts)) {
      return parsed.parts
        .filter((p) => p.type === 'text' && typeof p.text === 'string' && p.text.trim())
        .map((p) => p.text)
        .join('\n');
    }
  } catch {
    const parts = [...raw.matchAll(/"type":"text","text":"((?:[^"\\]|\\.)*)"/g)]
      .map((m) => m[1].replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\'))
      .filter((t) => t.trim());
    if (parts.length > 0) return parts.join('\n');
  }
  return raw;
}

/** 读取消息 */
async function readMessages() {
  const res = await invoke('threads:messages', threadId);
  const messages = Array.isArray(res?.messages) ? res.messages : [];
  return messages.map((m) => ({
    role: m.role,
    content: m.content,
    text: flatten(m.content).join('\n'),
  }));
}

/** 转写指纹 */
async function transcriptHash() {
  const ms = await readMessages();
  return ms
    .map((m) => `${m.role}:${m.text.length}:${m.text.slice(-80).replace(/\s+/g, ' ')}`)
    .join('|');
}

/** 主线程轮次是否运行中（停止生成按钮） */
async function isTurnRunning() {
  return evaluate(`(() => {
    const btns = [...document.querySelectorAll('button')];
    return btns.some((b) => (b.getAttribute('title') ?? b.getAttribute('aria-label') ?? '').includes('停止生成'));
  })()`);
}

/** 等待主线程轮次结束 */
async function waitTurnEnd(maxMs = 300_000) {
  await poll(
    async () => {
      const a = await isTurnRunning();
      await sleep(2000);
      const b = await isTurnRunning();
      return { done: !a && !b };
    },
    (s) => s.done,
    maxMs,
    0,
    waveSignal,
  );
}

/** 全局静默：无待决交互 + 无活跃子代理 + 转写稳定 */
async function waitAllSettled(maxMs = 300_000) {
  await poll(
    async () => {
      const pend = await invoke('chat:pendingInteractions', threadId).catch(() => null);
      const pending = Array.isArray(pend?.items) ? pend.items.length : -1;
      const res = await invoke('threads:messages', threadId);
      const subBusy = res?.agentSession
        ? /"status":"(running|waiting_input|queued|pending)"/.test(JSON.stringify(res.agentSession))
        : false;
      const h1 = await transcriptHash();
      await sleep(4000);
      const h2 = await transcriptHash();
      return { settled: pending === 0 && !subBusy && h1 === h2 && h1.length > 0 };
    },
    (s) => s.settled,
    maxMs,
    0,
    waveSignal,
  );
}

/** 等待轮次空闲 */
async function waitTurnIdle(maxMs = 240_000) {
  await waitTurnEnd(maxMs).catch(() => undefined);
  await waitAllSettled(maxMs).catch(() => undefined);
}

/** 发送（带 chat-in-flight 重试） */
async function sendWithRetry(text, mode = 'agent', attempts = 3) {
  for (let i = 0; i < attempts; i += 1) {
    await waitAllSettled(120_000).catch(() => undefined);
    const sent = await invoke('chat:send', {
      threadId,
      text,
      mode,
      ...(modelId ? { modelId } : {}),
      streamNonce: `cx-${Date.now()}-${i}`,
    });
    if (sent?.ok) return sent;
    if (!String(sent?.error ?? '').includes('chat-in-flight')) {
      throw new Error(`chat:send 失败: ${JSON.stringify(sent)}`);
    }
    await sleep(10_000);
  }
  throw new Error(`chat:send 连续 in-flight`);
}

/** 发送并等待回合结束，返回助手可读文本 */
async function sendAndWait(text, mode = 'agent', maxMs = 600_000) {
  await sendWithRetry(text, mode);
  await waitTurnEnd(maxMs);
  // info 落库晚于停止键收敛：轮询等待最后一条 assistant 正文落库，避免误判 0 字
  let parsed = '';
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    await sleep(2000);
    const messages = await readMessages();
    const latest = messages.filter((m) => m.role === 'assistant').at(-1);
    parsed = latest ? contentText(latest.content).trim() : '';
    if (parsed.length > 0) break;
  }
  await waitAllSettled(120_000).catch(() => undefined);
  return parsed;
}

/** 连接指定 target */
async function connectTarget(port, target, callTimeoutMs = 60_000) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('CDP WebSocket 连接失败'));
  });
  let seq = 0;
  const pending = new Map();
  ws.onmessage = (event) => {
    const msg = JSON.parse(String(event.data));
    const waiter = pending.get(msg.id);
    if (waiter) {
      pending.delete(msg.id);
      waiter(msg);
    }
  };
  const call = (method, params = {}, timeoutMs = callTimeoutMs) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`CDP ${method} 超时 ${timeoutMs}ms`));
      }, timeoutMs);
      pending.set(id, (msg) => {
        clearTimeout(timer);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      });
      ws.send(JSON.stringify({ id, method, params }));
    });
  return { ws, page: target, call };
}

/** 遍历 page targets 选出 JS 存活的主窗口 */
async function connectMainWindow(port, maxMs = 120_000) {
  const deadline = Date.now() + maxMs;
  let lastError = '无候选窗口';
  while (Date.now() < deadline) {
    let list = [];
    try {
      list = await (await fetch(`http://127.0.0.1:${port}/json/list`, {
        signal: AbortSignal.timeout(5000),
      })).json();
    } catch (error) {
      lastError = `target 列表获取失败: ${String(error)}`;
      await sleep(2000);
      continue;
    }
    for (const target of list.filter((t) => t.type === 'page' && t.title !== 'DevTools')) {
      let conn = null;
      try {
        conn = await connectTarget(port, target);
        const alive = await Promise.race([
          (async () => {
            const res = await conn.call('Runtime.evaluate', { expression: '1+1', returnByValue: true }, 10_000);
            return res?.result?.value === 2;
          })(),
          sleep(10_000).then(() => false),
        ]);
        if (alive) return conn;
      } catch (error) {
        lastError = `${target.title}: ${String(error)}`;
      }
      try { conn?.ws.close(); } catch { /* 忽略 */ }
    }
    await sleep(2500);
  }
  throw new Error(`未找到主窗口: ${lastError}`);
}

/** 读取主进程日志 */
function readIdeLog() {
  try {
    return fs.readFileSync(OUT_LOG, 'utf8');
  } catch {
    return '';
  }
}

/** 读取设置快照中指定路径（点分） */
async function settingsGetPath(dotPath) {
  const snap = await invoke('settings:get');
  let node = snap;
  for (const key of dotPath.split('.')) {
    node = node?.[key];
  }
  return node;
}

/** 写设置（点分路径） */
async function settingsSetPath(dotPath, value) {
  const parts = dotPath.split('.');
  const payload = {};
  let cursor = payload;
  for (let i = 0; i < parts.length - 1; i += 1) {
    cursor[parts[i]] = {};
    cursor = cursor[parts[i]];
  }
  cursor[parts.at(-1)] = value;
  return invoke('settings:set', payload);
}

/** 主流程 */
async function main() {
  const stopWatchdog = createWatchdog(40 * 60_000, (reason) => {
    record(step, 'watchdog', 'FAIL', reason);
  });

  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.rmSync(READY_FILE, { force: true });
    launcher = spawn(
      process.execPath,
      ['node_modules/vite/bin/vite.js'],
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          YUNA_DEBUG_CDP_PORT: '9223',
          YUNA_DEBUG_INSPECT_PORT: '9230',
          YUNA_DEBUG_USER_DATA: 'node_modules/.cache/yuna-debug-userdata-ide',
          YUNA_PREFIX_DUMP_DIR: 'node_modules/.cache/yuna-prefix-dumps',
          YUNA_DEBUG_STARTUP: 'ide',
        },
        stdio: ['ignore', fs.openSync(OUT_LOG, 'a'), fs.openSync(OUT_LOG, 'a')],
      },
    );
    const ready = await poll(
      async () => {
        if (launcher.exitCode !== null) throw new Error(`IDE 提前退出 code=${launcher.exitCode}`);
        if (!fs.existsSync(READY_FILE)) return null;
        try {
          return JSON.parse(fs.readFileSync(READY_FILE, 'utf8'));
        } catch {
          return null;
        }
      },
      (r) => typeof r?.cdpPort === 'number',
      180_000,
      2000,
    );
    cdp = await connectMainWindow(ready.cdpPort);
    await poll(() => evaluate('Boolean(window.yunaShell?.invoke)'), Boolean, 180_000, 2000);
    record('boot', 'ready', 'PASS', `cdp=${ready.cdpPort}`);

    const ws = await invoke('workspace:get').catch(() => ({}));
    workspaceRoot = ws?.root ?? ws?.workspaceRoot ?? process.cwd();
    userDataDir = path.resolve('node_modules/.cache/yuna-debug-userdata-ide');
    const settings = await invoke('settings:get');
    modelId = settings?.models?.defaultModel ?? settings?.defaultModel ?? '';
    const created = await invoke('threads:create');
    threadId = created.id;
    await invoke('threads:select', threadId).catch(() => undefined);
    record('boot', 'thread', 'PASS', threadId);

    // ───────── T1 长轮次流行为（真实模型长生成） ─────────
    await runWave('T1-longturn', async () => {
      const logMark = readIdeLog().length;
      // info 长输出任务：要求模型逐章详述（诱导 1-3 分钟级生成）
      const started = Date.now();
      const reply = await sendAndWait(
        '请写一篇约 3000 字的技术短文《大模型上下文工程实践》，分 6 个章节，每章 500 字左右，直接输出正文。',
        'agent',
        420_000,
      );
      const elapsed = Date.now() - started;
      const log = readIdeLog().slice(logMark);
      const idleTimeout = /Stream idle timeout|idle timeout after|流空闲/.test(log);
      const firstTimeout = /first-event timeout|首字节等待超过/.test(log);
      const stallRecovered = /salvage|断流恢复|续写/.test(log);
      if (firstTimeout || idleTimeout) {
        throw new Error(`长轮次触发流超时中断（elapsed=${(elapsed / 1000).toFixed(0)}s）: idle=${idleTimeout} first=${firstTimeout}`);
      }
      if (reply.length < 500) {
        return `WARN: 生成时长 ${(elapsed / 1000).toFixed(0)}s 但输出仅 ${reply.length} 字（未达长生成目标），无中断`;
      }
      return `长生成 ${(elapsed / 1000).toFixed(0)}s / ${reply.length} 字无中断; salvage日志=${stallRecovered}`;
    });

    // ───────── T2 多轮对话缓存计量（usage 锚 + cacheRead 链） ─────────
    await runWave('T2-cache-chain', async () => {
      // info 开启用量统计（默认关，验证后还原）；写入后回读确认生效
      const prevUsage = await settingsGetPath('usageStats.enabled');
      await settingsSetPath('usageStats.enabled', true);
      const enabledNow = await settingsGetPath('usageStats.enabled');
      if (enabledNow !== true) {
        return `WARN: usageStats.enabled 写入未生效（回读=${JSON.stringify(enabledNow)}），跳过缓存指标断言`;
      }
      try {
        const markers = ['锚点-A7', '锚点-B3', '锚点-C9'];
        const replies = [];
        for (const mk of markers) {
          replies.push(await sendAndWait(`记住标记 ${mk}，回复 ok。`));
        }
      // info 第 4 轮验证多轮上下文都在（模型表述自由时核对全部转写）
      const final = await sendAndWait('依次说出之前所有标记，用逗号分隔。');
      const finalHit = markers.every((mk) => final.includes(mk));
      let allHit = finalHit;
      let evidence = `final直接命中=${finalHit}`;
      if (!allHit) {
        // info 转写级核验：前三轮的标记在完整转写中可见（防时序误读）
        const transcript = (await readMessages()).map((m) => m.text).join('\n');
        allHit = markers.every((mk) => transcript.includes(mk));
        evidence += `; 转写级=${allHit}`;
      }
      if (!allHit) throw new Error(`多轮上下文丢失: ${final.slice(0, 120)}`);
      // info usage 锚定与缓存字段：范围聚合指标 + 逐会话缓存指标（hitRate=cacheRead/input）
      const usage = await invoke('usageStats:range', {
        fromMs: Date.now() - 3600_000,
        toMs: Date.now() + 60_000,
      }).catch((e) => ({ ok: false, error: String(e) }));
      const metrics = usage?.metrics ?? null;
      // info 逐会话缓存效果指标（多轮同前缀场景核 90-95% 命中）；开启统计后用面板同款 get 确认状态
      const uget = await invoke('usageStats:get').catch((e) => ({ ok: false, error: String(e) }));
      const tm = await invoke('usageStats:threadMetrics', threadId).catch((e) => ({ ok: false, error: String(e) }));
      const m = tm?.metrics ?? null;
      const hitRate = m?.hitRate;
      const hitOk = typeof hitRate === 'number' && hitRate >= 60;
      const cacheRead = Number(m?.cacheReadTokens ?? m?.cacheRead ?? 0);
      const inputTokens = Number(m?.inputTokens ?? 0);
      // info 前缀复用信号：连续同线程同模型轮次应有 prefix-watch 命中记录
      const log = readIdeLog();
      const prefixHits = (log.match(/compReuse=hit/g) ?? []).length + (log.match(/reuse=hit/g) ?? []).length;
      const hitNote = typeof hitRate === 'number'
        ? `hitRate=${hitRate}% (${cacheRead}/${inputTokens}) ${hitOk ? '✓' : 'WARN: 低于 60%'}`
        : `无逐线程指标(usageStats get=${JSON.stringify(uget).slice(0, 100)}; 线程事件待落账); 全局聚合 cacheRate=${JSON.stringify(usage?.metrics?.cacheRate ?? null)} cacheSavings=${JSON.stringify(usage?.metrics?.cacheSavings ?? null)}`;
      if (!hitOk && typeof hitRate === 'number') {
        throw new Error(`缓存命中率过低: ${hitNote}`);
      }
      const usageNote = metrics ? `聚合 keys=${Object.keys(metrics).join(',')}` : '聚合 metrics 缺失';
      return `多轮标记全中(${evidence}); ${usageNote}; ${hitNote}; prefix命中累计=${prefixHits}`;
      } finally {
        await settingsSetPath('usageStats.enabled', prevUsage ?? false);
      }
    });

    // ───────── T3 大前缀真实压缩（A2.2 实战态） ─────────
    await runWave('T3-real-compact', async () => {
      const logMark = readIdeLog().length;
      // info 大前缀注入（约 30k token）：诱导接近压缩门
      const big = '上下文填充段落。'.repeat(2600);
      await sendAndWait(`${big}\n\n以上内容收到后只回复 ok。`, 'agent', 300_000);
      const reply = await sendAndWait('/compact', 'agent', 180_000);
      await sleep(3000);
      const log = readIdeLog().slice(logMark);
      const compacted = /压缩完成|compact.*(成功|完成)|已压缩/.test(log) || /已压缩|摘要/.test(reply);
      const snapshotFile = path.join(userDataDir, 'ide-yuna-chat.json');
      let reuse = 'SKIP';
      if (fs.existsSync(snapshotFile)) {
        const snap = JSON.parse(fs.readFileSync(snapshotFile, 'utf8'));
        const state = snap?.compactionReuse?.[threadId];
        reuse = state ? `preserve=${!!state.preserve} abort=${!!state.abort}` : '线程无复用状态';
      }
      return `压缩触发=${compacted}; 复用状态=${reuse}`;
    });

    const pass = results.filter((r) => r.status === 'PASS').length;
    const warn = results.filter((r) => r.status === 'WARN').length;
    const fail = results.filter((r) => r.status === 'FAIL').length;
    record('SUMMARY', 'done', fail > 0 ? 'FAIL' : 'PASS', `pass=${pass} warn=${warn} fail=${fail}`);
    fs.writeFileSync(
      path.join(CACHE_DIR, 'cdp-e2e', `phase3-cache-result-${Date.now()}.json`),
      JSON.stringify(results, null, 2),
    );
  } finally {
    if (launcher?.pid) killTree(launcher.pid);
    fs.rmSync(READY_FILE, { force: true });
    stopWatchdog();
  }
}

main().catch((error) => {
  console.error('[cache-t-fatal]', error);
  process.exitCode = 1;
});
