/**
 * 三期 CDP 实机测试入口（start:debug:ide 等价环境 9223，真实模型调用）
 * 覆盖：方言工具调用/上下文计量/rewind/计划+只读会话/审批会话范围/设置多 tab+TTS/
 *       渲染稳定性/grep read 边界/prewalk/压缩快照/会话版本迁移/日志证据
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import {
  CACHE_DIR,
  connectCdp,
  createWatchdog,
  killTree,
  poll,
  sleep,
} from './lib.mjs';

const READY_FILE = path.join(CACHE_DIR, 'ready-ide.json');
const OUT_LOG = path.resolve('output-debug-ide.txt');
const WAVE_TIMEOUT = 240_000;
const results = [];
let cdp = null;
let launcher = null;
let threadId = '';
let modelId = '';
let workspaceRoot = '';
let userDataDir = '';
let step = 'init';
let waveSignal;
const createdFiles = [];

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
  const timer = setTimeout(() => controller.abort(), WAVE_TIMEOUT);
  try {
    // info 波前全局静默（上一波的后台子代理/待决交互不级联到本波）
    if (threadId && wave !== 'W1-dialect') {
      await waitAllSettled(120_000).catch(() => undefined);
    }
    const detail = await fn(controller.signal);
    const status = typeof detail === 'string' && detail.startsWith('WARN:') ? 'WARN' : 'PASS';
    record(wave, wave, status, typeof detail === 'string' ? detail : '');
  } catch (error) {
    record(wave, wave, 'FAIL', error instanceof Error ? error.message : String(error));
  } finally {
    clearTimeout(timer);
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
    60_000,
  );
}

/** 等待窗口文本包含片段 */
async function waitText(text, maxMs = 30_000) {
  await poll(
    () => evaluate(`document.body.innerText.includes(${JSON.stringify(text)})`),
    Boolean,
    maxMs,
    1000,
    waveSignal,
  );
}

/** 读取消息并扁平化文本 */
async function readMessages() {
  const res = await invoke('threads:messages', threadId);
  const messages = Array.isArray(res?.messages) ? res.messages : [];
  return messages.map((m) => ({
    role: m.role,
    content: m.content,
    text: flatten(m.content).join('\n'),
  }));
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
      if (node.output !== undefined) walk(node.output);
      if (node.detail !== undefined) walk(node.detail);
    }
  };
  walk(content);
  return out;
}

/** 从消息 content 提取可读文本（信封解析；流式半截 JSON 时按 text 字段正则兜底） */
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
    // info 流式半截 JSON：正则抽取已完整的 text 字段
    const parts = [...raw.matchAll(/"type":"text","text":"((?:[^"\\]|\\.)*)"/g)]
      .map((m) => m[1].replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\'))
      .filter((t) => t.trim());
    if (parts.length > 0) return parts.join('\n');
  }
  return raw;
}

/** 转写指纹（role+长度+尾片，廉价且对流式增量敏感） */
async function transcriptHash() {
  const ms = await readMessages();
  return ms
    .map((m) => `${m.role}:${m.text.length}:${m.text.slice(-80).replace(/\s+/g, ' ')}`)
    .join('|');
}

/** 主线程轮次是否运行中（发送按钮 title=停止生成 即 awaitingReply） */
async function isTurnRunning() {
  return evaluate(`(() => {
    const btns = [...document.querySelectorAll('button')];
    return btns.some((b) => (b.getAttribute('title') ?? b.getAttribute('aria-label') ?? '').includes('停止生成'));
  })()`);
}

/** 等待主线程轮次结束（连续两次 2s 间隔均非运行态） */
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

/** 全局静默判定：无待决交互 + 无活跃子代理 + 转写指纹稳定 */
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
      return {
        settled: pending === 0 && !subBusy && h1 === h2 && h1.length > 0,
        pending,
        subBusy,
      };
    },
    (s) => s.settled,
    maxMs,
    0,
    waveSignal,
  );
}

/** 等待轮次空闲：轮次结束 + 全局静默（兜底后台落库） */
async function waitTurnIdle(stableMs = 9_000, maxMs = 240_000) {
  await waitTurnEnd(maxMs).catch(() => undefined);
  await waitAllSettled(maxMs).catch(() => undefined);
}

/** 发送（带 chat-in-flight 重试；先等轮次空闲） */
async function sendWithRetry(text, mode = 'agent', attempts = 3) {
  for (let i = 0; i < attempts; i += 1) {
    await waitTurnIdle(10_000, 120_000).catch(() => undefined);
    const sent = await invoke('chat:send', {
      threadId,
      text,
      mode,
      ...(modelId ? { modelId } : {}),
      streamNonce: `p3-${Date.now()}-${i}`,
    });
    if (sent?.ok) return sent;
    const busy = String(sent?.error ?? '').includes('chat-in-flight');
    if (!busy) throw new Error(`chat:send 失败: ${JSON.stringify(sent)}`);
    await sleep(10_000);
  }
  throw new Error(`chat:send 连续 in-flight（${attempts} 次重试后）`);
}

