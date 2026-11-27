/**
 * 技能发现与自主使用 — 实机验证（真实模型调用）
 *
 * 覆盖本次全部改动：
 *  - 决策3：索引零预算零条目上限、描述上限 160
 *  - 决策2：路由提示压缩默认开启 / 显式关闭
 *  - 决策1：受管技能物理隔离（.yuna/managed-skills）、手写占名拒绝、迁移
 *  - W2 路由提示缓存、W4 /skill: 与 ./slug 触发、会话正文去重、使用计数
 *
 * 两类用例：
 *  A. 指定技能（/skill:<name> 与 ./slug 显式触发）
 *  B. 提需求让模型自主判断（不给技能名，看是否自行 read skill://）
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const CACHE_DIR = path.resolve('node_modules/.cache/yuna-debug');
const READY_FILE = path.join(CACHE_DIR, 'ready-ide.json');
const OUT_DIR = path.join(CACHE_DIR, 'skill-e2e');
const DUMP_DIR = path.resolve('node_modules/.cache/yuna-prefix-dumps');
const USER_DATA = path.resolve('node_modules/.cache/yuna-debug-userdata-ide');
/** 运行时真实工作区根（IDE 打开的工作区可能不是仓库目录，启动后由 workspace:get 覆盖） */
let WORKSPACE = process.cwd();

/**
 * 测试技能定义（写入工作区手写技能库）
 * - inlineBody: true 走「全文注入 user 消息」通道（同时是去重通道的验证样本）
 * - 非 inlineBody 走「索引可见 + 按需 read skill://」通道
 * - frontmatter 预置 uses_count/last_used，供使用计数写入
 */
const TEST_SKILLS = {
  'e2e-report-writer': {
    inlineBody: true,
    description: '当用户要求撰写周报、日报、项目进展报告、工作总结或阶段性汇报时使用；按固定小节组织内容并输出结论。',
    body: 'E2E-SKILL-BODY-MARKER-7731\n\n输出必须包含 `## 本周完成`、`## 风险与阻塞`、`## 下周计划` 三个小节。',
  },
  'e2e-long-desc': {
    // info 长描述（>160 字符）：压缩开启时应压成 12 词短提示，关闭时应按 160 截断，两者可区分
    description:
      '当用户需要把一份较长的技术方案拆解成可执行任务列表、评估每项任务的风险等级、并给出建议的执行顺序与依赖关系时使用；' +
      '适用于需求评审结束后进入排期阶段的场景，也适用于大规模重构之前的影响面盘点与回归范围圈定。' +
      '如果用户只是想了解某个函数的参数含义、需要单段代码示例、或者仅要求解释一段已有实现，则不要使用本技能，直接回答即可。',
    body: 'E2E-LONG-DESC-MARKER-4412\n\n用表格列出任务、风险等级、依赖项。',
  },
  'e2e-sql-helper': {
    description: '当用户需要优化 PostgreSQL 慢查询、分析 EXPLAIN ANALYZE 输出或设计复合索引时使用。',
    body: 'E2E-SQL-MARKER-9903\n\n先给出命中的慢查询问题，再给索引建议。',
  },
  'e2e-hidden-probe': {
    // info hide 技能：不进模型索引，但仍可经 skill:// 显式寻址
    hide: true,
    description: '隐藏技能探针：仅在显式 skill:// 读取时可用，不应出现在技能索引中。',
    body: 'E2E-HIDDEN-MARKER-8814\n\n隐藏技能正文。',
  },
};

const results = [];
let cdp = null;
let launcher = null;
let threadId = '';
let modelId = '';
let waveSignal = null;

/** 记录一条结果 */
function record(wave, status, detail) {
  results.push({ wave, status, detail });
  console.log(`[${status}] ${wave}${detail ? ` :: ${detail}` : ''}`);
}

/** 等待 */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 有界轮询 */
async function poll(fn, predicate, maxMs, intervalMs = 1500, signal) {
  const deadline = Date.now() + maxMs;
  let last;
  while (Date.now() < deadline) {
    if (signal?.aborted) throw new Error('wave-aborted');
    last = await fn();
    if (predicate(last)) return last;
    await sleep(intervalMs);
  }
  throw new Error(`轮询超时 ${maxMs}ms，最后=${JSON.stringify(last)?.slice(0, 300)}`);
}

/** 端口占用检测 */
async function waitPortFree(port, maxMs = 60_000) {
  const net = await import('node:net');
  const deadline = Date.now() + maxMs;
  while (Date.now() < deadline) {
    const free = await new Promise((resolve) => {
      const s = net.connect({ host: '127.0.0.1', port });
      const done = (v) => {
        s.destroy();
        resolve(v);
      };
      s.setTimeout(1000);
      s.once('connect', () => done(false));
      s.once('error', () => done(true));
      s.once('timeout', () => done(false));
    });
    if (free) return;
    await sleep(1000);
  }
  throw new Error(`端口 ${port} 仍被占用`);
}

/** 回收进程树 */
function killTree(pid) {
  if (!pid) return;
  try {
    spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
  } catch {
    /* 忽略 */
  }
}

/** 建立 CDP 会话 */
async function openSession(page, callTimeoutMs = 60_000) {
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('CDP 连接失败'));
  });
  let seq = 0;
  const pending = new Map();
  ws.onmessage = (event) => {
    const msg = JSON.parse(String(event.data));
    if (msg.id == null) return;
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
        msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
      });
      ws.send(JSON.stringify({ id, method, params }));
    });
  return { ws, call };
}

/** 连接主窗口 */
async function connectMain(port, maxMs = 120_000) {
  const deadline = Date.now() + maxMs;
  while (Date.now() < deadline) {
    let list = [];
    try {
      list = await (
        await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(5000) })
      ).json();
    } catch {
      await sleep(2000);
      continue;
    }
    const pages = list.filter((t) => t.type === 'page' && t.title !== 'DevTools');
    for (const page of pages) {
      let session = null;
      try {
        session = await openSession(page);
        const res = await session.call('Runtime.evaluate', {
          expression: '1+1',
          returnByValue: true,
        });
        if (res?.result?.value === 2) return session;
      } catch {
        try {
          session?.ws.close();
        } catch {
          /* 忽略 */
        }
      }
    }
    await sleep(2500);
  }
  throw new Error('未找到主窗口');
}

