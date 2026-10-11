#!/usr/bin/env node
/**
 * @file IDE agent 工具并发调度（shared 并行 / exclusive 独占）CDP 端到端验证脚本
 *
 * 验证对象：src/main/utils/aiRuntime/ide/chat/toolConcurrencyScheduler.ts
 * 被验证行为（真实运行链路，非单测）：
 *   1. 同一轮内多个 shared（只读白名单）工具调用应真正并行执行；
 *   2. exclusive（写/交互类，以及白名单外的未知工具）应独占执行，不得与任何其它工具重叠；
 *   3. 判定只依赖工具执行的事实时序，不校验工具返回内容。
 *
 * 两条可选链路：
 *   - `--real-model`：走真实上游模型（需调试实例 provider 可用），用真实模型的工具调用做端到端验证（推荐）；
 *   - 默认：主进程 Node Inspector（inspectPort，同为 CDP 协议）注入 fetch mock，
 *     仅对携带本脚本标记的 /chat/completions 请求返回确定性的工具调用，其它请求一律透传，
 *     供上游不可用时仍能复现并行/独占语义。
 *
 * 证据与判据：
 *   - 证据取自渲染层 `window.yunaShell.subscribeChat` 的 `tool_result`（工具执行完成，与 execute 结束同拍）；
 *   - `tool_progress` phase='executing' 在「模型产出 tool-call」时就推送，**早于** wrapped execute 真正启动，
 *     只作参考区间展示，**不作判据**。
 *
 * 判定规则：
 *   - PASS_SHARED_PARALLEL_EXCLUSIVE_SERIAL：shared ≥2 且「完成时刻的最小相邻间隔」≤ 阈值（并行成立），
 *     且 exclusive 的完成不早于最后一个 shared（独占成立）；
 *   - PASS_SHARED_PARALLEL：并行成立，但本轮无 exclusive 工具；
 *   - PASS_NO_SHARED_TOOL：无 shared 工具，无并行断言需求；
 *   - FAIL_SHARED_SERIAL：shared ≥2，但最小相邻完成间隔 > 阈值（并行未生效）；
 *   - FAIL_EXCLUSIVE_NOT_EXCLUSIVE：exclusive 的完成早于最后一个 shared（独占被打破）；
 *   - INCONCLUSIVE_NO_MULTI_TOOL / INCONCLUSIVE_NO_SHARED_PAIR：本轮工具数量不足以判定。
 *   （阈值 --span-threshold-ms 默认 500ms；exclusive 比较容差 --exclusive-tolerance-ms 默认 50ms。）
 *
 * 用法：
 *   node scripts/verify-ide-tool-concurrency.mjs --real-model
 *     [--scenario parallel|serial|scale|scale-serial] [--tool-ms 600]
 *     [--cdp-port 9223] [--inspect-port 9230] [--serve-port 13114]
 *     [--model <modelId>] [--text "<prompt>"] [--timeout-ms 180000] [--keep-thread]
 *   前置：
 *   1) `pnpm start:debug:ide` 已启动并写出 node_modules/.cache/yuna-debug/ready-ide.json；
 *   2) 慢端点 fixture 已启动：node scripts/tool-concurrency-stub-server.mjs 8787
 *      （仅作 web__fetch 的真实抓取目标，用于制造可判别的工具耗时）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, '..');
const READY_FILE = path.join(ROOT, 'node_modules/.cache/yuna-debug/ready-ide.json');
const SHOT_DIR = path.join(ROOT, '.yuna/tmp');

/** 请求标记：仅携带此标记的模型请求会被 mock 接管，避免影响真实会话 */
const MARKER = '[[YC_TOOL_CONCURRENCY_VERIFY]]';

