// CDP 实机验证：终端快照「模型可见性」端到端
// 关注点：模型能否真正获知终端详细信息（shell 侧捕获的命令行 / 工作目录 / 退出码）与命令输出。
// 链路：终端执行命令 → 右键「添加整条命令到对话」→ 快照落盘 .yuna/terminal-snapshots/*.log
//       → 以 file_ref 发送 → 主进程展开注入 → 本地 mock 网关捕获模型实际收到的请求体 → 断言注入内容。
// 前置：pnpm start:debug:ide（CDP 9223 + ready-ide.json）
// 用法：node scripts/verify-si-model-context.mjs
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';

const CDP_PORT = Number(process.env.YUNA_DEBUG_CDP_PORT || 9223);
// mock 网关端口（避免与历史 14100 mock 冲突）
const MOCK_PORT = Number(process.env.YUNA_SI_MOCK_PORT || 14121);
const SNAPSHOT_REL_DIR = '.yuna/terminal-snapshots';
const TERMINAL_SETTINGS_KEY = 'void-shell:terminal:settings';
// 注入用的临时模型 id（避开 settingsSnapshotSanitize 的泄漏剥离集合）
const MOCK_PROVIDER_ID = 'oc-si-ctx-mock-provider';
const MOCK_ENTRY_ID = 'si-ctx-mock-model';
const MOCK_REQUEST_NAME = 'si-ctx-mock/terminal-context-mock';
const CMD_MARKER = 'SI_CTX_MARKER_42';
const CMD = `Write-Output ${CMD_MARKER}`;

const results = [];
const check = (name, pass, detail) => results.push({ name, pass: !!pass, detail: detail === undefined ? '' : String(detail) });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => JSON.stringify(String(s));

/** CDP 客户端 */
async function connect() {
  const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`, { signal: AbortSignal.timeout(5000) })).json();
  const page = list.find((t) => t.type === 'page' && (t.url || '').includes('ide.html'));
  if (!page) throw new Error(`未找到 IDE 页面：${JSON.stringify(list.map((t) => t.url))}`);
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('WebSocket 连接失败')); });
  let seq = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    if (m.error) p.rej(new Error(m.error.message));
    else p.res(m.result);
  };
  const call = (method, params = {}) => new Promise((res, rej) => {
    const id = ++seq;
    pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evalJs = async (expression) => {
    const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'eval 异常');
    return r.result?.value;
  };
  return { ws, call, evalJs };
}

/** 快照目录下的 .log 文件（含 mtime，升序） */
async function listSnapshots(dir) {
  try {
    const names = await fs.readdir(dir);
    const files = [];
    for (const n of names) {
      if (!n.endsWith('.log')) continue;
      const full = path.join(dir, n);
      files.push({ full, mtimeMs: (await fs.stat(full)).mtimeMs });
    }
    return files.sort((a, b) => a.mtimeMs - b.mtimeMs);
  } catch {
    return [];
  }
}

/** 快照头字段解析（命令段可跨多行，按头部字段边界切分） */
function parseSnapshotHeader(text) {
  const field = (label, nextLabels) => {
    const start = text.indexOf(`# ${label}: `);
    if (start < 0) return null;
    const from = start + `# ${label}: `.length;
    let end = text.length;
    for (const n of nextLabels) {
      const i = text.indexOf(`\n# ${n}: `, from);
      if (i >= 0 && i < end) end = i;
    }
    return text.slice(from, end).replace(/\n+$/, '');
  };
  const exitMatch = text.match(/^# 退出码: (\d+)$/m);
  return {
    command: field('命令', ['目录']),
    cwd: field('目录', ['退出码', '捕获时间']),
    exitCode: exitMatch ? exitMatch[1] : null,
  };
}

