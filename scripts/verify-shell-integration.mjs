// CDP 实机验证：编辑器底部终端 shell integration（OSC 633）端到端
// 覆盖：主进程注入 / shell 侧 633 序列 / 渲染层能力消费（快照头命令行+退出码）/ 转义 / 多行续行 /
//       连续多条命令 / 关闭注入回落
// 前置：pnpm start:debug:ide（CDP 9223，ready-ide.json 就绪）
// 用法：node scripts/verify-shell-integration.mjs
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';

const CDP_PORT = Number(process.env.YUNA_DEBUG_CDP_PORT || 9223);
const REPO_ROOT = process.cwd();
// 终端设置（store 包存储：实际 localStorage 值为「JSON 字符串再 JSON 字符串」，写入见 helper）
const TERMINAL_SETTINGS_KEY = 'void-shell:terminal:settings';
// 快照落盘子目录（相对工作区）
const SNAPSHOT_REL_DIR = '.yuna/terminal-snapshots';

const results = [];
const check = (name, pass, detail) => results.push({ name, pass: !!pass, detail: detail === undefined ? '' : String(detail) });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => JSON.stringify(String(s));

/** 建立 CDP 客户端（复用仓库既有连接方式） */
async function connect() {
  const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`, { signal: AbortSignal.timeout(5000) })).json();
  const page = list.find((t) => t.type === 'page' && (t.url || '').includes('ide.html'));
  if (!page) throw new Error(`未找到 IDE 页面 target：${JSON.stringify(list.map((t) => t.url))}`);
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

/** 派发一次真实鼠标左键点击（视口坐标） */
async function clickAt(call, x, y) {
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await call('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}

/** 求元素中心（视口坐标）；不可见返回 null */
async function centerOf(evalJs, selector) {
  return evalJs(`(() => {
    const el = Array.from(document.querySelectorAll(${esc(selector)})).find((n) => n.getClientRects().length > 0);
    if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
}

/** 写入终端设置（store 包存的是「JSON 字符串的 JSON 字符串」，故双重 stringify） */
const writeTerminalSettingsExpr = (settingsObj) => `(() => {
  const next = ${JSON.stringify(settingsObj)};
  localStorage.setItem(${esc(TERMINAL_SETTINGS_KEY)}, JSON.stringify(JSON.stringify(next)));
  window.dispatchEvent(new CustomEvent('yuna:terminal-settings-changed', { detail: next }));
  return JSON.parse(JSON.parse(localStorage.getItem(${esc(TERMINAL_SETTINGS_KEY)})));
})()`;

/** 恢复终端设置为默认（移除键） */
const resetTerminalSettingsExpr = `(() => {
  localStorage.removeItem(${esc(TERMINAL_SETTINGS_KEY)});
  window.dispatchEvent(new CustomEvent('yuna:terminal-settings-changed', {}));
  return localStorage.getItem(${esc(TERMINAL_SETTINGS_KEY)});
})()`;

// OSC 序列模式（ESC ] <code> ; <payload> BEL/ST）。用字符串构造避免源码出现控制字符字面量
const OSC_PATTERN = '\\u001b\\](\\d+);((?:[^\\u0007\\u001b]|\\u001b(?!\\\\))*)(\\u0007|\\u001b\\\\)';

/** 解析原始 pty 输出中的 OSC 序列（ESC ] <code> ; <payload> BEL/ST） */
function parseOsc(content) {
  const seqs = [];
  const re = new RegExp(OSC_PATTERN, 'g');
  let m;
  while ((m = re.exec(content)) !== null) {
    seqs.push({ code: m[1], payload: m[2] });
  }
  return seqs;
}

/** 列出快照目录中的 .log 文件（含 mtime），目录不存在返回 [] */
async function listSnapshots(dir) {
  try {
    const names = await fs.readdir(dir);
    const files = [];
    for (const n of names) {
      if (!n.endsWith('.log')) continue;
      const full = path.join(dir, n);
      const st = await fs.stat(full);
      files.push({ full, mtimeMs: st.mtimeMs });
    }
    return files.sort((a, b) => a.mtimeMs - b.mtimeMs);
  } catch {
    return [];
  }
}

/**
 * 读取快照头中的「命令 / 退出码 / 目录」字段。
 * 注意：命令行含换行时命令段会跨多个原始行，须按头部字段边界切分而非单行正则。
 */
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
    raw: text.slice(0, 600),
  };
}