/** shared（只读并行白名单）：与 toolConcurrencyScheduler.IDE_SHARED_CONCURRENCY_TOOLS 保持一致 */
const SHARED_TOOLS = new Set([
  'read_file', 'glob', 'grep', 'list_dir', 'view_image', 'memory_read', 'lsp', 'lsp_diagnostics',
  'read', 'job_status', 'TaskList', 'TaskGet', 'TaskOutput', 'TaskCreate', 'wait_agent',
  'list_mcp_resources', 'read_mcp_resource', 'tool_search', 'web__search', 'web__fetch', 'begin_outcome',
]);

/** mock 首轮返回的只读工具调用目标文件（并发读，用于观测 shared 并行） */
const MOCK_FILES = ['package.json', 'tsconfig.json', '.editorconfig'];

/**
 * 默认触发提示词：要求同轮一次性并行发出 2 个「等耗时」慢端点抓取 + 1 个独占工具。
 * 两个 URL 均 ms=800：并行时完成时刻几乎同簇（几十 ms），串行时相邻完成间隔≈800ms，
 * 从而让「最小相邻完成间隔」成为有判别力的判据。同时明确禁止调用其它工具，避免跨批干扰。
 */
const DEFAULT_TEXT = [
  `${MARKER}`,
  '请在同一条助手回复里**一次性**发起下面全部 3 个工具调用（在收到任何工具结果之前就把这 3 个调用全部发出），禁止串行：',
  '1) web__fetch  参数 url=http://127.0.0.1:8787/slow?ms=800&id=a',
  '2) web__fetch  参数 url=http://127.0.0.1:8787/slow?ms=800&id=b',
  '3) TaskStop    参数 taskId=yc-verify-nonexistent',
  '本轮只调用这 3 个工具，不要调用任何其它工具（包括 begin_outcome）。收到结果后用一句话总结。',
].join('\n');

/**
 * 阴性对照提示词（--scenario serial）：强制两个等耗时慢端点「严格串行」。
 * 期望判定 FAIL_SHARED_SERIAL（最小相邻完成间隔≈800ms > 阈值），以此证明判据有判别力、
 * 不会把串行也判成并行（即正例的 PASS 不是恒真）。
 */
const SERIAL_TEXT = [
  `${MARKER}`,
  '请**严格串行**执行下面两步工具调用，第 1 步的结果返回之前不要发起第 2 步：',
  '第 1 步：调用 web__fetch 抓取 http://127.0.0.1:8787/slow?ms=800&id=a',
  '第 2 步：等第 1 步结果返回后，再调用 web__fetch 抓取 http://127.0.0.1:8787/slow?ms=800&id=b',
  '禁止并行：不允许在第 1 步返回前发起第 2 步。两步都完成后用一句话总结。',
].join('\n');

/**
 * 规模化场景提示词（--scenario scale）：一次并发 4 个「等耗时」只读工具。
 * 用于量化并行收益：4 个 600ms 的抓取若并行，工具阶段耗时≈600ms；若串行则为 4×600=2400ms。
 * 只含 shared 工具，不掺 exclusive，避免独占屏障干扰测量。
 */
const SCALE_TEXT = [
  `${MARKER}`,
  '请在同一条助手回复里**一次性**发起下面全部 4 个工具调用（在收到任何工具结果之前就把这 4 个调用全部发出），禁止串行：',
  '1) web__fetch  参数 url=http://127.0.0.1:8787/slow?ms=600&id=a',
  '2) web__fetch  参数 url=http://127.0.0.1:8787/slow?ms=600&id=b',
  '3) web__fetch  参数 url=http://127.0.0.1:8787/slow?ms=600&id=c',
  '4) web__fetch  参数 url=http://127.0.0.1:8787/slow?ms=600&id=d',
  '本轮只调用这 4 个工具，不要调用任何其它工具（包括 begin_outcome）。收到结果后用一句话总结。',
].join('\n');