/** 从 mock 捕获的请求体里取「全部 user 文本」（兼容 string 与分段数组） */
function userTexts(messages) {
  return (messages ?? [])
    .filter((m) => m?.role === 'user')
    .map((m) => {
      if (typeof m.content === 'string') return m.content;
      if (Array.isArray(m.content)) {
        return m.content.map((p) => (typeof p === 'string' ? p : p?.text ?? '')).join('');
      }
      return '';
    });
}

/** 本地 mock OpenAI 网关：记录每个请求的 messages，返回固定回复 */
function startMockGateway(onRequest) {
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      let parsed = null;
      try { parsed = JSON.parse(body || '{}'); } catch { parsed = null; }
      onRequest({ url: req.url, method: req.method, parsed, raw: body });
      const reply = 'SI-CTX-MOCK-OK';
      if (parsed && parsed.stream === true) {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
        const chunk = (delta, finish) => `data: ${JSON.stringify({
          id: 'chatcmpl-si-ctx', object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000),
          model: MOCK_REQUEST_NAME, choices: [{ index: 0, delta, finish_reason: finish }],
        })}\n\n`;
        res.write(chunk({ role: 'assistant' }, null));
        res.write(chunk({ content: reply }, null));
        res.write(chunk({}, 'stop'));
        res.write('data: [DONE]\n\n');
        res.end();
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        id: 'chatcmpl-si-ctx', object: 'chat.completion', created: Math.floor(Date.now() / 1000),
        model: MOCK_REQUEST_NAME,
        choices: [{ index: 0, message: { role: 'assistant', content: reply }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      }));
    });
  });
  return new Promise((resolve) => server.listen(MOCK_PORT, '127.0.0.1', () => resolve(server)));
}

/** 写入终端设置（store 双重 JSON 编码） */
const writeTerminalSettingsExpr = (settingsObj) => `(() => {
  const next = ${JSON.stringify(settingsObj)};
  localStorage.setItem(${esc(TERMINAL_SETTINGS_KEY)}, JSON.stringify(JSON.stringify(next)));
  window.dispatchEvent(new CustomEvent('yuna:terminal-settings-changed', { detail: next }));
  return true;
})()`;