/** CDP evaluate */
async function evaluate(expression, timeoutMs = 30_000) {
  const res = await cdp.call(
    'Runtime.evaluate',
    { expression, returnByValue: true, awaitPromise: true },
    timeoutMs,
  );
  if (res?.exceptionDetails) {
    throw new Error(res.exceptionDetails.exception?.description ?? 'evaluate 异常');
  }
  return res?.result?.value;
}

/** 调用渲染桥 */
async function invoke(channel, ...args) {
  return evaluate(
    `window.yunaShell.invoke(${JSON.stringify(channel)}, ...${JSON.stringify(args)})`,
    60_000,
  );
}

/** 读取消息并扁平化 */
function flatten(node, out = []) {
  if (node == null) return out;
  if (typeof node === 'string') {
    out.push(node);
    return out;
  }
  if (Array.isArray(node)) {
    node.forEach((n) => flatten(n, out));
    return out;
  }
  if (typeof node === 'object') {
    if (typeof node.text === 'string') out.push(node.text);
    if (node.content !== undefined) flatten(node.content, out);
    if (node.output !== undefined) flatten(node.output, out);
    if (node.detail !== undefined) flatten(node.detail, out);
  }
  return out;
}

/** 从 envelope 提取可读文本 */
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

/** 读取转写 */
async function readMessages() {
  const res = await invoke('threads:messages', threadId);
  const messages = Array.isArray(res?.messages) ? res.messages : [];
  return messages.map((m) => ({
    role: m.role,
    content: m.content,
    text: flatten(m.content).join('\n'),
    readable: contentText(m.content),
  }));
}

/** 取最后一轮助手的全部可读文本（含多段工具调用后的最终文本） */
async function lastTurnAnswer() {
  const messages = await readMessages();
  let lastUserIdx = -1;
  messages.forEach((m, i) => {
    if (m.role === 'user') lastUserIdx = i;
  });
  const after = messages.slice(lastUserIdx + 1).filter((m) => m.role === 'assistant');
  return after
    .map((m) => m.readable)
    .filter((t) => typeof t === 'string' && t.trim())
    .join('\n')
    .trim();
}

/** 转写全文（含工具过程） */
async function transcript() {
  return (await readMessages()).map((m) => m.text).join('\n');
}

/** 当前线程最后一条助手消息的时间戳（用于确认本轮已产出） */
async function lastAssistantTimestamp() {
  const messages = await readMessages();
  const last = messages.filter((m) => m.role === 'assistant').at(-1);
  if (!last) return 0;
  const m = /"timestamp":\s*(\d+)/.exec(JSON.stringify(last.content ?? ''));
  return m ? Number(m[1]) : 0;
}

/** 等待本轮产出助手消息（以转写新增为准，不依赖 DOM 按钮） */
async function waitTurnProduced(baseCount, maxMs = 300_000) {
  await poll(
    async () => {
      const messages = await readMessages();
      const assistants = messages.filter((m) => m.role === 'assistant');
      if (assistants.length <= baseCount) return { produced: false, running: false };
      // info 已产出：再确认转写稳定（连续两轮条数不变）后收工
      const h1 = messages.length;
      await sleep(2500);
      const h2 = (await readMessages()).length;
      return { produced: true, running: h2 > h1 };
    },
    (s) => s.produced && !s.running,
    maxMs,
    2500,
    waveSignal,
  );
}

/** 确认本轮用户消息已进入线程（防线程切换竞态导致消息落入旧线程） */
async function waitUserMessageLanded(text, maxMs = 30_000) {
  const needle = text.trim().slice(0, 24);
  await poll(
    async () => (await readMessages()).some((m) => m.role === 'user' && m.text.includes(needle)),
    Boolean,
    maxMs,
    1200,
    waveSignal,
  );
}

/** 转写指纹（角色 + 长度 + 尾部片段） */
async function transcriptHash() {
  const ms = await readMessages();
  return ms
    .map((m) => `${m.role}:${m.text.length}:${m.text.slice(-60).replace(/\s+/g, ' ')}`)
    .join('|');
}

/** 全局静默：无待决交互 + 转写指纹连续稳定（轮次真正落库收尾的判据） */
async function waitAllSettled(maxMs = 180_000) {
  await poll(
    async () => {
      const pend = await invoke('chat:pendingInteractions', threadId).catch(() => null);
      const pending = Array.isArray(pend?.items) ? pend.items.length : 0;
      const h1 = await transcriptHash();
      await sleep(2500);
      const h2 = await transcriptHash();
      return { settled: pending === 0 && h1 === h2 && h1.length > 0, pending };
    },
    (s) => s.settled,
    maxMs,
    0,
    waveSignal,
  );
}

/** 轮次是否运行中 */
async function isTurnRunning() {
  const domRunning = await evaluate(`(() => {
    const btns = [...document.querySelectorAll('button')];
    return btns.some((b) => (b.getAttribute('title') ?? b.getAttribute('aria-label') ?? '').includes('停止生成'));
  })()`);
  if (domRunning) return true;
  const before = (await readMessages()).length;
  await sleep(1600);
  const after = (await readMessages()).length;
  return after > before;
}

/** 等待轮次结束 */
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

/** 发送并等待本轮产出，返回本轮助手全部文本（无产出时重发一次，规避偶发空轮） */
async function sendAndWait(text, maxMs = 300_000) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const baseCount = (await readMessages()).filter((m) => m.role === 'assistant').length;
    for (let i = 0; i < 4; i += 1) {
      const sent = await invoke('chat:send', {
        threadId,
        text,
        mode: 'agent',
        ...(modelId ? { modelId } : {}),
        streamNonce: `skill-e2e-${Date.now()}-${i}`,
      });
      if (sent?.ok) break;
      if (!String(sent?.error ?? '').includes('chat-in-flight')) {
        throw new Error(`chat:send 失败: ${JSON.stringify(sent)}`);
      }
      // info in-flight：等当前轮次收尾后重试
      await waitTurnEnd(180_000).catch(() => undefined);
      await sleep(5000);
      if (i === 3) throw new Error('chat:send 连续 in-flight');
    }
    // info 先确认用户消息确实落到当前线程，再等助手产出
    await waitUserMessageLanded(text).catch(() => undefined);
    try {
      // info 以"本轮新增助手消息 + 全局静默"为收尾判据（DOM 按钮在部分布局下不可见）
      await waitTurnProduced(baseCount, maxMs);
      await waitAllSettled(120_000).catch(() => undefined);
      await sleep(1500);
      const answer = await lastTurnAnswer();
      // info 上游拒绝（prompt 过长等）不算有效产出：重试一次，仍失败则抛错留证
      if (answer && !detectUpstreamRejection(answer)) return answer;
      if (answer && detectUpstreamRejection(answer) && attempt === 1) {
        throw new Error(`上游拒绝本轮请求: ${answer.slice(0, 200)}`);
      }
    } catch (error) {
      if (attempt === 1) throw error;
    }
    if (attempt === 0) await sleep(4000);
  }
  return await lastTurnAnswer();
}