/** 规模化对照：同一批 4 个 URL 但要求严格串行（用于取得并行的同源对照基线） */
const SCALE_SERIAL_TEXT = [
  `${MARKER}`,
  '请**严格串行**执行下面 4 步工具调用，每一步的结果返回之前不要发起下一步：',
  '第 1 步：web__fetch 抓取 http://127.0.0.1:8787/slow?ms=600&id=a',
  '第 2 步：等第 1 步返回后，web__fetch 抓取 http://127.0.0.1:8787/slow?ms=600&id=b',
  '第 3 步：等第 2 步返回后，web__fetch 抓取 http://127.0.0.1:8787/slow?ms=600&id=c',
  '第 4 步：等第 3 步返回后，web__fetch 抓取 http://127.0.0.1:8787/slow?ms=600&id=d',
  '禁止并行：不允许在上一步返回前发起下一步。四步都完成后用一句话总结。',
].join('\n');

/** 解析命令行参数（--key value 形式） */
function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) {
      out[key] = true;
    } else {
      out[key] = next;
      i += 1;
    }
  }
  return out;
}

/** 读取调试就绪标记文件（缺失时抛错提示先启动 start:debug:ide） */
function readReady() {
  if (!fs.existsSync(READY_FILE)) {
    throw new Error(`未找到就绪标记 ${READY_FILE}；请先执行 pnpm start:debug:ide`);
  }
  return JSON.parse(fs.readFileSync(READY_FILE, 'utf8'));
}

/** 带超时的 fetch JSON */
async function fetchJson(url, options, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    return { status: res.status, body: await res.json() };
  } finally {
    clearTimeout(timer);
  }
}

/** 轮询 CDP /json/list，挑选 IDE 渲染层页面（URL query 携带 yunaWinId） */
async function findIdeTarget(cdpPort, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastError = 'no-target';
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
      const list = await res.json();
      const pages = list.filter((t) => t.type === 'page' && typeof t.url === 'string');
      const ide = pages.find((t) => t.url.includes('yunaWinId'));
      if (ide) return { target: ide, pages };
      lastError = pages.length ? 'candidates but none with yunaWinId' : 'no page target';
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    await new Promise((r) => setTimeout(r, 800));
  }
  throw new Error(`等待 IDE 页面超时（${lastError}）`);
}

/** 定位主进程 Node Inspector target（type=node） */
async function findNodeTarget(inspectPort, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastError = 'no-target';
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${inspectPort}/json/list`);
      const list = await res.json();
      const node = list.find((t) => t.type === 'node' && t.webSocketDebuggerUrl);
      if (node) return node;
      lastError = 'no node target';
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    await new Promise((r) => setTimeout(r, 800));
  }
  throw new Error(`等待主进程 Inspector 超时（${lastError}）`);
}

/** 最小 CDP 客户端（基于 Node 内置 WebSocket），用于渲染层与主进程两条通道 */
class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
  }

  /** 建立连接并挂载消息分发 */
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      const onOpen = () => { cleanup(); resolve(); };
      const onErr = (e) => { cleanup(); reject(new Error(`WS 连接失败: ${e?.message ?? 'unknown'}`)); };
      const cleanup = () => {
        this.ws.removeEventListener('open', onOpen);
        this.ws.removeEventListener('error', onErr);
      };
      this.ws.addEventListener('open', onOpen);
      this.ws.addEventListener('error', onErr);
    });
    this.ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data)); } catch { return; }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message ?? JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    });
  }

  /** 发送 CDP 命令并等待结果 */
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP 超时: ${method}`));
        }
      }, 30000);
    });
  }

  /** 在目标上下文求值（returnByValue） */
  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`evaluate 异常: ${res.exceptionDetails.text}`);
    }
    return res.result?.value;
  }

  close() {
    try { this.ws?.close(); } catch { /* 忽略关闭异常 */ }
  }
}