/** 查询含 shellIntegration 注入脚本的 shell 进程（拼接字面量避免查询进程自匹配） */
function queryShellIntegrationProcesses() {
  const script =
    "$marker = 'shell' + 'Integration.ps1'; " +
    "Get-CimInstance Win32_Process | Where-Object { ($_.Name -match '^(pwsh|powershell)\\.exe$') -and ($_.CommandLine -like ('*' + $marker + '*')) } | " +
    'ForEach-Object { $_.ProcessId.ToString() + "|" + $_.Name + "|" + $_.CommandLine }';
  return new Promise((resolve) => {
    execFile('powershell', ['-NoProfile', '-NoLogo', '-Command', script], { timeout: 15000, windowsHide: true }, (err, stdout) => {
      resolve(err ? [] : String(stdout).split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
    });
  });
}

/** 读取终端设置（经页面 store 口径解包），用于断言开关生效 */
const readTerminalSettingsExpr = `(() => {
  try { const raw = localStorage.getItem(${esc(TERMINAL_SETTINGS_KEY)}); return raw === null ? null : JSON.parse(JSON.parse(raw)); }
  catch { return 'parse-error'; }
})()`;

async function main() {
  const { ws, call, evalJs } = await connect();
  const cleanupFiles = [];
  let createdSessions = [];
  try {
    // 窗口可能被遮挡/最小化为 hidden，导致真实输入事件不达；先置前
    await call('Page.bringToFront').catch(() => {});
    await sleep(300);
    // ---- 0. 环境就绪：编辑器布局 + 终端会话 ----
    let layoutOk = false;
    for (let i = 0; i < 30 && !layoutOk; i += 1) {
      layoutOk = await evalJs(`!!document.querySelector('.ref-editor-split-bottom') && document.querySelectorAll('.ref-editor-terminal-tab').length > 0`);
      if (!layoutOk) await sleep(1000);
    }
    check('编辑器布局底部终端面板可见', layoutOk, layoutOk ? '' : '30s 内未出现 .ref-editor-split-bottom / 终端 tab');

    const sessionsRes = await evalJs(`window.yunaShell.invoke('term:sessionList')`);
    const sessions = (sessionsRes && sessionsRes.sessions) || [];
    const live = sessions.filter((s) => s.alive);
    check('存在存活终端会话', live.length > 0, `sessions=${JSON.stringify(sessions.map((s) => ({ id: s.id, shell: s.shell, alive: s.alive })))}`);
    if (!live.length) throw new Error('无存活终端会话，终止验证');
    const sessionId = live[0].id;
    const workspaceRoot = live[0].cwd || REPO_ROOT;
    const snapshotDir = path.join(workspaceRoot, SNAPSHOT_REL_DIR);
    check('终端默认 shell 为 PowerShell', /powershell|pwsh/i.test(live[0].shell || ''), `shell=${live[0].shell}`);

    // ---- 1. 主进程注入：shell 进程带 shellIntegration.ps1 ----
    const procLines = await queryShellIntegrationProcesses();
    check(
      '主进程注入生效（shell 进程命令行含 shellIntegration.ps1）',
      procLines.some((l) => /shellIntegration\.ps1/.test(l)),
      procLines.map((l) => l.slice(0, 180)).join(' || ') || '未发现注入进程',
    );

    // 便于用右键菜单（win32 默认 clipboard，取不到命令级入口），临时切到 menu
    await evalJs(writeTerminalSettingsExpr({ rightClickAction: 'menu' }));
    await sleep(400);
    const settingsApplied = await evalJs(readTerminalSettingsExpr);
    check('终端设置写入生效（rightClickAction=menu）', settingsApplied && settingsApplied.rightClickAction === 'menu', JSON.stringify(settingsApplied));

    /** 触发「添加整条命令到对话」（右键菜单命令级入口），返回新写入的快照 */
    const addLatestCommandToChat = async (before) => {
      const opened = await evalJs(`(() => {
        const pane = document.querySelector('.ref-editor-terminal-pane.is-active') || document.querySelector('.ref-editor-terminal-pane');
        const container = pane && pane.querySelector('.xterm-viewport');
        if (!container) return null;
        const r = container.getBoundingClientRect();
        container.dispatchEvent(new MouseEvent('contextmenu', {
          bubbles: true, cancelable: true, button: 2,
          clientX: r.left + r.width / 2, clientY: r.top + r.height / 2,
        }));
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })()`);
      if (!opened) return { ok: false, reason: 'terminal container not found' };
      let menu = false;
      for (let i = 0; i < 16 && !menu; i += 1) {
        await sleep(200);
        menu = await evalJs(`!!Array.from(document.querySelectorAll('.ref-uterm-context-menu')).find((n) => n.getClientRects().length > 0)`);
      }
      if (!menu) return { ok: false, reason: 'context menu not visible' };
      const item = await evalJs(`(() => {
        const btn = Array.from(document.querySelectorAll('.ref-uterm-context-menu button'))
          .find((b) => (b.innerText || '').trim().includes('添加整条命令到对话'));
        if (!btn) return { found: false, labels: Array.from(document.querySelectorAll('.ref-uterm-context-menu button')).map((b) => (b.innerText || '').trim()) };
        if (btn.disabled === true) return { found: true, disabled: true };
        const r = btn.getBoundingClientRect();
        // 原生 click：React onClick 由根节点委托，隐藏窗口下亦生效；坐标点击作为兜底
        btn.click();
        return { found: true, disabled: false, x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })()`);
      if (!item || !item.found) return { ok: false, reason: 'menu item missing: ' + JSON.stringify(item && item.labels) };
      if (item.disabled) return { ok: false, reason: 'menu item disabled (no completed command captured)' };
      const waitForFile = async (ms) => {
        const deadline = Date.now() + ms;
        while (Date.now() < deadline) {
          await sleep(250);
          const now = await listSnapshots(snapshotDir);
          const fresh = now.filter((f) => !before.some((b) => b.full === f.full));
          if (fresh.length > 0) return fresh[fresh.length - 1];
        }
        return null;
      };
      let file = await waitForFile(2500);
      if (!file && typeof item.x === 'number') {
        // 兜底：真实坐标点击再等一轮
        await clickAt(call, item.x, item.y);
        file = await waitForFile(3500);
      }
      return file ? { ok: true, file } : { ok: false, reason: 'snapshot file not written within 6s' };
    };

    const readNewSnapshot = async () => {
      const before = await listSnapshots(snapshotDir);
      const res = await addLatestCommandToChat(before);
      if (!res.ok) return res;
      cleanupFiles.push(res.file.full);
      // info 插入后立即删掉该 chip：脚本只验证「插入是否生效」，残留会污染用户输入框
      const rel = path.relative(workspaceRoot, res.file.full).replace(/\\/g, '/');
      await evalJs(`(() => {
        const chip = Array.from(document.querySelectorAll('.ref-inline-file-chip')).find((n) => (n.dataset.voidRel || '') === ${esc(rel)});
        if (!chip) return false;
        const x = chip.querySelector('.ref-inline-file-chip-x');
        (x || chip).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        return true;
      })()`).catch(() => {});
      await sleep(200);
      const text = await fs.readFile(res.file.full, 'utf8');
      return { ok: true, header: parseSnapshotHeader(text), text };
    };

    // ---- S1：普通命令（命令行 + 退出码 + OSC 序列） ----
    const cmd1 = 'Write-Output SI_E2E_BASIC';
    await evalJs(`window.yunaShell.invoke('terminal:execLine', ${esc(cmd1)})`);
    await sleep(1500);
    const buf1 = await evalJs(`window.yunaShell.invoke('term:sessionBuffer', ${esc(sessionId)}, 65536)`);
    const osc1 = parseOsc((buf1 && buf1.slice && buf1.slice.content) || '');
    check('shell 侧上报 HasRichCommandDetection=True', osc1.some((s) => s.payload.includes('P;HasRichCommandDetection=True')), '');
    check('shell 侧上报提示符起始 A / 命令起始 B', osc1.some((s) => s.payload === 'A') && osc1.some((s) => s.payload === 'B'), '');
    check('shell 侧上报命令行 E 且带 nonce', osc1.some((s) => s.payload.startsWith(`E;${cmd1};`)), '');
    check('shell 侧上报命令执行 C', osc1.some((s) => s.payload === 'C'), '');
    check('shell 侧上报命令结束 D;0', osc1.some((s) => s.payload === 'D;0'), '');
    check('shell 侧上报可信用 Cwd（非空路径）', osc1.some((s) => s.payload.startsWith('P;Cwd=') && s.payload.length > 8), '');
    check('shell 侧上报提示符原文 P;Prompt', osc1.some((s) => s.payload.startsWith('P;Prompt=')), '');

    const snap1 = await readNewSnapshot();
    check('S1 快照已落盘', snap1.ok, snap1.ok ? '' : snap1.reason);
    if (snap1.ok) {
      check('S1 快照命令行等于上报原文（无「(未捕获)」）', snap1.header.command === cmd1, `command=${esc(snap1.header.command)}`);
      check('S1 快照含 exitCode 0（仅 OSC 路径有来源）', snap1.header.exitCode === '0', `exitCode=${snap1.header.exitCode}`);
      check('S1 快照输出含命令标记', snap1.text.includes('SI_E2E_BASIC'), '');
      check('S1 快照目录非空', !!snap1.header.cwd && snap1.header.cwd !== '(未知)', `cwd=${snap1.header.cwd}`);
    }

    // ---- S2：含分号 / 中文的命令行（转义还原往返） ----
    const cmd2 = 'Write-Output "SI_A;B_中文_DONE"';
    await evalJs(`window.yunaShell.invoke('terminal:execLine', ${esc(cmd2)})`);
    await sleep(1500);
    const buf2 = await evalJs(`window.yunaShell.invoke('term:sessionBuffer', ${esc(sessionId)}, 65536)`);
    const osc2 = parseOsc((buf2 && buf2.slice && buf2.slice.content) || '');
    const e2 = osc2.filter((s) => s.payload.startsWith('E;'));
    check('S2 分号在 E 载荷中被转义为 \\x3b', e2.some((s) => /\\x3b/.test(s.payload)), JSON.stringify(e2.map((s) => s.payload).slice(-3)));
    const snap2 = await readNewSnapshot();
    check('S2 快照已落盘', snap2.ok, snap2.ok ? '' : snap2.reason);
    if (snap2.ok) {
      check('S2 转义还原往返：快照命令行等于原文（含 ; 与中文）', snap2.header.command === cmd2, `command=${esc(snap2.header.command)}`);
      check('S2 快照含 exitCode 0', snap2.header.exitCode === '0', `exitCode=${snap2.header.exitCode}`);
    }

    // ---- S3：多行命令（续行 → 完整命令行与换行保留） ----
    const mlLines = ['if ($true) {', 'Write-Output "SI_E2E_MULTI"', '}'];
    for (const l of mlLines) {
      await evalJs(`window.yunaShell.invoke('term:sessionWrite', ${esc(sessionId)}, ${esc(l + '\r')})`);
      await sleep(350);
    }
    await sleep(1500);
    const buf3 = await evalJs(`window.yunaShell.invoke('term:sessionBuffer', ${esc(sessionId)}, 65536)`);
    const osc3 = parseOsc((buf3 && buf3.slice && buf3.slice.content) || '');
    check('S3 续行提示符上报 P;ContinuationPrompt', osc3.some((s) => s.payload.startsWith('P;ContinuationPrompt=')), '');
    check(
      'S3 多行 E 载荷包含三行内容',
      osc3.filter((s) => s.payload.startsWith('E;')).some((s) => s.payload.includes('if ($true)') && s.payload.includes('SI_E2E_MULTI')),
      JSON.stringify(osc3.filter((s) => s.payload.startsWith('E;')).map((s) => s.payload).slice(-2)),
    );
    const snap3 = await readNewSnapshot();
    check('S3 多行快照已落盘', snap3.ok, snap3.ok ? '' : snap3.reason);
    if (snap3.ok) {
      check(
        'S3 快照命令行含三行且保留换行',
        mlLines.every((l) => snap3.header.command && snap3.header.command.includes(l)) && snap3.header.command.includes('\n'),
        `command=${esc(snap3.header.command)}`,
      );
      check('S3 快照含 exitCode 0', snap3.header.exitCode === '0', `exitCode=${snap3.header.exitCode}`);
    }

    // ---- S4：快速连续多条命令（顺序正确、无重复登记） ----
    // 同一终端缓冲会跨验证轮次累积，故只统计本轮新增区间（避免历史标记造成假重复）
    const preBuf = await evalJs(`window.yunaShell.invoke('term:sessionBuffer', ${esc(sessionId)}, 200000)`);
    const preLen = ((preBuf && preBuf.slice && preBuf.slice.content) || '').length;
    const rapid = ['SI_E2E_R1', 'SI_E2E_R2', 'SI_E2E_R3'];
    for (const m of rapid) {
      await evalJs(`window.yunaShell.invoke('terminal:execLine', ${esc(`Write-Output ${m}`)})`);
      await sleep(200);
    }
    await sleep(2500);
    const buf4 = await evalJs(`window.yunaShell.invoke('term:sessionBuffer', ${esc(sessionId)}, 200000)`);
    const osc4 = parseOsc(((buf4 && buf4.slice && buf4.slice.content) || '').slice(preLen));
    const eCounts = {};
    for (const m of rapid) eCounts[m] = osc4.filter((s) => s.payload.startsWith(`E;Write-Output ${m};`)).length;
    check('S4 本轮每条命令各上报一次 E（无重复）', rapid.every((m) => eCounts[m] === 1), JSON.stringify(eCounts));
    const dCount = osc4.filter((s) => s.payload === 'D;0').length;
    check('S4 本轮 D;0 条数等于命令数（3）', dCount === 3, `D;0 count=${dCount}`);
    const snap4 = await readNewSnapshot();
    check('S4 最新快照已落盘', snap4.ok, snap4.ok ? '' : snap4.reason);
    if (snap4.ok) {
      check('S4 取到的是最后一条命令（顺序正确）', snap4.header.command === 'Write-Output SI_E2E_R3', `command=${esc(snap4.header.command)}`);
    }

    // ---- S5：关闭注入 → 回落（不注入脚本、无 633 序列） ----
    // 关闭期间保持不放，直到读到新会话启动输出，避免会话创建慢于断言导致误判
    await evalJs(writeTerminalSettingsExpr({ rightClickAction: 'menu', shellIntegration: { enabled: false } }));
    await sleep(500);
    const beforeSessions = new Set(sessions.map((s) => s.id));
    // 原生 click 优先（React onClick 由根节点委托，隐藏窗口下亦生效）
    const plusOk = await evalJs(`(() => {
      const btn = Array.from(document.querySelectorAll('.ref-editor-terminal-icon-btn'))
        .find((b) => (b.getAttribute('aria-label') || b.getAttribute('title') || '').includes('新建终端'));
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
    let menuUp = false;
    for (let i = 0; i < 10 && !menuUp; i += 1) {
      await sleep(200);
      menuUp = await evalJs(`!!Array.from(document.querySelectorAll('.ref-menu-dropdown')).find((n) => n.getClientRects().length > 0)`);
    }
    if (!menuUp) {
      const plusBox = await centerOf(evalJs, '.ref-editor-terminal-icon-btn[aria-label="新建终端"]');
      if (plusBox) await clickAt(call, plusBox.x, plusBox.y);
      for (let i = 0; i < 8 && !menuUp; i += 1) {
        await sleep(200);
        menuUp = await evalJs(`!!Array.from(document.querySelectorAll('.ref-menu-dropdown')).find((n) => n.getClientRects().length > 0)`);
      }
    }
    const menuPick = menuUp
      ? await evalJs(`(() => {
          const btn = Array.from(document.querySelectorAll('.ref-menu-dropdown button[role="menuitem"]'))
            .find((b) => (b.innerText || '').trim().includes('新建终端'));
          if (!btn) return false;
          btn.click();
          return true;
        })()`)
      : false;
    check('S5 新建终端入口可达', plusOk === true && menuPick === true, `plus=${plusOk} menuUp=${menuUp} menu=${menuPick}`);
    // 多根工作区会先弹文件夹选择弹窗（单根不会）
    for (let i = 0; i < 10; i += 1) {
      await sleep(200);
      const picked = await evalJs(`(() => {
        const item = Array.from(document.querySelectorAll('.ref-terminal-folder-picker-item')).find((n) => n.getClientRects().length > 0);
        if (!item) return false;
        item.click();
        return true;
      })()`);
      if (picked) break;
    }
    // 轮询新会话（创建 + 首次输出可能耗时数秒）
    let newSession = null;
    for (let i = 0; i < 40 && !newSession; i += 1) {
      await sleep(300);
      const res2 = await evalJs(`window.yunaShell.invoke('term:sessionList')`);
      const fresh = ((res2 && res2.sessions) || []).filter((s) => !beforeSessions.has(s.id));
      if (fresh.length > 0) newSession = fresh[fresh.length - 1];
    }
    createdSessions = newSession ? [newSession.id] : [];
    check('S5 新终端会话已创建', !!newSession, newSession ? newSession.id : '12s 内未出现新会话');
    if (newSession) {
      let content5 = '';
      for (let i = 0; i < 20; i += 1) {
        await sleep(300);
        const buf5 = await evalJs(`window.yunaShell.invoke('term:sessionBuffer', ${esc(newSession.id)}, 32768)`);
        content5 = (buf5 && buf5.slice && buf5.slice.content) || '';
        if (content5.length > 0 && /PS |>\s*$/.test(content5)) break;
      }
      const has633 = content5.includes('\u001b]633');
      check('S5 关闭注入后新会话无 633 序列（回落启发式）', content5.length > 0 && !has633, `bytes=${content5.length} has633=${has633}`);
      const procsAfter = await queryShellIntegrationProcesses();
      check('S5 关闭注入后未新增注入进程', procsAfter.length <= procLines.length, `before=${procLines.length} after=${procsAfter.length}`);
    }
    // 恢复默认设置并关闭 S5 新建的终端
    await evalJs(resetTerminalSettingsExpr);
    await sleep(300);
    for (const id of createdSessions) {
      await evalJs(`window.yunaShell.invoke('term:sessionKill', ${esc(id)})`);
    }
    await sleep(600);
    const restored = await evalJs(`localStorage.getItem(${esc(TERMINAL_SETTINGS_KEY)})`);
    check('已恢复默认终端设置（清理验证污染）', restored == null, `value=${restored}`);

    // ---- 截图留证 ----
    const shot = await call('Page.captureScreenshot', { format: 'png' });
    await fs.mkdir('node_modules/.cache/yuna-verify', { recursive: true });
    const shotFile = 'node_modules/.cache/yuna-verify/shell-integration.png';
    await fs.writeFile(shotFile, Buffer.from(shot.data, 'base64'));
    check('截图已保存', true, shotFile);
  } finally {
    // 清理本次验证产生的快照文件（.yuna 不入库，但避免堆积）
    for (const f of cleanupFiles) {
      await fs.rm(f, { force: true }).catch(() => {});
    }
    // 兜底恢复设置与清理新建会话
    try { await evalJs(resetTerminalSettingsExpr); } catch { /* ignore */ }
    // 兜底清理输入框里残留的终端快照 chip（脚本异常中断时也要保持用户输入框干净）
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
    for (const id of createdSessions) {
      try { await evalJs(`window.yunaShell.invoke('term:sessionKill', ${esc(id)})`); } catch { /* ignore */ }
    }
    ws.close();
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