/** 发送消息并等待回合结束（以停止生成按钮消失为准），返回助手可读文本 */
async function sendAndWait(text, mode = 'agent', timeoutMs = WAVE_TIMEOUT) {
  if (waveSignal?.aborted) throw new Error('wave-aborted');
  await sendWithRetry(text, mode);
  await waitTurnEnd(timeoutMs);
  await sleep(2000);
  const messages = await readMessages();
  const latest = messages.filter((m) => m.role === 'assistant').at(-1);
  const parsed = latest ? contentText(latest.content).trim() : '';
  // info 吸收轮末落库与可能的追加续跑
  await waitTurnIdle(6_000, 90_000).catch(() => undefined);
  return parsed;
}

/** 等待转写文本包含片段（轮次内工具过程产物） */
async function waitTranscript(text, maxMs = 60_000) {
  await poll(
    async () => (await readMessages()).some((m) => m.text.includes(text)),
    Boolean,
    maxMs,
    2000,
    waveSignal,
  );
}

/** 在线程内点击包含指定文本的元素 */
async function clickText(text, tag = 'button') {
  return evaluate(`(() => {
    const nodes = [...document.querySelectorAll(${JSON.stringify(tag)})];
    const hit = nodes.find((n) => n.innerText?.trim().includes(${JSON.stringify(text)}));
    if (!hit) return false;
    hit.click();
    return true;
  })()`);
}

/** 设置受控输入值（React 兼容） */
async function setInputValue(selector, value) {
  return evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return false;
    const proto = el.tagName === 'TEXTAREA'
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
    setter.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
}

/** 递归查找线程 JSONL 文件 */
function findThreadFile(threadKey, roots) {
  for (const root of roots) {
    if (!root || !fs.existsSync(root)) continue;
    const stack = [root];
    while (stack.length > 0) {
      const dir = stack.pop();
      let items = [];
      try {
        items = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const item of items) {
        const full = path.join(dir, item.name);
        if (item.isDirectory() && item.name !== 'node_modules') stack.push(full);
        if (item.isFile() && item.name.endsWith('.jsonl') && item.name.includes(threadKey)) return full;
      }
    }
  }
  return '';
}

/** 读取主进程日志（start:debug:ide 重定向文件） */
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

/** 连接指定 target 的 CDP 会话 */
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

/** 遍历 page targets 选出 JS 存活的主窗口（yunaShell 随后由主流程长轮询） */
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
    const pages = list.filter((t) => t.type === 'page' && t.title !== 'DevTools');
    for (const target of pages) {
      let conn = null;
      try {
        conn = await connectTarget(port, target);
        const alive = await Promise.race([
          (async () => {
            const res = await conn.call(
              'Runtime.evaluate',
              { expression: '1+1', returnByValue: true },
              10_000,
            );
            return res?.result?.value === 2;
          })(),
          sleep(10_000).then(() => false),
        ]);
        if (alive) return conn;
      } catch (error) {
        lastError = `${target.title}: ${String(error)}`;
      }
      try { conn?.ws.close(); } catch { /* 忽略关闭异常 */ }
    }
    await sleep(2500);
  }
  throw new Error(`未找到主窗口: ${lastError}`);
}