/** 注入渲染层事件探针（挂到 yunaShell.subscribeChat，记录工具起止事件） */
const PROBE_INSTALL = `(() => {
  const w = window;
  const existing = w.__ideToolConcProbe;
  if (existing && existing.installed) {
    existing.events.length = 0;
    return 'reused';
  }
  const state = { installed: false, hasSubscribe: false, events: [], t0: performance.now() };
  w.__ideToolConcProbe = state;
  try {
    const shell = w.yunaShell;
    if (shell && typeof shell.subscribeChat === 'function') {
      shell.subscribeChat((p) => {
        if (!p || typeof p !== 'object') return;
        const type = p.type;
        if (type === 'tool_call' || type === 'tool_progress' || type === 'tool_result' || type === 'done' || type === 'error') {
          state.events.push({
            t: Math.round(performance.now() * 100) / 100,
            type,
            name: p.name,
            phase: p.phase,
            id: p.toolCallId,
            threadId: p.threadId,
            success: p.success,
            message: typeof p.message === 'string' ? p.message.slice(0, 600) : undefined,
            error: p.error === undefined ? undefined : String(typeof p.error === 'object' ? JSON.stringify(p.error) : p.error).slice(0, 600),
            code: p.code,
          });
          if (state.events.length > 6000) state.events.splice(0, 3000);
        }
      });
      state.hasSubscribe = true;
    }
  } catch (e) {
    state.installError = String(e && e.message ? e.message : e);
  }
  state.installed = true;
  return 'ok';
})()`;

/** 读取并清空探针事件缓冲 */
const PROBE_DRAIN = `(() => {
  const s = window.__ideToolConcProbe;
  if (!s) return { installed: false, events: [] };
  const events = s.events.slice();
  s.events.length = 0;
  return { installed: s.installed, hasSubscribe: s.hasSubscribe, installError: s.installError, events };
})()`;

/** 主进程 fetch mock：仅接管携带 MARKER 且带 tools 的 /chat/completions 请求 */
const buildMockInstall = () => `(() => {
  const MARKER = ${JSON.stringify(MARKER)};
  const FILES = ${JSON.stringify(MOCK_FILES)};
  const g = globalThis;
  if (g.__ycToolVerifyMock) return 'already';
  const origFetch = g.fetch;
  const chunk = (model, delta, finishReason) => 'data: ' + JSON.stringify({
    id: 'chatcmpl-ycverify', object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000),
    model: model || 'ycverify-mock',
    choices: [{ index: 0, delta, finish_reason: finishReason === undefined ? null : finishReason }],
  }) + '\\n\\n';

  // 首轮：同一条 assistant 消息内一次性给出 3 个只读工具调用
  const toolCallSse = (model) => {
    let s = chunk(model, { role: 'assistant', content: '' });
    FILES.forEach((f, i) => {
      s += chunk(model, { tool_calls: [{ index: i, id: 'call_ycverify_' + i, type: 'function', function: { name: 'read_file', arguments: JSON.stringify({ relPath: f }) } }] });
    });
    s += chunk(model, {}, 'tool_calls');
    s += 'data: [DONE]\\n\\n';
    return s;
  };

  // 次轮（tool 结果回传后）：给出收尾文本
  const textSse = (model) => chunk(model, { role: 'assistant', content: '已并行读取三个文件。' })
    + chunk(model, {}, 'stop') + 'data: [DONE]\\n\\n';

  const state = { origFetch, hits: [] };
  g.__ycToolVerifyMock = state;
  g.fetch = async function (input, init) {
    let url = '';
    try { url = typeof input === 'string' ? input : (input && input.url) || ''; } catch { /* 忽略 */ }
    const body = init && typeof init.body === 'string' ? init.body : '';
    if (url.includes('/chat/completions') && body.includes(MARKER)) {
      let parsed = {};
      try { parsed = JSON.parse(body); } catch { parsed = {}; }
      const hasTools = Array.isArray(parsed.tools) && parsed.tools.length > 0;
      if (hasTools) {
        const hasToolMsg = Array.isArray(parsed.messages) && parsed.messages.some((m) => m && m.role === 'tool');
        state.hits.push({ at: Date.now(), stream: parsed.stream === true, hasToolMsg });
        const sse = hasToolMsg ? textSse(parsed.model) : toolCallSse(parsed.model);
        return new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream; charset=utf-8' } });
      }
    }
    return origFetch.apply(this, Array.prototype.slice.call(arguments));
  };
  return 'ok';
})()`;