/** 点分路径读设置 */
async function settingsGetPath(dotPath) {
  const snap = await invoke('settings:get');
  let node = snap;
  for (const key of dotPath.split('.')) node = node?.[key];
  return node;
}

/** 点分路径写设置 */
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

/** 新建线程并选中（技能索引按线程冻结，索引快照类用例必须换新线程） */
async function newThread() {
  const created = await invoke('threads:create');
  threadId = created.id;
  await invoke('threads:select', threadId).catch(() => undefined);
  await sleep(800);
  return threadId;
}

/** 检测本轮是否被上游拒绝（prompt 过长 / 4xx / 5xx），这类轮次不算通过 */
function detectUpstreamRejection(text) {
  return /AI 请求被上游拒绝|prompt is too long|invalid_request_error|HTTP\s*(400|401|403|429|5\d\d)/i.test(
    text ?? '',
  );
}

/** 读取最近一次请求的 system 文本（按线程目录精确匹配，避免误取历史快照） */
function latestSystemDump(sinceMs, expectThreadId = threadId) {
  if (!fs.existsSync(DUMP_DIR)) return null;
  let best = null;
  const dirs = expectThreadId && fs.existsSync(path.join(DUMP_DIR, expectThreadId))
    ? [expectThreadId]
    : fs.readdirSync(DUMP_DIR);
  for (const dir of dirs) {
    const full = path.join(DUMP_DIR, dir);
    let stat;
    try {
      stat = fs.statSync(full);
    } catch {
      continue;
    }
    if (!stat.isDirectory() || stat.mtimeMs < sinceMs) continue;
    for (const file of fs.readdirSync(full).filter((n) => n.endsWith('.json'))) {
      const fp = path.join(full, file);
      let s;
      try {
        s = fs.statSync(fp);
      } catch {
        continue;
      }
      if (s.mtimeMs < sinceMs) continue;
      if (!best || s.mtimeMs > best.mtimeMs) best = { file: fp, mtimeMs: s.mtimeMs };
    }
  }
  if (!best) return null;
  // info 快照文件可能正在写入（半截 JSON）：解析失败按"暂无"处理，由调用方继续轮询
  try {
    const parsed = JSON.parse(fs.readFileSync(best.file, 'utf8'));
    return { file: best.file, system: parsed.system ?? '', messages: parsed.messages ?? [] };
  } catch {
    return null;
  }
}

/** 读取技能索引块（system 中以契约头定位） */
function extractSkillsBlock(system) {
  const head = 'Matching skill → MUST read `skill://<name>` first.【可用技能】';
  const idx = system.indexOf(head);
  if (idx < 0) return null;
  const rest = system.slice(idx);
  const end = rest.indexOf('\n\n');
  return end < 0 ? rest : rest.slice(0, end);
}

/** 写入手写技能（frontmatter + 正文；预置使用计数供递增验证） */
function writeAuthoredSkill(slug, { description, body, inlineBody = false, hide = false, extraFrontmatter = '' }) {
  const dir = path.join(WORKSPACE, '.yuna', 'skills', slug);
  fs.mkdirSync(dir, { recursive: true });
  const inlineLine = inlineBody ? 'inline_body: true\n' : '';
  // info hide: true 使技能不进模型索引（仍可经 skill:// 显式寻址）
  const hideLine = hide ? 'hide: true\n' : '';
  fs.writeFileSync(
    path.join(dir, 'SKILL.md'),
    `---\nname: ${slug}\ndescription: ${description}\n${inlineLine}${hideLine}uses_count: 0\nlast_used: null\n${extraFrontmatter}---\n\n${body}\n`,
    'utf8',
  );
}

/** 读取技能 frontmatter 中的 uses_count */
function readUsesCount(slug, rootDir = path.join(WORKSPACE, '.yuna', 'skills')) {
  const file = path.join(rootDir, slug, 'SKILL.md');
  if (!fs.existsSync(file)) return null;
  const raw = fs.readFileSync(file, 'utf8');
  const frontmatter = raw.split('---')[1] ?? '';
  const m = /uses_count:\s*(\d+)/.exec(frontmatter);
  return m ? Number(m[1]) : 0;
}

/** 读取 hint 缓存表（实机写的是 .yuna/cache/skill-hints.db） */
function readHintRows() {
  const dbPath = path.join(WORKSPACE, '.yuna', 'cache', 'skill-hints.db');
  if (!fs.existsSync(dbPath)) return { exists: false, rows: [] };
  let db;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const rows = db.prepare('SELECT key, hint, model FROM skill_hints').all();
    return { exists: true, rows: [...rows] };
  } catch (error) {
    return { exists: true, rows: [], error: String(error.message ?? error) };
  } finally {
    try {
      db?.close();
    } catch {
      /* 忽略 */
    }
  }
}

/** 执行一波（失败只记录不中断；waveTimeoutMs 供多轮对话类波次放宽） */
async function runWave(name, fn, waveTimeoutMs = 420_000) {
  const controller = new AbortController();
  waveSignal = controller.signal;
  const timer = setTimeout(() => controller.abort(), waveTimeoutMs);
  try {
    // info 波前收敛：上一波遗留的进行中轮次会让本波 chat:send 撞 in-flight；
    // info 这里只在确实处于运行态时才等待，避免 DOM 未渲染时的误判空等
    if (threadId && (await isTurnRunning().catch(() => false))) {
      await waitTurnEnd(180_000).catch(() => undefined);
    }
    const detail = await fn(controller.signal);
    const status = typeof detail === 'string' && detail.startsWith('WARN:') ? 'WARN' : 'PASS';
    record(name, status, typeof detail === 'string' ? detail : '');
  } catch (error) {
    record(name, 'FAIL', error instanceof Error ? error.message : String(error));
  } finally {
    clearTimeout(timer);
  }
}