async function main() {
  const received = [];
  let requestDump = null;
  const server = await startMockGateway((r) => {
    received.push(r);
    requestDump = r;
  });
  let ws = null;
  let evalJs = null;
  const cleanup = { settingsBefore: null, threadId: null, snapshotFile: null, terminalSettingsBefore: null, injected: false };
  try {
    const client = await connect();
    ws = client.ws;
    evalJs = client.evalJs;
    const call = client.call;
    await call('Page.bringToFront').catch(() => {});
    await sleep(400);

    // ---- 0. 布局与终端就绪 ----
    let layoutOk = false;
    for (let i = 0; i < 30 && !layoutOk; i += 1) {
      layoutOk = await evalJs(`!!document.querySelector('.ref-editor-split-bottom') && document.querySelectorAll('.ref-editor-terminal-tab').length > 0`);
      if (!layoutOk) await sleep(1000);
    }
    check('编辑器布局底部终端可见', layoutOk, layoutOk ? '' : '30s 未就绪');

    const sessionsRes = await evalJs(`window.yunaShell.invoke('term:sessionList')`);
    const live = ((sessionsRes && sessionsRes.sessions) || []).filter((s) => s.alive);
    check('存在存活终端会话', live.length > 0, `alive=${live.length}`);
    if (!live.length) throw new Error('无存活终端会话');
    const workspaceRoot = live[0].cwd || process.cwd();
    const snapshotDir = path.join(workspaceRoot, SNAPSHOT_REL_DIR);

    // ---- 1. 注入临时 mock 模型（可捕获模型实际收到的请求体） ----
    // info settings:get 直接返回设置本体（非 {settings} 包装）；先整份备份到磁盘，还原以备份为准
    cleanup.settingsBefore = await evalJs(`window.yunaShell.invoke('settings:get')`);
    const beforeModels = cleanup.settingsBefore?.models ?? {};
    await fs.mkdir('node_modules/.cache/yuna-verify', { recursive: true });
    await fs.writeFile('node_modules/.cache/yuna-verify/ide-settings-backup.json', JSON.stringify(cleanup.settingsBefore, null, 2), 'utf8');
    const nextProviders = [
      ...(beforeModels.providers ?? []),
      { id: MOCK_PROVIDER_ID, displayName: 'SI Context Mock', paradigm: 'openai-compatible', apiKey: 'sk-si-ctx-mock', baseURL: `http://127.0.0.1:${MOCK_PORT}/v1` },
    ];
    const nextEntries = [
      ...(beforeModels.entries ?? []),
      { id: MOCK_ENTRY_ID, providerId: MOCK_PROVIDER_ID, displayName: 'SI Context Mock', requestName: MOCK_REQUEST_NAME },
    ];
    await evalJs(`window.yunaShell.invoke('settings:set', { models: { providers: ${JSON.stringify(nextProviders)}, entries: ${JSON.stringify(nextEntries)}, defaultModel: ${esc(MOCK_ENTRY_ID)} } })`);
    cleanup.injected = true;
    await sleep(400);
    const afterModels = (await evalJs(`window.yunaShell.invoke('settings:get')`))?.models ?? {};
    check(
      '临时 mock 模型已注入设置',
      (afterModels.entries ?? []).some((e) => e.id === MOCK_ENTRY_ID),
      `providers=${(afterModels.providers ?? []).length} entries=${(afterModels.entries ?? []).map((e) => e.id).join(',')} defaultModel=${esc(afterModels.defaultModel)}`,
    );

    // ---- 2. 终端执行命令并等待完成 ----
    // 临时把右键行为切到菜单（win32 默认 clipboard 取不到命令级入口）
    cleanup.terminalSettingsBefore = await evalJs(`localStorage.getItem(${esc(TERMINAL_SETTINGS_KEY)})`);
    await evalJs(writeTerminalSettingsExpr({ rightClickAction: 'menu' }));
    await sleep(300);
    await evalJs(`window.yunaShell.invoke('terminal:execLine', ${esc(CMD)})`);
    await sleep(1800);

    // ---- 3. 右键菜单「添加整条命令到对话」→ 快照落盘 + composer chip ----
    const beforeSnaps = await listSnapshots(snapshotDir);
    const opened = await evalJs(`(() => {
      const pane = document.querySelector('.ref-editor-terminal-pane.is-active') || document.querySelector('.ref-editor-terminal-pane');
      const container = pane && pane.querySelector('.xterm-viewport');
      if (!container) return false;
      const r = container.getBoundingClientRect();
      container.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
      return true;
    })()`);
    check('终端右键菜单可打开', opened === true, '');
    let menuUp = false;
    for (let i = 0; i < 16 && !menuUp; i += 1) {
      await sleep(200);
      menuUp = await evalJs(`!!Array.from(document.querySelectorAll('.ref-uterm-context-menu')).find((n) => n.getClientRects().length > 0)`);
    }
    const clicked = menuUp
      ? await evalJs(`(() => {
          const btn = Array.from(document.querySelectorAll('.ref-uterm-context-menu button'))
            .find((b) => (b.innerText || '').trim().includes('添加整条命令到对话'));
          if (!btn || btn.disabled) return false;
          btn.click();
          return true;
        })()`)
      : false;
    check('「添加整条命令到对话」可点击', clicked === true, `menuUp=${menuUp}`);

    // 等新快照落盘
    let snapshotFile = null;
    for (let i = 0; i < 24 && !snapshotFile; i += 1) {
      await sleep(250);
      const now = await listSnapshots(snapshotDir);
      const fresh = now.filter((f) => !beforeSnaps.some((b) => b.full === f.full));
      if (fresh.length) snapshotFile = fresh[fresh.length - 1];
    }
    cleanup.snapshotFile = snapshotFile ? snapshotFile.full : null;
    check('终端快照已落盘（.yuna/terminal-snapshots）', !!snapshotFile, snapshotFile ? snapshotFile.full : '6s 内未落盘');

    const relPath = snapshotFile ? path.relative(workspaceRoot, snapshotFile.full).replace(/\\/g, '/') : null;
    if (snapshotFile) {
      const text = await fs.readFile(snapshotFile.full, 'utf8');
      const header = parseSnapshotHeader(text);
      check('快照头含 shell 侧捕获的命令行原文', header.command === CMD, `command=${esc(header.command)}`);
      check('快照头含工作目录（终端详细信息）', !!header.cwd && header.cwd !== '(未知)', `cwd=${esc(header.cwd)}`);
      check('快照头含退出码 0（OSC 633;D 来源）', header.exitCode === '0', `exitCode=${header.exitCode}`);
      check('快照正文含命令输出', text.includes(CMD_MARKER), '');
    }

    // composer chip 出现（真实 UI 插入）
    // info 判定「出现本次快照的 chip」而非第一个可见 chip：composer 可能残留既有引用
    let chipRels = [];
    for (let i = 0; i < 16; i += 1) {
      await sleep(200);
      chipRels = await evalJs(`Array.from(document.querySelectorAll('.ref-inline-file-chip'))
        .filter((n) => n.getClientRects().length > 0)
        .map((n) => n.dataset.voidRel || '')`) ?? [];
      if (chipRels.includes(relPath)) break;
    }
    check('composer 出现本次快照 chip（真实 UI 插入）', chipRels.includes(relPath), `chips=${JSON.stringify(chipRels)} relPath=${esc(relPath)}`);

    // ---- 4. 发给模型（走主进程 chat:send 真实入口，显式指定 mock 模型） ----
    // UI 发送按钮的模型取自线程设置；此处显式传 modelId 与 UI 发送等价（同一 chat:send 通道）
    const threadRes = await evalJs(`window.yunaShell.invoke('threads:create')`);
    const threadId = threadRes?.id ?? null;
    cleanup.threadId = threadId;
    check('新建验证线程', !!threadId, `threadId=${threadId}`);
    const userText = '这条命令做了什么？';
    const sendRes = await evalJs(`window.yunaShell.invoke('chat:send', {
      threadId: ${esc(threadId)},
      text: ${esc(`@${relPath} ${userText}`)},
      parts: ${JSON.stringify([{ kind: 'file_ref', relPath }])},
      modelId: ${esc(MOCK_ENTRY_ID)},
    })`);
    check('chat:send 派发成功', !!(sendRes && sendRes.ok), JSON.stringify(sendRes));

    // 等 mock 收到请求（超时即中止，避免打真实网关）
    for (let i = 0; i < 60 && received.length === 0; i += 1) {
      await sleep(300);
    }
    if (received.length === 0) {
      await evalJs(`window.yunaShell.invoke('chat:abort', ${esc(threadId)})`).catch(() => {});
    }
    check('mock 网关收到模型请求（证明请求确实发往模型）', received.length > 0, `count=${received.length}`);

    // ---- 5. 断言模型实际收到的上下文含终端信息 ----
    const req0 = received[0];
    // 落盘原始请求体，供人工复核与失败诊断
    if (requestDump) {
      await fs.writeFile('node_modules/.cache/yuna-verify/si-ctx-request.json', requestDump.raw, 'utf8');
    }
    const uTexts = req0 ? userTexts(req0.parsed?.messages) : [];
    const lastUser = uTexts.length ? uTexts[uTexts.length - 1] : '';
    const lastUserBrief = lastUser.slice(0, 320).replace(/\n/g, '\\n');
    check('请求体存在 user 消息', uTexts.length > 0, `userCount=${uTexts.length} lastUser=${esc(lastUserBrief)}`);
    const failDetail = `lastUser=${esc(lastUserBrief)}`;
    check('注入块标题含快照文件路径', lastUser.includes(`### 工作区文件: ${relPath}`), failDetail);
    check('模型可见命令行（终端捕获的命令）', lastUser.includes(`# 命令: ${CMD}`), failDetail);
    check('模型可见工作目录（终端详细信息）', /# 目录: \S/.test(lastUser) && !lastUser.includes('# 目录: (未知)'), failDetail);
    check('模型可见退出码', lastUser.includes('# 退出码: 0'), failDetail);
    check('模型可见命令输出内容', lastUser.includes(CMD_MARKER), failDetail);
    check('用户原文在注入块之后保留', lastUser.includes(userText), '');
    // 快照头的定位信息（模型可据此原样回读文件确认）
    check('注入块保留快照头注释标记', lastUser.includes('# 终端快照（自动生成，供本次对话引用）'), failDetail);

    // ---- 截图留证 ----
    const shot = await call('Page.captureScreenshot', { format: 'png' });
    await fs.mkdir('node_modules/.cache/yuna-verify', { recursive: true });
    await fs.writeFile('node_modules/.cache/yuna-verify/si-model-context.png', Buffer.from(shot.data, 'base64'));
    check('截图已保存', true, 'node_modules/.cache/yuna-verify/si-model-context.png');
  } finally {
    // 清理：还原设置 / 删线程 / 删快照 / 还原终端设置 / 关 mock
    try {
      if (cleanup.injected && cleanup.settingsBefore) {
        // info 还原以「注入前完整快照」为准（settings:get 本体），而非按域重建
        const m = cleanup.settingsBefore?.models ?? {};
        await evalJs(`window.yunaShell.invoke('settings:set', { models: { providers: ${JSON.stringify(m.providers ?? [])}, entries: ${JSON.stringify(m.entries ?? [])}, defaultModel: ${esc(m.defaultModel ?? '')} } })`);
        const restored = (await evalJs(`window.yunaShell.invoke('settings:get')`))?.models ?? {};
        const okRestore = (restored.entries ?? []).length === (m.entries ?? []).length;
        check('设置已还原（条目数与注入前一致）', okRestore, `entries=${(restored.entries ?? []).length}/${(m.entries ?? []).length} defaultModel=${esc(restored.defaultModel)}`);
      }
    } catch { /* ignore */ }
    try {
      if (cleanup.threadId) await evalJs(`window.yunaShell.invoke('threads:delete', ${esc(cleanup.threadId)})`);
    } catch { /* ignore */ }
    try {
      if (cleanup.terminalSettingsBefore == null) {
        await evalJs(`localStorage.removeItem(${esc(TERMINAL_SETTINGS_KEY)})`);
      } else {
        await evalJs(`localStorage.setItem(${esc(TERMINAL_SETTINGS_KEY)}, ${esc(cleanup.terminalSettingsBefore)})`);
      }
      await evalJs(`window.dispatchEvent(new CustomEvent('yuna:terminal-settings-changed', {}))`);
    } catch { /* ignore */ }
    if (cleanup.snapshotFile) await fs.rm(cleanup.snapshotFile, { force: true }).catch(() => {});
    // 兜底清理输入框里残留的终端快照 chip（异常中断时也保持用户输入框干净）
    try {
      await evalJs(`(() => {
        for (const chip of Array.from(document.querySelectorAll('.ref-inline-file-chip'))) {
          if (!(chip.dataset.voidRel || '').startsWith('.yuna/terminal-snapshots/')) continue;
          const x = chip.querySelector('.ref-inline-file-chip-x');
          (x || chip).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        }
        return true;
      })()`);
    } catch { /* ignore */ }
    if (ws) ws.close();
    await new Promise((r) => server.close(r));
  }

  const failed = results.filter((r) => !r.pass);
  for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'} | ${r.name}${r.detail ? ' | ' + r.detail : ''}`);
  console.log(`\nTOTAL=${results.length} PASSED=${results.length - failed.length} FAILED=${failed.length}`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => {
  console.error('ERROR', e && e.stack ? e.stack : e);
  process.exit(2);
});