/** 卸载主进程 fetch mock（还原原始 fetch） */
const MOCK_UNINSTALL = `(() => {
  const g = globalThis;
  const m = g.__ycToolVerifyMock;
  if (!m) return 'absent';
  g.fetch = m.origFetch;
  const hits = m.hits.length;
  delete g.__ycToolVerifyMock;
  return 'restored:' + hits;
})()`;

/** 分析事件序列：配对工具执行区间并判定并行/独占 */
function analyze(events, threadId, spanThresholdMs, exclusiveToleranceMs) {
  const scoped = events.filter((e) => !threadId || !e.threadId || e.threadId === threadId);
  const map = new Map();
  const order = [];
  for (const e of scoped) {
    if (e.type === 'tool_progress' && e.phase === 'executing') {
      const key = e.id || `${e.name}#${order.length}`;
      map.set(key, order.length);
      order.push({ key, name: e.name, start: e.t, end: null });
    } else if (e.type === 'tool_result') {
      let idx = e.id ? map.get(e.id) : undefined;
      if (idx === undefined) {
        for (let i = order.length - 1; i >= 0; i -= 1) {
          if (order[i].name === e.name && order[i].end === null) { idx = i; break; }
        }
      }
      if (idx !== undefined && order[idx].end === null) order[idx].end = e.t;
      else order.push({ key: e.id || `orphan-${order.length}`, name: e.name, start: null, end: e.t });
    }
  }
  const intervals = order
    .filter((o) => o.start !== null || o.end !== null)
    .map((o) => ({ name: o.name, kind: SHARED_TOOLS.has(o.name) ? 'shared' : 'exclusive', start: o.start, end: o.end }));
  const shared = intervals.filter((i) => i.kind === 'shared' && i.start !== null && i.end !== null);
  const exclusive = intervals.filter((i) => i.kind === 'exclusive' && i.start !== null && i.end !== null);

  const overlaps = (a, b) => a.start < b.end && b.start < a.end;
  const sharedOverlapPairs = [];
  for (let i = 0; i < shared.length; i += 1) {
    for (let j = i + 1; j < shared.length; j += 1) {
      if (overlaps(shared[i], shared[j])) sharedOverlapPairs.push([shared[i].name, shared[j].name]);
    }
  }
  const exclusiveOverlaps = [];
  for (const ex of exclusive) {
    for (const other of intervals) {
      if (other === ex || other.start === null || other.end === null) continue;
      if (overlaps(ex, other)) exclusiveOverlaps.push([ex.name, other.name]);
    }
  }

  const errors = scoped.filter((e) => e.type === 'error').map((e) => e.message || e.error || e.code || 'error');

  // ---- 主判据：只看 tool_result 的到达顺序与间隔 ----
  // 渲染层 tool_progress(executing) 发出于「模型产出 tool-call」时刻，早于 wrapped execute 真正启动，
  // 故上面的区间视图仅供参照；可用判据必须落在 tool_result（执行完成）上。
  const results = scoped.filter((e) => e.type === 'tool_result').map((e) => ({ name: e.name, t: e.t }));
  const sharedResults = results.filter((r) => SHARED_TOOLS.has(r.name));
  const exclusiveResults = results.filter((r) => !SHARED_TOOLS.has(r.name));
  const firstShared = sharedResults.length ? Math.min(...sharedResults.map((r) => r.t)) : null;
  const lastShared = sharedResults.length ? Math.max(...sharedResults.map((r) => r.t)) : null;
  const sharedSpan = sharedResults.length >= 2 ? Math.max(0, lastShared - firstShared) : null;
  // 并行主判据：至少两个 shared 的「完成时刻」彼此相邻（最小相邻间隔 ≤ 阈值）。
  // 实测真实模型会分多批调用工具（本轮它会额外调用 begin_outcome），故不能用全体跨度
  // （跨批的工具会把跨度撑到秒级，造成假串行）。改为看「完成时刻的最小相邻间隔」：
  // 两个等耗时慢端点若并行，完成时刻会聚成同一簇（间隔几十 ms）；若串行，间隔≈单工具耗时（数百 ms）。
  const sortedSharedT = sharedResults.map((r) => r.t).sort((a, b) => a - b);
  const sharedGaps = [];
  for (let i = 1; i < sortedSharedT.length; i += 1) {
    sharedGaps.push(sortedSharedT[i] - sortedSharedT[i - 1]);
  }
  const minSharedGap = sharedGaps.length ? Math.min(...sharedGaps) : null;
  const sharedParallel = minSharedGap !== null && minSharedGap <= spanThresholdMs;
  // exclusive 必须等所有 in-flight shared 结束后才开始执行 → 其 result 不早于最后一个 shared 的 result。
  // 容差用于吸收「同一 tick 内多个 tool_result 的推送竞争」观测噪声（实测约 0.1ms 量级）；
  // 真实并行与独占的差异在两个数量级（0ms 级 vs shared 耗时级），容差不会掩盖真实违规。
  const exclusiveBeforeShared = sharedResults.length > 0
    && exclusiveResults.some((r) => r.t < lastShared - exclusiveToleranceMs);

  let verdict;
  if (sharedResults.length + exclusiveResults.length < 2) verdict = 'INCONCLUSIVE_NO_MULTI_TOOL';
  else if (sharedResults.length < 2) verdict = 'INCONCLUSIVE_NO_SHARED_PAIR';
  else if (minSharedGap !== null && minSharedGap > spanThresholdMs) verdict = 'FAIL_SHARED_SERIAL';
  else if (exclusiveBeforeShared) verdict = 'FAIL_EXCLUSIVE_NOT_EXCLUSIVE';
  else if (exclusiveResults.length > 0) verdict = 'PASS_SHARED_PARALLEL_EXCLUSIVE_SERIAL';
  else verdict = 'PASS_SHARED_PARALLEL';

  return {
    verdict,
    intervals,
    sharedOverlapPairs,
    exclusiveOverlaps,
    scopedCount: scoped.length,
    errors,
    results,
    sharedSpan,
    sharedGaps,
    minSharedGap,
    firstShared,
    lastShared,
    sharedParallel,
    exclusiveBeforeShared,
    spanThresholdMs,
  };
}