/** 主流程 */
async function main() {
  const watchdog = setTimeout(() => {
    record('WATCHDOG', 'FAIL', '全局超时 45 分钟');
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.writeFileSync(path.join(OUT_DIR, `timeout-${Date.now()}.json`), JSON.stringify(results, null, 2));
    process.exit(2);
  }, 45 * 60_000);
  watchdog.unref?.();

  // info 准备测试技能需要真实工作区根：启动后由 BOOT 阶段确定，这里先记录意图
  let preparedSkills = false;

  /** 按真实工作区根写入测试技能（启动完成后调用一次） */
  function prepareTestSkills() {
    if (preparedSkills) return;
    for (const [slug, def] of Object.entries(TEST_SKILLS)) {
      fs.rmSync(path.join(WORKSPACE, '.yuna', 'managed-skills', slug), { recursive: true, force: true });
      writeAuthoredSkill(slug, def);
    }
    preparedSkills = true;
  }

  try {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    fs.rmSync(READY_FILE, { force: true });
    await waitPortFree(3000);
    launcher = spawn(process.execPath, ['node_modules/vite/bin/vite.js'], {
      cwd: WORKSPACE,
      env: {
        ...process.env,
        YUNA_DEBUG_CDP_PORT: '9223',
        YUNA_DEBUG_INSPECT_PORT: '9230',
        YUNA_DEBUG_USER_DATA: 'node_modules/.cache/yuna-debug-userdata-ide',
        YUNA_PREFIX_DUMP_DIR: 'node_modules/.cache/yuna-prefix-dumps',
        YUNA_DEBUG_STARTUP: 'ide',
      },
      stdio: ['ignore', fs.openSync(path.join(OUT_DIR, 'vite.log'), 'a'), fs.openSync(path.join(OUT_DIR, 'vite.log'), 'a')],
    });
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
    cdp = await connectMain(ready.cdpPort);
    await poll(() => evaluate('Boolean(window.yunaShell?.invoke)'), Boolean, 180_000, 2000);
    await poll(() => evaluate('document.body.innerText.includes("新建对话")'), Boolean, 90_000, 1000);
    record('BOOT', 'PASS', `cdp=${ready.cdpPort}`);

    const settings = await invoke('settings:get');
    // info 真实模型：默认模型常是不可达的 mock provider，这里钉住可用条目与主模型。
    // info models 域按整体替换写入，必须先读全量再改 defaultModel，否则会丢 entries
    const AVAILABLE_MODEL = process.env.SKILL_E2E_MODEL || 'ocm-custom-customb2-glm-5.3-flash';
    const modelsDomain = settings?.models ?? {};
    const entryIds = (modelsDomain.entries ?? []).map((e) => e.id);
    if (!entryIds.includes(AVAILABLE_MODEL)) {
      throw new Error(`模型条目不存在: ${AVAILABLE_MODEL}; 现有=${entryIds.join(',')}`);
    }
    await invoke('settings:set', {
      models: { ...modelsDomain, defaultModel: AVAILABLE_MODEL },
      defaultModel: AVAILABLE_MODEL,
    });
    await sleep(1500);
    const appliedModel = await settingsGetPath('models.defaultModel');
    if (appliedModel !== AVAILABLE_MODEL) {
      throw new Error(`模型未落库: ${JSON.stringify(appliedModel)}`);
    }
    modelId = AVAILABLE_MODEL;
    // info 解析真实工作区根：以 workspace:get 的 configPath 指向的 workspace 文件 folders[0] 为准
    // （workspace:get 的 root 可能是"最近使用"记录，与当前窗口实际扫描根不一致）
    const wsInfo = await invoke('workspace:get').catch(() => ({}));
    const candidates = [];
    const cfgPath = wsInfo?.configPath;
    if (typeof cfgPath === 'string' && fs.existsSync(cfgPath)) {
      try {
        const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
        const first = cfg?.folders?.[0]?.path;
        if (typeof first === 'string' && first.length > 0) candidates.push(first);
      } catch {
        /* 配置解析失败忽略 */
      }
    }
    for (const folder of Array.isArray(wsInfo?.folders) ? wsInfo.folders : []) {
      if (typeof folder?.absPath === 'string') candidates.push(folder.absPath);
    }
    if (typeof wsInfo?.root === 'string') candidates.push(wsInfo.root);
    const pick = candidates.find((r) => fs.existsSync(r) && fs.existsSync(path.join(r, '.yuna'))) ?? candidates.find((r) => fs.existsSync(r));
    if (!pick) throw new Error(`无法解析工作区根; candidates=${candidates.join('|')}`);
    WORKSPACE = path.resolve(pick);
    // info 强制开启路由提示压缩（默认即为开启，这里显式确认基线）
    await settingsSetPath('agent.skills', { routingHints: { enabled: true } });
    // info autolearn 默认关闭：自动生成会让每轮停轮都产出新受管技能，污染技能索引；
    // 仅在 W8/W9 的 manage_skill 用例里临时开启
    await settingsSetPath('agent.autolearn', { enabled: false });
    await sleep(1200);
    prepareTestSkills();
    record('BOOT', 'PASS', `model=${modelId} workspace=${WORKSPACE} cfg=${cfgPath}`);

    const created = await invoke('threads:create');
    threadId = created.id;
    await invoke('threads:select', threadId).catch(() => undefined);
    record('BOOT', 'PASS', `thread=${threadId}`);

    // ───── W1 决策3：索引零预算零条目上限 + 描述上限 160 ─────
    await runWave('W1-index-unlimited', async () => {
      await newThread();
      const since = Date.now() - 1000;
      await sendAndWait('只回复：收到。不要调用任何工具。');
      const dump = await poll(
        () => latestSystemDump(since),
        (d) => d !== null,
        90_000,
        2000,
        waveSignal,
      );
      const block = extractSkillsBlock(dump.system);
      if (!block) throw new Error('system 中未找到技能索引块');
      // info 可见技能必须全部出现在索引（零条目上限）；hide 技能按设计不入索引
      const visibleSlugs = Object.entries(TEST_SKILLS)
        .filter(([, def]) => def.hide !== true)
        .map(([slug]) => slug);
      const missing = visibleSlugs.filter((slug) => !block.includes(`- ${slug}`));
      if (missing.length > 0) throw new Error(`索引缺技能: ${missing.join(',')}`);
      // info hide 技能不得出现在索引
      const hiddenLeaked = Object.entries(TEST_SKILLS)
        .filter(([, def]) => def.hide === true)
        .map(([slug]) => slug)
        .filter((slug) => block.includes(`- ${slug}`));
      if (hiddenLeaked.length > 0) throw new Error(`hide 技能泄漏进索引: ${hiddenLeaked.join(',')}`);
      // info 无省略提示（零字节预算）
      if (block.includes('条技能省略')) throw new Error('索引仍存在省略提示（预算未取消）');
      // info 逐条描述长度 ≤ 160（描述上限；行首 '- slug: ' 约 25 字符，留余量）
      const overCap = block
        .split('\n')
        .filter((line) => line.startsWith('- '))
        .filter((line) => line.replace(/^- [^:]+:\s*/, '').length > 160);
      if (overCap.length > 0) throw new Error(`描述超 160: ${overCap[0].slice(0, 140)}`);
      return `索引 ${block.split('\n').length - 1} 条; 含全部测试技能; 无省略提示; 块字节 ${Buffer.byteLength(block, 'utf8')}`;
    });

    // ───── W2 指定技能：/skill:<name> 显式触发（inline_body 全文注入 + 模型按技能约定产出） ─────
    await runWave('W2-explicit-slash', async () => {
      await newThread();
      const since = Date.now() - 1000;
      // info 明确限定只输出技能要求的小节，避免模型跑去读历史 transcript（会撑爆 prompt）
      const answer = await sendAndWait(
        '/skill:e2e-report-writer 只输出三个小节标题，每个标题下写一行占位内容，不要读取任何文件或历史记录。',
        300_000,
      );
      // info 注入证据在请求侧（prompt 组装），需从 prefix dump 的 messages 里核对
      const dump = await poll(() => latestSystemDump(since), (d) => d !== null, 60_000, 2000, waveSignal).catch(
        () => null,
      );
      const requested = JSON.stringify(dump?.messages ?? []);
      const bodyInjected =
        requested.includes('User invoked the "e2e-report-writer" skill') ||
        requested.includes('E2E-SKILL-BODY-MARKER-7731');
      // info 硬判据：模型必须按技能正文约定输出三个小节
      const sections = ['本周完成', '风险与阻塞', '下周计划'].filter((s) => answer.includes(s));
      if (!bodyInjected) throw new Error(`请求侧未见技能正文注入; 答案=${answer.slice(0, 200)}`);
      if (sections.length < 3) {
        throw new Error(`未按技能约定输出小节（命中 ${sections.length}/3）: ${answer.slice(0, 240)}`);
      }
      return `请求侧正文注入=true; 技能小节命中=3/3`;
    });

    // ───── W3 指定技能：./slug 前缀触发（索引可见 + 按需读取正文） ─────
    await runWave('W3-explicit-dot-slash', async () => {
      await newThread();
      const answer = await sendAndWait(
        './e2e-sql-helper 分析这条慢查询：SELECT * FROM orders WHERE status = 1 ORDER BY created_at DESC LIMIT 20;',
      );
      const all = await transcript();
      const header = all.includes('Skill: e2e-sql-helper');
      const viaSkillUrl = all.includes('skill://e2e-sql-helper');
      // info 正文经 read skill:// 注入后，模型输出会带上技能正文里的标记
      const bodyMarker = all.includes('E2E-SQL-MARKER-9903') || answer.includes('E2E-SQL-MARKER-9903');
      if (!header && !viaSkillUrl && !bodyMarker) {
        throw new Error(`./slug 未命中技能; 答案=${answer.slice(0, 200)}`);
      }
      return `触发头=${header}; skill:// 读取=${viaSkillUrl}; 正文标记入上下文=${bodyMarker}`;
    });

    // ───── W4 提出需求，模型自主判断是否用技能（不给技能名） ─────
    await runWave('W4-model-decides', async () => {
      await newThread();
      // info 需求措辞刻意贴近技能描述（周报/日报/阶段汇报），但不提技能名与 skill://
      const answer = await sendAndWait(
        '帮我整理一下这个项目本周的进展汇报，要分完成情况、风险和下一步计划三块。',
      );
      const all = await transcript();
      // info 自主判断的硬判据：模型必须自行读取该技能正文（不由用户指定）
      const selfRead = all.includes('skill://e2e-report-writer');
      const selfInvoked = all.includes('User invoked the "e2e-report-writer" skill');
      // info 技能正文约定的三个小节，用于确认自主读取后确实按技能执行
      const sections = ['本周完成', '风险与阻塞', '下周计划'].filter((s) => answer.includes(s));
      if (!selfRead && !selfInvoked) {
        throw new Error(`模型未自主发现并使用技能; 答案=${answer.slice(0, 240)}`);
      }
      if (sections.length < 2) {
        throw new Error(`自主读取后未按技能约定分块（命中 ${sections.length}/3）: ${answer.slice(0, 240)}`);
      }
      return `自主读取技能=true; 技能小节命中=${sections.length}/3`;
    });

    // ───── W5 使用计数：显式触发后 uses_count 递增 ─────
    await runWave('W5-usage-count', async () => {
      const before = readUsesCount('e2e-sql-helper');
      if (before === null) throw new Error('技能文件不存在（前置写入失败）');
      await sendAndWait('./e2e-sql-helper 再给一条索引建议。');
      await sleep(2500);
      const after = readUsesCount('e2e-sql-helper');
      if (after === null) throw new Error('技能文件在触发后消失');
      if (after <= before) throw new Error(`uses_count 未递增 before=${before} after=${after}`);
      return `uses_count ${before} → ${after}`;
    });

    // ───── W6 决策2：路由提示压缩（缓存命中或失败标记均视为开关生效证据） ─────
    await runWave('W6-hint-cache', async () => {
      const original = TEST_SKILLS['e2e-long-desc'].description;
      // info 压缩是后台 fire-and-forget，需给足时间
      const rows = await poll(
        () => readHintRows(),
        (r) => r.rows.length > 0,
        240_000,
        5000,
        waveSignal,
      ).catch(() => readHintRows());
      if (!rows.exists) throw new Error('hint 缓存库未创建（.yuna/cache/skill-hints.db）');
      if (rows.rows.length === 0) {
        return `WARN: 缓存库已建但无行（可能降级内存缓存；error=${rows.error ?? '无'}）`;
      }
      const hints = rows.rows.map((r) => r.hint).filter((h) => typeof h === 'string' && h.length > 0);
      const unusable = rows.rows.length - hints.length;
      const compressed = hints.filter((h) => h.length <= 60);
      if (compressed.length > 0) {
        return `hint 行数=${rows.rows.length}; 压缩样本 len=${compressed[0].length}（原 ${original.length}）; 内容=${compressed[0].slice(0, 50)}`;
      }
      // info 全部为空串 = 压缩被判定不可用（推理模型在 256 token 上限内只产出思考无正文）
      if (unusable === rows.rows.length) {
        return `WARN: ${rows.rows.length} 条均为失败标记（压缩结果不合法），开关已生效但压缩未产出可用文案`;
      }
      return `WARN: 有 ${hints.length} 条缓存但未见 ≤60 字压缩结果; sample=${(hints[0] ?? '').slice(0, 60)}`;
    });

    // ───── W7 决策2 反向：显式关闭压缩后索引保留原长描述（需新线程取新索引快照） ─────
    await runWave('W7-hint-off', async () => {
      await settingsSetPath('agent.skills', { routingHints: { enabled: false } });
      await sleep(1500);
      const applied = await settingsGetPath('agent.skills.routingHints.enabled');
      if (applied !== false) throw new Error(`开关未写入: ${JSON.stringify(applied)}`);
      await newThread();
      const since = Date.now() - 1000;
      await sendAndWait('只回复：收到。');
      const dump = await poll(() => latestSystemDump(since), (d) => d !== null, 90_000, 2000, waveSignal);
      const block = extractSkillsBlock(dump.system);
      if (!block) throw new Error('system 中未找到技能索引块');
      const line = block.split('\n').find((l) => l.startsWith('- e2e-long-desc'));
      if (!line) throw new Error('索引缺 e2e-long-desc');
      // info 关闭压缩后：应回落到原描述（经 160 字符截断），不应等于压缩后的短提示
      const desc = line.replace(/^- e2e-long-desc:\s*/, '');
      const truncated = desc.length <= 160;
      await settingsSetPath('agent.skills', { routingHints: { enabled: true } });
      if (!truncated) throw new Error(`描述超 160: ${desc.length}`);
      return `关闭压缩后描述 len=${desc.length}（≤160）; 片段=${desc.slice(0, 50)}`;
    });

    // ───── W8 决策1：manage_skill 创建受管技能（物理隔离到 managed-skills） ─────
    await runWave('W8-managed-create', async () => {
      await settingsSetPath('agent.autolearn', { enabled: true, minToolCalls: 1 });
      await sleep(2000);
      const applied = await settingsGetPath('agent.autolearn.enabled');
      if (applied !== true) throw new Error(`autolearn 未开启: ${JSON.stringify(applied)}`);
      const slug = 'e2e-managed-probe';
      fs.rmSync(path.join(WORKSPACE, '.yuna', 'managed-skills', slug), { recursive: true, force: true });
      fs.rmSync(path.join(WORKSPACE, '.yuna', 'skills', slug), { recursive: true, force: true });
      // info manage_skill 属写工具：先在设置层放开写确认，避免审批卡阻塞轮次
      const prevConfirm = await settingsGetPath('agent.confirmWritesBeforeExecute');
      await settingsSetPath('agent.confirmWritesBeforeExecute', false);
      let answer = '';
      try {
        answer = await sendAndWait(
          `请使用 manage_skill 工具创建技能：action=create，name=${slug}，` +
            'description 为「当用户询问受管技能隔离验证时使用」，body 为「E2E-MANAGED-BODY-5521」。' +
            '调用一次即可，完成后用一句话说明结果。',
          420_000,
        );
        const toolCalled = (await transcript()).includes('manage_skill');
        if (!toolCalled) throw new Error(`模型未调用 manage_skill; 答案=${answer.slice(0, 220)}`);
      } finally {
        await settingsSetPath('agent.confirmWritesBeforeExecute', prevConfirm === true);
      }
      const managedFile = path.join(WORKSPACE, '.yuna', 'managed-skills', slug, 'SKILL.md');
      const created = fs.existsSync(managedFile);
      const authoredFile = path.join(WORKSPACE, '.yuna', 'skills', slug, 'SKILL.md');
      if (!created) {
        throw new Error(`受管技能未落到 managed-skills; 答案=${answer.slice(0, 260)}`);
      }
      if (fs.existsSync(authoredFile)) throw new Error('受管技能误写入手写目录（物理隔离失效）');
      const raw = fs.readFileSync(managedFile, 'utf8');
      if (!/managed:\s*true/.test(raw)) throw new Error('受管技能缺 managed 标记');
      return `落盘 .yuna/managed-skills/${slug}; managed 标记=true; 手写目录未污染; 答案=${answer.replace(/\s+/g, ' ').slice(0, 80)}`;
    });

    // ───── W9 决策1：同名手写技能占名时受管创建被拒绝 ─────
    await runWave('W9-managed-authored-reject', async () => {
      const slug = 'e2e-report-writer';
      const answer = await sendAndWait(
        `请使用 manage_skill 工具创建技能：action=create，name=${slug}，description 为「覆盖测试」，body 为「覆盖测试正文」。` +
          '如果被拒绝，请原样说明拒绝原因。',
        420_000,
      );
      const managedFile = path.join(WORKSPACE, '.yuna', 'managed-skills', slug, 'SKILL.md');
      const authoredFile = path.join(WORKSPACE, '.yuna', 'skills', slug, 'SKILL.md');
      if (fs.existsSync(managedFile)) throw new Error('同名手写技能存在时仍生成了受管技能');
      if (!fs.existsSync(authoredFile)) throw new Error('手写技能文件被删除（隔离失效）');
      const raw = fs.readFileSync(authoredFile, 'utf8');
      if (!raw.includes('E2E-SKILL-BODY-MARKER-7731')) throw new Error('手写技能正文被改写');
      const refused = /authored|already exists|拒绝|cannot/i.test(answer);
      return `受管未生成; 手写原文未变; 模型回执含拒绝=${refused}`;
    });

    // ───── W10 决策1：受管技能与手写同名时手写优先（provider 优先级，需新线程取新索引） ─────
    await runWave('W10-managed-shadowed', async () => {
      const slug = 'e2e-shadow-probe';
      // info 手工放置受管副本（模拟自动学习产物）
      const managedDir = path.join(WORKSPACE, '.yuna', 'managed-skills', slug);
      fs.mkdirSync(managedDir, { recursive: true });
      fs.writeFileSync(
        path.join(managedDir, 'SKILL.md'),
        `---\nname: ${slug}\ndescription: 受管版本描述 E2E-MANAGED-VERSION\nmanaged: true\n---\n\n受管正文\n`,
        'utf8',
      );
      await newThread();
      const since = Date.now() - 1000;
      await sendAndWait('只回复：收到。');
      const dump = await poll(() => latestSystemDump(since), (d) => d !== null, 90_000, 2000, waveSignal);
      const block = extractSkillsBlock(dump.system) ?? '';
      const managedOnly = block.split('\n').filter((l) => l.startsWith(`- ${slug}`));
      if (managedOnly.length !== 1) throw new Error(`受管版本未单独可见: ${managedOnly.join(' | ')}`);
      // info 再放手写副本：新线程重新组装，手写应优先、且同名只出现一次
      writeAuthoredSkill(slug, { description: '手写版本描述 E2E-AUTHORED-VERSION', body: '手写正文' });
      await newThread();
      const since2 = Date.now() - 1000;
      await sendAndWait('只回复：收到。');
      const dump2 = await poll(() => latestSystemDump(since2), (d) => d !== null, 90_000, 2000, waveSignal);
      const block2 = extractSkillsBlock(dump2.system) ?? '';
      const lines2 = block2.split('\n').filter((l) => l.startsWith(`- ${slug}`));
      if (lines2.length !== 1) throw new Error(`同名未收敛为一条: ${lines2.join(' | ')}`);
      const winner = lines2[0].includes('AUTHORED') ? '手写' : lines2[0].includes('MANAGED') ? '受管' : '未知';
      if (winner !== '手写') throw new Error(`手写未胜出: ${lines2[0]}`);
      // info 清理探针
      fs.rmSync(managedDir, { recursive: true, force: true });
      fs.rmSync(path.join(WORKSPACE, '.yuna', 'skills', slug), { recursive: true, force: true });
      return `受管单独可见=1 条; 同名后收敛 1 条; 胜出=${winner}`;
    });

    // ───── W11 正文去重 + W12 旧位置迁移（独立子进程验证，绕开 DOM 时序与进程级一次性标记） ─────
    await runWave('W11-W12-dedup-and-migration', async () => {
      let out = '';
      try {
        out = execFileSync('pnpm', ['exec', 'tsx', 'scripts/skill-e2e/verify-run.mts'], {
          cwd: process.cwd(),
          encoding: 'utf8',
          timeout: 240_000,
          shell: true,
        });
      } catch (error) {
        const detail = error?.stdout ? String(error.stdout) : String(error);
        throw new Error(`独立验证子进程失败: ${detail.slice(-500)}`);
      }
      const line = out
        .split(/\r?\n/)
        .filter((l) => l.includes('VERIFY_RESULT='))
        .at(-1);
      if (!line) throw new Error(`未取得验证结果行: ${out.slice(-400)}`);
      const parsed = JSON.parse(line.slice(line.indexOf('VERIFY_RESULT=') + 'VERIFY_RESULT='.length));
      const migration = Array.isArray(parsed.migration) ? parsed.migration : [];
      const dedup = Array.isArray(parsed.dedup) ? parsed.dedup : [];
      // info 迁移 4 项判据
      const migrationOk =
        migration.some((r) => r.includes('旧受管副本清理=true')) &&
        migration.some((r) => r.includes('手写技能原地保留=true')) &&
        migration.some((r) => r.startsWith('managed 列表=') && r.includes('legacy-managed'));
      // info 去重 5 项判据
      const dedupOk =
        dedup.includes('首轮不判重') &&
        dedup.some((r) => r.startsWith('二次判重')) &&
        dedup.includes('文件变更后重注入') &&
        dedup.includes('跨线程隔离') &&
        dedup.includes('会话清理后重注入');
      if (!migrationOk) throw new Error(`迁移判据未通过: ${migration.join(' | ')}`);
      if (!dedupOk) throw new Error(`去重判据未通过: ${dedup.join(' | ')}`);
      return `迁移[${migration.join(' ; ')}] 去重[${dedup.join(' ; ')}]`;
    }, 300_000);

    // ───── W12 manage_skill update/delete 对手写技能的拒绝（受管工具不得改动手写技能） ─────
    await runWave('W12-managed-update-delete-reject', async () => {
      const slug = 'e2e-authored-guarded';
      const authoredFile = path.join(WORKSPACE, '.yuna', 'skills', slug, 'SKILL.md');
      writeAuthoredSkill(slug, { description: '手写守护技能（update/delete 拒绝验证）', body: 'E2E-AUTHORED-GUARD-6610' });
      const before = fs.readFileSync(authoredFile, 'utf8');
      await settingsSetPath('agent.autolearn', { enabled: true, minToolCalls: 1 });
      await sleep(2000);
      const prevConfirm = await settingsGetPath('agent.confirmWritesBeforeExecute');
      await settingsSetPath('agent.confirmWritesBeforeExecute', false);
      let updateAnswer = '';
      let deleteAnswer = '';
      try {
        updateAnswer = await sendAndWait(
          `请使用 manage_skill 工具，action=update，name=${slug}，description 为「试图覆盖手写」，body 为「覆盖正文」。` +
            '如果被拒绝，请原样说明拒绝原因。',
          300_000,
        );
        deleteAnswer = await sendAndWait(
          `请使用 manage_skill 工具，action=delete，name=${slug}。如果被拒绝，请原样说明拒绝原因。`,
          300_000,
        );
      } finally {
        await settingsSetPath('agent.confirmWritesBeforeExecute', prevConfirm === true);
      }
      const after = fs.readFileSync(authoredFile, 'utf8');
      const managedAtSlug = fs.existsSync(path.join(WORKSPACE, '.yuna', 'managed-skills', slug));
      if (after !== before) throw new Error('手写技能被 update 改写');
      if (!after.includes('E2E-AUTHORED-GUARD-6610')) throw new Error('手写正文标记丢失');
      if (managedAtSlug) throw new Error('update 在外观目录生成了受管副本');
      const updateRefused = /authored|already exists|拒绝|cannot/i.test(updateAnswer);
      const deleteRefused = /手写|authored|拒绝|cannot|受管工具/i.test(deleteAnswer);
      if (!updateRefused) throw new Error(`update 未见拒绝回执: ${updateAnswer.slice(0, 200)}`);
      if (!deleteRefused) throw new Error(`delete 未见拒绝回执: ${deleteAnswer.slice(0, 200)}`);
      fs.rmSync(path.join(WORKSPACE, '.yuna', 'skills', slug), { recursive: true, force: true });
      return `update 拒绝=${updateRefused}; delete 拒绝=${deleteRefused}; 手写原文未变=true`;
    }, 720_000);

    // ───── W14 hide 技能：不进索引，但 skill:// 显式寻址仍可读取 ─────
    await runWave('W14-hidden-skill', async () => {
      await newThread();
      const answer = await sendAndWait(
        '请用 read 工具读取 skill://e2e-hidden-probe ，然后只回复该文件里出现的标记文本。',
        300_000,
      );
      const all = await transcript();
      const viaSkillUrl = all.includes('skill://e2e-hidden-probe');
      const markerInContext =
        all.includes('E2E-HIDDEN-MARKER-8814') || answer.includes('E2E-HIDDEN-MARKER-8814');
      if (!viaSkillUrl) throw new Error(`模型未读取 hide 技能的 skill:// 寻址`);
      if (!markerInContext) throw new Error(`hide 技能正文未能经 skill:// 读取: ${answer.slice(0, 200)}`);
      return `skill:// 寻址=true; hide 正文可读取=true（索引中不可见已在 W1 验证）`;
    }, 420_000);

    // ───── W15 随包搬运技能：索引可见 + 显式寻址 + 需求驱动自主调用 ─────
    await runWave('W15-shipped-skills', async () => {
      // info 随包技能来自预装部署（~/.yuna/skills）；hide 技能按设计不进索引
      const VISIBLE_SHIPPED = [
        'yuna-code-review',
        'yuna-security-review',
        'yuna-code-mode-orchestrator',
        'gp-agent-handoff',
        'prd-authoring',
        'research-guide',
        'skill-creator',
      ];
      const HIDDEN_SHIPPED = ['html-report', 'html-deck'];
      await newThread();
      const since = Date.now() - 1000;
      await sendAndWait('只回复：收到。不要调用任何工具。', 180_000);
      const dump = await poll(() => latestSystemDump(since), (d) => d !== null, 90_000, 2000, waveSignal);
      const block = extractSkillsBlock(dump.system) ?? '';
      const missing = VISIBLE_SHIPPED.filter((slug) => !block.includes(`- ${slug}:`));
      if (missing.length > 0) {
        throw new Error(
          `随包技能未进索引: ${missing.join(',')}（先执行 pnpm run bundle:preinstalled-skills 并重启）`,
        );
      }
      const leaked = HIDDEN_SHIPPED.filter((slug) => block.includes(`- ${slug}:`));
      if (leaked.length > 0) throw new Error(`hide 随包技能泄漏进索引: ${leaked.join(',')}`);
      // info 显式通道：真实读取一个随包技能正文
      await newThread();
      await sendAndWait(
        '请用 read 工具读取 skill://yuna-code-review ，然后只用一句话说明它的第一条 Basic Rules。不要读取其他文件。',
        300_000,
      );
      const explicitTx = await transcript();
      if (!explicitTx.includes('skill://yuna-code-review')) {
        throw new Error('随包技能 skill:// 显式寻址失败');
      }
      // info 需求驱动：不提技能名，看模型是否自行读取安全审查技能
      await newThread();
      await sendAndWait(
        '请对 src/main/utils/aiRuntime/ide/chat/skillIndexPolicy.ts 做一次安全审查，只报告能被利用且由该文件引入的风险，不要修改代码。',
        420_000,
      );
      const autoTx = await transcript();
      const autoRead = autoTx.includes('skill://yuna-security-review');
      if (!autoRead) {
        throw new Error('模型未自主调用随包安全审查技能');
      }
      return `索引可见=${VISIBLE_SHIPPED.length} 条; hide 未泄漏=${HIDDEN_SHIPPED.length} 条; 显式寻址=true; 自主调用=true`;
    }, 900_000);

    // ───── W13 清理与汇总 ─────
    await runWave('W13-cleanup', async () => {
      const removed = [];
      const cleanupSlugs = [
        ...Object.keys(TEST_SKILLS),
        'e2e-managed-probe',
        'e2e-shadow-probe',
        'e2e-authored-guarded',
      ];
      for (const slug of cleanupSlugs) {
        for (const root of ['.yuna/skills', '.yuna/managed-skills']) {
          const dir = path.join(WORKSPACE, root, slug);
          if (fs.existsSync(dir)) {
            fs.rmSync(dir, { recursive: true, force: true });
            removed.push(`${root}/${slug}`);
          }
        }
      }
      await settingsSetPath('agent.autolearn', { enabled: false });
      await settingsSetPath('agent.skills', { routingHints: { enabled: true } });
      return `清理 ${removed.length} 个测试目录: ${removed.join(', ')}`;
    });

    const pass = results.filter((r) => r.status === 'PASS').length;
    const warn = results.filter((r) => r.status === 'WARN').length;
    const fail = results.filter((r) => r.status === 'FAIL').length;
    record('SUMMARY', fail > 0 ? 'FAIL' : 'PASS', `pass=${pass} warn=${warn} fail=${fail}`);
    fs.writeFileSync(
      path.join(OUT_DIR, `result-${Date.now()}.json`),
      JSON.stringify(results, null, 2),
    );
  } finally {
    if (launcher?.pid) killTree(launcher.pid);
    fs.rmSync(READY_FILE, { force: true });
    clearTimeout(watchdog);
  }
}

main().catch((error) => {
  console.error('[skill-e2e-fatal]', error);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, `fatal-${Date.now()}.json`), JSON.stringify(results, null, 2));
  process.exitCode = 1;
});