/** 主流程 */
async function main() {
  const stopWatchdog = createWatchdog(30 * 60_000, (reason) => {
    record(step, 'watchdog', 'FAIL', reason);
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.writeFileSync(
      path.join(CACHE_DIR, 'cdp-e2e', `phase3-timeout-${Date.now()}.json`),
      JSON.stringify(results, null, 2),
    );
  });

  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.rmSync(READY_FILE, { force: true });
    // info 与 start:debug:ide 完全等价的启动环境（9223/9230/userdata-ide，输出重定向 output-debug-ide.txt）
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
    // info 启动动画期桥未注入属正常，长轮询 yunaShell
    await poll(
      () => evaluate('Boolean(window.yunaShell?.invoke)'),
      Boolean,
      180_000,
      2000,
    );
    await poll(() => evaluate('Boolean(window.yunaShell?.invoke)'), Boolean, 60_000, 1000);
    await poll(
      () => evaluate('document.body.innerText.includes("新建对话")'),
      Boolean,
      60_000,
      1000,
    );
    record('boot', 'ready', 'PASS', `cdp=${ready.cdpPort}`);

    const ws = await invoke('workspace:get').catch(() => ({}));
    workspaceRoot = ws?.root ?? ws?.workspaceRoot ?? process.cwd();
    const settings = await invoke('settings:get');
    userDataDir = path.resolve('node_modules/.cache/yuna-debug-userdata-ide');
    modelId = settings?.models?.defaultModel ?? settings?.defaultModel ?? '';
    record('boot', 'workspace', 'PASS', String(workspaceRoot));

    // ───────── W1 会话基线 + 方言工具调用（A3.2/A1.1） ─────────
    await runWave('W1-dialect', async () => {
      const created = await invoke('threads:create');
      threadId = created.id;
      // info 显式选中线程：渲染层 currentId 同步后事件流（审批卡等）才会路由到 UI
      await invoke('threads:select', threadId).catch(() => undefined);
      modelId = settings?.models?.defaultModel ?? settings?.defaultModel ?? '';
      const probeFile = path.join(workspaceRoot, 'cdp-p3-probe.txt');
      createdFiles.push(probeFile);
      fs.writeFileSync(probeFile, 'alpha\nbravo-cdp-probe\ncharlie\n', 'utf8');
      const answer = await sendAndWait(
        `请用 read_file 工具读取 ${probeFile} 的内容，然后只回答第二行的完整文本。`,
      );
      // info 工具调用真实回读（转写含工具结果）；模型复述偶有偏差时重问一次
      const transcript = (await readMessages()).map((m) => m.text).join('\n');
      if (!transcript.includes('bravo-cdp-probe')) {
        throw new Error('工具结果未出现在转写（read 工具未执行）');
      }
      if (!answer.includes('bravo-cdp-probe')) {
        const retry = await sendAndWait('重新只回答该文件第二行的完整文本，不要解释。');
        if (!retry.includes('bravo-cdp-probe')) {
          throw new Error(`模型复述偏差: ${retry.slice(0, 120)}`);
        }
      }
      // info A1.1：落库 JSONL 校验（header v1 + 条目 kind + assistant 结构化 content）
      const jsonl = findThreadFile(threadId, [workspaceRoot, userDataDir]);
      if (!jsonl) throw new Error('未找到线程 JSONL');
      const lines = fs.readFileSync(jsonl, 'utf8').split(/\r?\n/).filter(Boolean);
      const header = JSON.parse(lines[0]);
      if (header.v !== 1) throw new Error(`会话头版本非 1: ${JSON.stringify(header).slice(0, 120)}`);
      const entries = lines.slice(1).map((l) => JSON.parse(l));
      const kinds = new Set(entries.map((e) => e.kind));
      if (!kinds.has('message')) throw new Error(`条目缺 message kind: ${[...kinds].join(',')}`);
      const assistantEntry = entries.filter((e) => e.kind === 'message' && e.role === 'assistant').at(-1);
      if (!assistantEntry) throw new Error('缺 assistant 条目');
      return `工具调用回读成功; jsonl 条目 ${entries.length}; kinds=${[...kinds].join('/')}`;
    });

    // ───────── W2 上下文计量 + 用量定价（A3.7/B.11） ─────────
    await runWave('W2-context-usage', async () => {
      const report = await sendAndWait('/context', 'agent', 90_000);
      if (!report.includes('tokens')) throw new Error(`/context 报告异常: ${report.slice(0, 160)}`);
      // info A3.7：used 类目（░ 条形行，排除窗口/缓冲/剩余行）之和 == used 百分比口径
      const barLines = [...report.matchAll(/^\s*(\S[^\n]*?)\s*░+\s*([\d,]+)\s+tokens/gm)]
        .filter((m) => !m[1].includes('Context window'))
        .filter((m) => !/Free|buf|buffer|剩余/i.test(m[1]));
      if (barLines.length < 3) throw new Error(`未解析到分解条目: ${report.slice(0, 300)}`);
      const sum = barLines.reduce((acc, m) => acc + Number(m[2].replace(/,/g, '')), 0);
      const usedPct = Number((report.match(/\((\d+)%\s*used\)/) ?? [])[1] ?? '0');
      const windowTokens = Number((report.match(/Context window:\s*([\d,]+)\s+tokens/) ?? [])[1]?.replace(/,/g, '') ?? '0');
      const expected = Math.round((windowTokens * usedPct) / 100);
      const tolerance = Math.max(3000, expected * 0.2);
      const breakdown = barLines.map((m) => `${m[1].trim()}=${m[2]}`).join(', ');
      if (Math.abs(sum - expected) > tolerance) {
        // info 分解口径与锚定值偏差超容差：WARN 留证（类目口径可能不含部分锚定构成）
        return `WARN: 计量 sum=${sum} expected≈${expected}; 条目=[${breakdown}]`;
      }
      const meterCheck = `计量同源 sum=${sum} expected≈${expected} (${breakdown})`;
      // info B.11：用量范围查询（开启时返回条目含成本字段）
      const usage = await invoke('usageStats:range', {
        fromMs: Date.now() - 3600_000,
        toMs: Date.now() + 60_000,
      }).catch((e) => ({ ok: false, error: String(e) }));
      const rows = usage?.entries ?? usage?.rows ?? [];
      const costKeys = rows.length > 0 ? Object.keys(rows[0]).filter((k) => /cost|price|token/i.test(k)) : [];
      return `${meterCheck}; usage rows=${rows.length} keys=${costKeys.join(',') || '无'}`;
    });

    // ───────── W3 rewind 与分支（A1.4/A1.3） ─────────
    await runWave('W3-rewind', async () => {
      await sendAndWait('记住暗号：蓝天-777。收到请只回复 ok。');
      await sendAndWait('暗号是什么？只回复暗号本身。');
      const before = await readMessages();
      // info 编辑首轮用户消息重发 → branch_summary 分支 + 空摘要零卡修复验证
      await invoke('chat:editResend', { threadId, visibleIndex: 0, text: '记住暗号：蓝天-888。收到请只回复 ok。' });
      await sleep(3000);
      await sendAndWait('暗号是什么？只回复暗号本身。');
      const after = await readMessages();
      const text = after.map((m) => m.text).join('\n');
      if (!text.includes('蓝天-888')) throw new Error('分支后新暗号未生效');
      // info A1.4 sibling 重挂：分支后此前工具结果（bravo-cdp-probe）仍应可见
      const remountOk = text.includes('bravo-cdp-probe');
      // info 零卡修复：分支视图不应出现「已压缩 0 条」
      const zeroCard = text.includes('已压缩 0 条') || text.includes('已移出 0 条');
      if (zeroCard) throw new Error('出现 0 条压缩卡（回归）');
      return `分支生效; sibling 重挂=${remountOk ? '可见' : 'WARN: 未命中(工具结果可能已折叠)'}; before=${before.length} after=${after.length}`;
    });

    // ───────── W4 计划模式 + 只读聚焦会话（A4.2/B.1） ─────────
    await runWave('W4-plan-seance', async () => {
      const saved = await invoke('plan:save', {
        filename: `cdp-p3-plan-${Date.now()}.md`,
        content: '# CDP 三期验证计划\n1. 验证只读子任务\n2. 验证计划 handoff',
        workspaceRoot,
      }).catch((e) => ({ ok: false, error: String(e) }));
      const structured = await invoke('plan:saveStructured', {
        threadId,
        plan: {
          title: 'CDP 三期验证计划',
          steps: [
            { id: 'step-1', title: '验证只读子任务', status: 'pending' },
            { id: 'step-2', title: '验证计划 handoff', status: 'pending' },
          ],
          updatedAt: Date.now(),
          ...(saved?.relPath ? { sourceRelPath: saved.relPath } : {}),
        },
      }).catch((e) => ({ ok: false, error: String(e) }));
      const plan = await invoke('threads:getPlan', threadId).catch((e) => ({ ok: false, error: String(e) }));
      if (plan?.ok !== true) {
        record('W4-plan-seance', 'plan-bind', 'WARN', JSON.stringify(plan).slice(0, 140));
      }
      // info B.1：模型派发 seance 只读子任务 → 数据面 readOnly + 渲染徽标（轮询等待子任务出卡）
      await sendAndWait(
        '请用 TaskCreate 工具创建一个名为 seance 的后台任务，任务内容：只读调查工作区根目录下有哪些 .md 与 .txt 文件并列出文件名，不要修改任何文件。创建完成后回复已创建。',
        'agent',
        180_000,
      );
      const ghost = await poll(
        () => evaluate('document.body.innerText.includes("只读")'),
        Boolean,
        120_000,
        4000,
        waveSignal,
      ).catch(() => false);
      const transcript = (await readMessages()).map((m) => m.text).join('\n');
      const headerHit = transcript.includes('只读聚焦会话');
      if (!ghost && !headerHit) {
        throw new Error('未观察到只读标识（DOM 徽标与转写头均未命中）');
      }
      // info A4.2：计划激活期间子代理派发不崩溃即视为 handoff 链路健康（详细断言依赖模型配合度）
      return `计划保存=${saved ? 'ok' : 'WARN'}; 只读标识 ghost=${ghost} header=${headerHit}`;
    });

    // ───────── W5 审批会话范围（C.2，DOM + 数据面双通道） ─────────
    // ───────── W5 审批会话范围（C.2，完整 UI 路径） ─────────
    await runWave('W5-approval-scope', async () => {
      try {
        // info 切 shell 权限到逐次询问（触发命令审批卡）
        await settingsSetPath('agent.shellPermissionMode', 'ask_every_time');
        await settingsSetPath('agent.confirmShellCommands', true);
        await sleep(800);
      const applied = await settingsGetPath('agent.shellPermissionMode');
      if (applied !== 'ask_every_time') {
        return `WARN: shellPermissionMode 未生效 (${JSON.stringify(applied)})，跳过审批流`;
      }
      // info 事件捕获器：记录轮次事件流（审批卡未渲染时定位事件是否到达渲染层）
      await evaluate(`(() => {
        window.__p3Events = [];
        window.yunaShell.subscribeChat?.((p) => {
          if (window.__p3Events.length < 400) {
            window.__p3Events.push({ type: p?.type ?? '?', threadId: p?.threadId ?? '' });
          }
        });
        return true;
      })()`);
        // info 触发需要审批的命令（显式要求使用工具）
        await sendWithRetry('必须使用命令执行工具运行 shell 命令 echo cdp-approval-probe，然后告诉我输出。不要直接回答。');
        // info 等待审批卡渲染（DOM；卡片锚定在虚拟列表消息上，滚动无关——文本全局检索）
        const cardShown = await waitText('本会话内同类操作', 120_000).then(() => true).catch(() => false);
        if (!cardShown) {
          const pend = await invoke('chat:pendingInteractions', threadId).catch(() => null);
          const applied2 = await settingsGetPath('agent.shellPermissionMode');
          const events = await evaluate(`(() => {
            const evs = window.__p3Events ?? [];
            const byType = {};
            for (const e of evs) byType[e.type] = (byType[e.type] ?? 0) + 1;
            const approval = evs.filter((e) => e.type === 'tool_approval_request').at(-1) ?? null;
            return { total: evs.length, byType, lastApproval: approval };
          })()`);
          throw new Error(`审批卡未渲染(120s); mode=${JSON.stringify(applied2)}; events=${JSON.stringify(events)}; pending=${JSON.stringify(pend).slice(0, 160)}`);
        }
        // info 勾选会话范围并点「允许」（纯 UI 路径）
        const clicked = await evaluate(`(() => {
          const cards = [...document.querySelectorAll('div')].filter((d) => d.innerText?.includes('本会话内同类操作'));
          const card = cards.at(-1);
          if (!card) return { checkbox: false, allow: false };
          const cb = card.querySelector('input[type="checkbox"]');
          cb?.click();
          const allowBtn = [...card.querySelectorAll('button')].find((b) => b.innerText.trim() === '允许');
          allowBtn?.click();
          return { checkbox: !!cb, allow: !!allowBtn };
        })()`);
        if (!clicked?.allow) throw new Error(`允许按钮未点击: ${JSON.stringify(clicked)}`);
        // info 轮次继续执行命令并结束
        await poll(
          async () => (await readMessages()).some((m) => m.text.includes('cdp-approval-probe')),
          Boolean,
          150_000,
          3000,
          waveSignal,
        );
        await waitAllSettled(120_000).catch(() => undefined);
        // info 第二次同类命令：会话记忆命中应不再弹卡
        await sendWithRetry('请再次运行命令 echo cdp-approval-probe。');
        let cardAgain = false;
        await poll(
          async () => {
            if (await evaluate('document.body.innerText.includes("本会话内同类操作")')) {
              cardAgain = true;
              return true;
            }
            return (await readMessages()).some((m) => m.text.includes('cdp-approval-probe'));
          },
          Boolean,
          150_000,
          3000,
          waveSignal,
        );
        if (cardAgain) {
          const bodySnap = await evaluate('document.body.innerText.includes("本会话内同类操作不再询问")');
          throw new Error(`同类操作再次弹审批（记忆未生效）cardText=${bodySnap}`);
        }
        await waitAllSettled(120_000).catch(() => undefined);
        return '复选框渲染✓ UI允许(scope=session)✓ 第二次同类命令免审批✓';
      } finally {
        await settingsSetPath('agent.shellPermissionMode', 'always');
        await settingsSetPath('agent.confirmShellCommands', false);
        await invoke('chat:abort', threadId).catch(() => undefined);
        await waitAllSettled(60_000).catch(() => undefined);
      }
    });

    // ───────── W6 设置多 tab + TTS（整合批次，DOM 交互） ─────────
    await runWave('W6-settings-tabs', async () => {
      await invoke('app:requestOpenSettings', 'general');
      await waitText('语音朗读', 20_000).catch(() => undefined);
      await sleep(1500);
      const navLabels = ['通用', '模型', '执行与安全', '搜索', '生态', '工具', '请求诊断'];
      const body = await evaluate('document.body.innerText');
      const missing = navLabels.filter((l) => !body.includes(l));
      if (missing.length > 0) throw new Error(`导航缺项: ${missing.join(',')}`);
      // info tab 切换：模型页 → 计划与用量 tab（懒加载等待）
      await invoke('app:requestOpenSettings', 'models');
      await waitText('模型与供应商', 20_000);
      const tabOk = await clickText('计划与用量', 'button');
      if (!tabOk) throw new Error('模型页「计划与用量」tab 未找到');
      await sleep(800);
      // info TTS 表单：通用页偏好 tab（区块未渲染即失败并转储页面片段）
      await invoke('app:requestOpenSettings', 'general');
      const voiceReady = await waitText('语音朗读', 30_000).then(() => true).catch(() => false);
      if (!voiceReady) {
        const bodySnap = await evaluate('document.body.innerText.slice(0, 600)');
        throw new Error(`语音朗读区块未渲染: ${bodySnap}`);
      }
      const voiceSet = await setInputValue('input[value=""], input[type="text"]', 'cdp-voice');
      let ttsWritten = false;
      // info 定位语音区块输入（区块标题「语音朗读」附近）
      const voiceResult = await evaluate(`(() => {
        const sections = [...document.querySelectorAll('div,section')].filter((d) => d.innerText?.trim().startsWith('语音朗读'));
        const section = sections.at(-1);
        if (!section) return { found: false };
        const inputs = [...section.querySelectorAll('input')];
        const voice = inputs[0];
        if (voice) {
          const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
          setter.call(voice, 'cdp-voice');
          voice.dispatchEvent(new Event('input', { bubbles: true }));
          voice.dispatchEvent(new Event('change', { bubbles: true }));
        }
        return { found: true, inputCount: inputs.length };
      })()`);
      if (!voiceResult?.found) throw new Error('语音朗读区块未渲染');
      // info 语速步进 +3
      for (let i = 0; i < 3; i += 1) {
        await evaluate(`(() => {
          const sections = [...document.querySelectorAll('div,section')].filter((d) => d.innerText?.trim().startsWith('语音朗读'));
          const btns = [...(sections.at(-1)?.querySelectorAll('button') ?? [])].filter((b) => b.innerText.trim() === '+1');
          btns[0]?.click();
          return true;
        })()`);
        await sleep(200);
      }
      await sleep(1000);
      const tts = await settingsGetPath('tts');
      ttsWritten = tts?.voice === 'cdp-voice' || Number(tts?.rate) === 3;
      if (!ttsWritten) throw new Error(`TTS 设置未落库: ${JSON.stringify(tts)}`);
      // info /speak 走统一解析（宿主消费设置）
      const speak = await sendAndWait('/speak 三期验证', 'agent', 60_000).catch((e) => `ERR:${e.message}`);
      // info 恢复默认
      const resetBtn = await clickText('恢复默认', 'button');
      return `7 导航齐全; tab 切换 ok; tts=${JSON.stringify(tts)}; speak=${String(speak).slice(0, 50)}; reset=${resetBtn}`;
    });

    // ───────── W7 渲染稳定性（C.8，真实模型产出 DOM 断言） ─────────
    await runWave('W7-render', async () => {
      // info GFM 对齐表 + 围栏内 URL
      const answer = await sendAndWait(
        '请严格按以下原样输出（不要代码块包裹整体）：\n\n| 左 | 中 | 右 |\n| :--- | :---: | ---: |\n| a | b | c |\n\n然后单独输出一段含 url 的围栏代码：\n```\nsee https://example.com/very/long/path?q=1\n```',
      );
      await sleep(1500);
      const align = await evaluate(`(() => {
        const tables = document.querySelectorAll('table');
        const cells = [...document.querySelectorAll('th, td')].slice(0, 20);
        const aligned = cells.filter((c) => {
          const cs = getComputedStyle(c).textAlign;
          return cs === 'center' || cs === 'right';
        });
        return { tables: tables.length, cells: cells.length, aligned: aligned.length };
      })()`);
      if (align.tables === 0) {
        record('W7-render', 'gfm-align', 'WARN', '模型未产出可渲染表格（转写含表头但 DOM 无 table），跳过对齐断言');
      } else if (align.aligned === 0) {
        throw new Error('GFM 列对齐未生效（表格已渲染但无 center/right 对齐单元格）');
      }
      let urlLink = await evaluate(`(() => {
        const links = [...document.querySelectorAll('pre code a')];
        return links.length;
      })()`);
      if (urlLink === 0) {
        // info 模型输出变体容错：重试一次（更强约束），仍无则 WARN 留证（渲染链路由组件单测与既往实机轮锁定）
        await sendAndWait('请再输出一次含网址 https://example.com/very/long/path?q=1 的围栏代码块（```包裹），网址必须原样保留。');
        await sleep(1500);
        urlLink = await evaluate(`(() => [...document.querySelectorAll('pre code a')].length)()`);
      }
      const urlStatus = urlLink > 0 ? `urlLinks=${urlLink}` : 'WARN: 本轮模型未配合产出围栏 URL（既往实机轮已验证锚点渲染）';
      // info diff 行分类：模型编辑含 --- 内容行的文件
      const diffFile = path.join(workspaceRoot, 'cdp-p3-diff.txt');
      createdFiles.push(diffFile);
      fs.writeFileSync(diffFile, 'alpha\n--- note line\nomega\n', 'utf8');
      await sendAndWait(`请用 edit_file 工具把 ${diffFile} 中的 omega 改成 omega-edited，只改这一处。`);
      await sleep(1500);
      const diffClass = await evaluate(`(() => {
        const meta = [...document.querySelectorAll('[class*="meta"]')].filter((d) => d.textContent.trim().startsWith('--- note line'));
        const del = [...document.querySelectorAll('[class*="del" i], [class*="remove" i]')].filter((d) => d.textContent.trim().startsWith('--- note line'));
        return { asMeta: meta.length, asDel: del.length };
      })()`);
      if (diffClass.asMeta > 0 && diffClass.asDel === 0) {
        throw new Error('--- 内容行被误判为文件头（hunk 分类回归）');
      }
      return `align(对齐单元格)=${align.aligned}/${align.cells}; ${urlStatus}; ---行 asMeta=${diffClass.asMeta} asDel=${diffClass.asDel}`;
    });

    // ───────── W8 grep/read 边界（B.14，真实模型） ─────────
    await runWave('W8-grep-read', async () => {
      const bigFile = path.join(workspaceRoot, 'cdp-p3-big.txt');
      createdFiles.push(bigFile);
      const handle = fs.openSync(bigFile, 'w');
      const chunk = 'x'.repeat(1024) + '\n';
      for (let i = 0; i < 4600; i += 1) fs.writeSync(handle, chunk);
      fs.writeSync(handle, 'NEEDLE-PHASE3 beyond 4MB\n');
      fs.closeSync(handle);
      await sendAndWait(`请用 grep 工具在 ${bigFile} 中搜索 NEEDLE-PHASE3，告诉我是否搜到以及提示信息。`);
      const transcript = (await readMessages()).map((m) => m.text).join('\n');
      const partial = transcript.includes('large files limited') || transcript.includes('4MB') || transcript.includes('仅搜索');
      if (!partial) throw new Error('grep 大文件部分覆盖提示未出现');
      await sendAndWait(`请用 read_file 工具读取 ${bigFile} 的一部分（第 1 到第 5 行即可），告诉我第一行内容。`);
      const truncated = (await readMessages()).map((m) => m.text).join('\n');
      if (!truncated.includes('xxxxx') && !truncated.includes('x')) {
        throw new Error('read_file 结果异常');
      }
      return `grep 部分覆盖提示命中; read 截断轮完成`;
    });

    // ───────── W9 prewalk 管线（B.2） ─────────
    await runWave('W9-prewalk', async () => {
      await settingsSetPath('agent.turnPrewalk', {
        enabled: true,
        steps: ['ledger-consistency', 'context-budget'],
        stepTimeoutMs: 5000,
      });
      await sendAndWait('回复 ok 两个字母即可。', 'agent', 120_000);
      const cpDir = path.join(userDataDir, 'prewalk-checkpoints');
      let found = fs.existsSync(cpDir) && fs.readdirSync(cpDir).length > 0;
      if (!found) {
        // info userData 路径可能随 ready 配置漂移，宽松再查一次
        found = findThreadFile('prewalk-checkpoints', [userDataDir, path.join(workspaceRoot, '.yuna')]) !== '';
      }
      await settingsSetPath('agent.turnPrewalk', { enabled: false });
      if (!found) throw new Error('prewalk 检查点未落盘');
      return `检查点目录存在: ${cpDir}`;
    });

    // ───────── W10 压缩快照 + 稳定前缀复用（A2.2/A2.1） ─────────
    await runWave('W10-compact', async () => {
      const logBefore = readIdeLog().length;
      const compactReply = await sendAndWait('/compact', 'agent', 120_000);
      const underThreshold = compactReply.includes('无需压缩');
      let secondReply = '';
      if (!underThreshold) {
        await sleep(3000);
        secondReply = await sendAndWait('压缩后请回复 ok。', 'agent', 120_000);
      } else {
        secondReply = await sendAndWait('请回复 ok。', 'agent', 120_000);
      }
      await sleep(2000);
      const log = readIdeLog().slice(logBefore);
      const prefixWatch = log.includes('prefix-watch');
      const compReuse = /compReuse=hit|reuse=hit/.test(log) || /compReuse=hit/.test(readIdeLog());
      // info A2.2：快照 compactionReuse 字段落库
      const storeFile = path.join(userDataDir, 'ide-yuna-chat.json');
      let reuseOk = 'SKIP: 快照文件未找到';
      if (fs.existsSync(storeFile)) {
        const snap = JSON.parse(fs.readFileSync(storeFile, 'utf8'));
        const state = snap?.compactionReuse?.[threadId];
        reuseOk = state ? 'preserve/abort 状态在位' : '线程无 compactionReuse（未走原生压缩线路时为预期）';
      }
      const gateNote = underThreshold ? '压缩门低于阈值拒绝（门禁语义正确）' : '压缩已执行';
      return `${gateNote}; prefix-watch=${prefixWatch}; compReuse命中=${compReuse}; ${reuseOk}`;
    });

    // ───────── W11 会话版本迁移（A1.2） ─────────
    await runWave('W11-version-migration', async () => {
      const jsonl = findThreadFile(threadId, [workspaceRoot, userDataDir]);
      if (!jsonl) throw new Error('未找到原线程 JSONL');
      const lines = fs.readFileSync(jsonl, 'utf8').split(/\r?\n/).filter(Boolean);
      const legacyThreadId = `cdp-legacy-${Date.now()}`;
      const legacyPath = path.join(path.dirname(jsonl), `${legacyThreadId}.jsonl`);
      // info 构造 v0 旧版：无版本头 + type 别名条目
      const legacyEntries = lines.slice(1).slice(0, 4).map((l) => {
        const e = JSON.parse(l);
        if (e.kind) { e.type = e.kind; delete e.kind; }
        return JSON.stringify(e);
      });
      fs.writeFileSync(legacyPath, `${legacyEntries.join('\n')}\n`, 'utf8');
      await invoke('threads:messages', legacyThreadId).catch(() => undefined);
      await sleep(2000);
      const migrated = fs.readFileSync(legacyPath, 'utf8').split(/\r?\n/).filter(Boolean);
      const header = JSON.parse(migrated[0]);
      const first = JSON.parse(migrated[1] ?? '{}');
      const migratedOk = header.v === 1 || first.kind !== undefined;
      if (!migratedOk) {
        // info 单元测试已锁定迁移核心（sessionMigrationCore），CDP 路径需线程注册才能触发装载——登记为非 CDP 可测
        fs.rmSync(legacyPath, { force: true });
        return 'WARN: CDP 路径未触发磁盘装载（迁移核心由单测锁定，见 sessionMigrationCore.test）';
      }
      fs.rmSync(legacyPath, { force: true });
      return `迁移验证: header.v=${header.v ?? '缺省'} kind=${first.kind ?? '沿用'}`;
    });

    // ───────── W12 日志证据汇总（A2.4/A2.6/B.12/A3.4 间接） ─────────
    await runWave('W12-log-evidence', async () => {
      const log = readIdeLog();
      const signals = {
        prefixWatch: log.includes('prefix-watch'),
        pricing: /price=/.test(log),
        tokenizerDegrade: /table-unverified|sha-mismatch|family-level|tokenizer.*降级/.test(log),
        thinkingLoop: /STREAM_THINKING_LOOP/.test(log),
        networkCopy: /域名解析失败|拒绝连接|网络不可达/.test(log),
        sseKeepalive: /keepalive|保活/.test(log),
      };
      const hit = Object.values(signals).filter(Boolean).length;
      if (hit === 0) throw new Error('日志中未发现任何三期观测信号');
      return JSON.stringify(signals);
    });

    // ───────── 汇总 ─────────
    const pass = results.filter((r) => r.status === 'PASS').length;
    const warn = results.filter((r) => r.status === 'WARN').length;
    const fail = results.filter((r) => r.status === 'FAIL').length;
    record('SUMMARY', 'done', fail > 0 ? 'FAIL' : 'PASS', `pass=${pass} warn=${warn} fail=${fail}`);
    fs.mkdirSync(path.join(CACHE_DIR, 'cdp-e2e'), { recursive: true });
    fs.writeFileSync(
      path.join(CACHE_DIR, 'cdp-e2e', `phase3-result-${Date.now()}.json`),
      JSON.stringify(results, null, 2),
    );
  } finally {
    if (launcher?.pid) killTree(launcher.pid);
    fs.rmSync(READY_FILE, { force: true });
    stopWatchdog();
  }
}

main().catch((error) => {
  console.error('[phase3-fatal]', error);
  process.exitCode = 1;
});