/** 主流程 */
async function main() {
  const args = parseArgs(process.argv.slice(2));
  const ready = readReady();
  const cdpPort = Number(args['cdp-port'] ?? ready.cdpPort);
  const inspectPort = Number(args['inspect-port'] ?? ready.inspectPort);
  const servePort = Number(args['serve-port'] ?? ready.servePort);
  const timeoutMs = Number(args['timeout-ms'] ?? 180000);
  const spanThresholdMs = Number(args['span-threshold-ms'] ?? 500);
  const exclusiveToleranceMs = Number(args['exclusive-tolerance-ms'] ?? 50);
  const useMock = !args['real-model'];
  const scenario = typeof args.scenario === 'string' ? args.scenario : 'parallel';
  const scenarioText = {
    parallel: DEFAULT_TEXT,
    serial: SERIAL_TEXT,
    scale: SCALE_TEXT,
    'scale-serial': SCALE_SERIAL_TEXT,
  };
  const text = typeof args.text === 'string'
    ? args.text
    : (scenarioText[scenario] ?? DEFAULT_TEXT);
  const modelId = typeof args.model === 'string' ? args.model : '';

  console.log(`[verify] ready-ide: pid=${ready.pid} cdp=${cdpPort} inspect=${inspectPort} serve=${servePort} mock=${useMock}`);

  const { target, pages } = await findIdeTarget(cdpPort, 60000);
  const winId = new URL(target.url).searchParams.get('yunaWinId') || '';
  console.log(`[verify] IDE 页面: yunaWinId=${winId}（共 ${pages.length} 个 page target）`);

  const client = new CdpClient(target.webSocketDebuggerUrl);
  await client.connect();
  await client.send('Runtime.enable');
  await client.send('Page.enable');
  console.log(`[verify] 渲染层探针: ${await client.evaluate(PROBE_INSTALL)}`);

  // 主进程 fetch mock（确定性模型响应）
  let nodeClient = null;
  if (useMock) {
    const nodeTarget = await findNodeTarget(inspectPort, 30000);
    nodeClient = new CdpClient(nodeTarget.webSocketDebuggerUrl);
    await nodeClient.connect();
    await nodeClient.send('Runtime.enable');
    const installed = await nodeClient.evaluate(buildMockInstall());
    console.log(`[verify] 主进程 mock: ${installed}`);
  }

  const rpc = async (action, rpcArgs = []) => {
    const { status, body } = await fetchJson(
      `http://127.0.0.1:${servePort}/api/ide/chat/rpc`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, args: rpcArgs, yunaWinId: winId }),
      },
      20000,
    );
    return { status, body };
  };

  const cleanup = async () => {
    if (nodeClient) {
      try { console.log(`[verify] 卸载 mock: ${await nodeClient.evaluate(MOCK_UNINSTALL)}`); } catch (e) { console.log(`[verify] 卸载 mock 失败: ${e.message}`); }
      nodeClient.close();
    }
    client.close();
  };

  // 创建专用线程（测完删除，避免污染用户会话）
  const created = await rpc('threads:create', []);
  if (!created.body || created.body.ok !== true || !created.body.id) {
    await cleanup();
    throw new Error(`threads:create 失败: ${JSON.stringify(created.body)}`);
  }
  const threadId = created.body.id;
  console.log(`[verify] 新建线程: ${threadId}`);

  await client.evaluate(PROBE_DRAIN);
  const sendBody = { threadId, text, ...(modelId ? { modelId } : {}) };
  const sent = await rpc('chat:send', [sendBody]);
  console.log(`[verify] chat:send -> ${JSON.stringify(sent.body).slice(0, 160)}`);

  const collected = [];
  const deadline = Date.now() + timeoutMs;
  let done = false;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 1000));
    const drained = await client.evaluate(PROBE_DRAIN);
    if (!drained || drained.installed !== true) { console.log('[verify] 警告：探针丢失（页面可能 reload）'); break; }
    if (Array.isArray(drained.events) && drained.events.length) {
      collected.push(...drained.events);
      const last = drained.events[drained.events.length - 1];
      console.log(`[verify] +${drained.events.length} 事件（末条 ${last.type}${last.name ? '/' + last.name : ''}）`);
    }
    if (collected.some((e) => e.type === 'done' || e.type === 'error')) { done = true; break; }
  }

  // 结果落盘 + 截图
  let shotSaved = '';
  try {
    fs.mkdirSync(SHOT_DIR, { recursive: true });
    const shot = await client.send('Page.captureScreenshot', { format: 'png' });
    shotSaved = path.join(SHOT_DIR, `ide-tool-concurrency-${Date.now()}.png`);
    fs.writeFileSync(shotSaved, Buffer.from(shot.data, 'base64'));
  } catch (e) {
    console.log(`[verify] 截图失败（非致命）: ${e instanceof Error ? e.message : String(e)}`);
  }
  const rawPath = path.join(SHOT_DIR, `ide-tool-concurrency-events-${Date.now()}.json`);
  fs.writeFileSync(rawPath, JSON.stringify({ threadId, done, mock: useMock, events: collected }, null, 2));

  const result = analyze(collected, threadId, spanThresholdMs, exclusiveToleranceMs);
  console.log('\n================ 验证结果 ================');
  console.log(`轮次结束: ${done ? '是' : '否（超时）'}`);
  console.log(`判定: ${result.verdict}`);
  const base = result.results.length ? Math.min(...result.results.map((r) => r.t)) : 0;
  console.log(`tool_result 序列（相对首个结果的毫秒偏移）:`);
  for (const r of result.results) {
    console.log(`  ${SHARED_TOOLS.has(r.name) ? '[shared]' : '[exclusive]'} ${r.name}  +${(r.t - base).toFixed(1)}ms`);
  }
  const gapText = result.minSharedGap === null ? 'n/a' : `${result.minSharedGap.toFixed(1)}ms`;
  console.log(`shared 相邻完成间隔: ${JSON.stringify((result.sharedGaps ?? []).map((g) => Number(g.toFixed(1))))}`);
  console.log(`最小相邻间隔: ${gapText}（阈值 ${spanThresholdMs}ms → ${result.sharedParallel ? '并行' : '串行/证据不足'}）`);
  if (result.sharedSpan !== null) console.log(`（参考）shared 全体跨度: ${result.sharedSpan.toFixed(1)}ms（含跨批工具，不作判据）`);
  console.log(`exclusive 是否早于最后一个 shared（容差 ${exclusiveToleranceMs}ms）: ${result.exclusiveBeforeShared}`);
  console.log(`（参考）区间重叠对: ${JSON.stringify(result.sharedOverlapPairs)}；exclusive 越界重叠: ${JSON.stringify(result.exclusiveOverlaps)}`);
  // ---- 并行收益量化 ----
  // 工具阶段耗时：串行 = N×T；并行 ≈ T + 实测完成跨度（首尾差）。
  // T 由 --tool-ms 提供（本地慢端点自设定的延迟，非推测值）。
  const toolMs = Number(args['tool-ms'] ?? 600);
  // 并发簇 = 与首个 shared 完成时刻相差不超过阈值的那些 shared（跨批工具不参与，避免污染计数）。
  const sharedTimes = result.results.filter((r) => SHARED_TOOLS.has(r.name)).map((r) => r.t);
  const cluster = sharedTimes.length ? sharedTimes.filter((t) => t - Math.min(...sharedTimes) <= spanThresholdMs) : [];
  if (cluster.length >= 2) {
    const clusterSpan = Math.max(...cluster) - Math.min(...cluster);
    const serialPhase = cluster.length * toolMs;
    const observedPhase = toolMs + clusterSpan;
    console.log(`并行收益（${cluster.length} 个同批 ${toolMs}ms 等耗时只读工具）:`);
    console.log(`  串行预期完成跨度 ${(cluster.length - 1) * toolMs}ms → 实测 ${clusterSpan.toFixed(1)}ms`);
    console.log(`  工具阶段耗时 串行 ${serialPhase}ms → 实测≈${observedPhase.toFixed(1)}ms，加速比 ≈${(serialPhase / observedPhase).toFixed(2)}×`);
  }
  if (result.errors.length) console.log(`错误事件: ${JSON.stringify(result.errors)}`);
  console.log(`原始事件: ${rawPath}`);
  if (shotSaved) console.log(`截图: ${shotSaved}`);

  if (!args['keep-thread']) {
    const del = await rpc('threads:delete', [threadId]);
    console.log(`[verify] 清理线程: ${JSON.stringify(del.body).slice(0, 120)}`);
  }

  await cleanup();
  process.exit(result.verdict.startsWith('PASS') ? 0 : 1);
}

main().catch((err) => {
  console.error(`[verify] 失败: ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
  process.exit(2);
});
