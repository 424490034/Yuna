// CDP 验证：源代码管理面板提交摘要区（本次提交包含哪些文件 + 数量）
// 覆盖：面板可达、摘要区渲染、数量与主进程 git 状态一致、提交按钮带计数、勾选切换真实改暂存区（自动还原）
//
// 前置：需已启动调试实例（pnpm start:debug:ide），CDP 端口 9223
import fs from 'node:fs/promises';

const CDP_PORT = 9223;
/** 被验证的仓库根（未打开工作区时 git 状态为空、摘要区按设计不渲染） */
const REPO_ROOT = 'D:\\code\\me\\yuan-platform';
const results = [];
const check = (name, pass, detail) => { results.push({ name, pass, detail }); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 连接 IDE 页面并建立 CDP 客户端 */
async function connect() {
  const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
  const page = list.find((t) => t.type === 'page' && (t.url || '').includes('ide.html'));
  if (!page) throw new Error('IDE page not found');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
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

/** 在指定坐标派发一次真实点击（Input 用视口坐标，元素须先滚动到可视区） */
async function clickAt(call, x, y) {
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await call('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}

/**
 * 点击 SCM 入口。
 * 必须排除 composer 的分支触发器（ref-composer-git-branch-trigger，其文案为「源代码管理: <分支>」），
 * 否则会打开分支菜单而非 SCM 面板。
 */
const clickScmEntry = `(() => {
  const vis = (n) => n.getClientRects().length > 0;
  const all = Array.from(document.querySelectorAll('button,[role="tab"]')).filter(vis);
  const ok = (n) => /^(源代码管理|source control)$/i.test(
    ((n.getAttribute('aria-label') || n.title || n.innerText || '').trim())
  );
  const hit = all.find((n) => ok(n) && !n.className.includes('ref-composer-git-branch-trigger'))
    || all.find((n) => ok(n));
  if (!hit) return { ok: false, seen: all.map((n) => ((n.getAttribute('aria-label') || n.title || n.innerText || '').trim()).slice(0, 20)).filter(Boolean).slice(0, 40) };
  hit.click();
  return { ok: true, cls: (hit.className || '').toString().slice(0, 60) };
})()`;

/** 读取摘要区与提交按钮的完整状态 */
const readState = `(() => {
  const vis = (n) => n.getClientRects().length > 0;
  const el = Array.from(document.querySelectorAll('[data-testid="commit-summary"]')).find(vis);
  const btn = Array.from(document.querySelectorAll('.ref-scm-commit-btn')).find(vis);
  if (!el) return { rendered: false };
  const countEl = el.querySelector('[data-testid="commit-summary-count"]');
  const items = Array.from(el.querySelectorAll('.ref-scm-commit-summary-item')).map((i) => ({
    path: i.getAttribute('title'),
    checked: !!i.querySelector('input[type="checkbox"]:checked'),
  }));
  return {
    rendered: true,
    countText: countEl ? countEl.innerText.replace(/\\s+/g, ' ').trim() : null,
    groups: Array.from(el.querySelectorAll('.ref-scm-commit-summary-group-head'))
      .map((g) => g.innerText.replace(/\\s+/g, ' ').trim()),
    items,
    checkedCount: items.filter((i) => i.checked).length,
    btn: btn ? { text: btn.innerText.replace(/\\s+/g, ' ').trim(), title: btn.getAttribute('title'), disabled: btn.disabled } : null,
  };
})()`;

async function main() {
  const { ws, call, evalJs } = await connect();
  try {
    // ── 0. 等待 IDE 就绪并打开被验证仓库 ──────────────────────────
    let booted = false;
    for (let i = 0; i < 40 && !booted; i += 1) {
      booted = await evalJs(`(() => typeof window.yunaShell === 'object' && !!document.querySelector('.ref-shell'))()`);
      if (!booted) await sleep(3000);
    }
    check('IDE 已就绪', booted === true, booted ? '' : '等待 120s 后 yunaShell/.ref-shell 仍未出现');
    if (!booted) throw new Error('IDE 未就绪，后续断言无法执行');

    const wsInfo = await evalJs(`(async () => {
      try {
        let cur = await window.yunaShell.invoke('workspace:get');
        if (!cur || !cur.ok || !cur.root) {
          await window.yunaShell.invoke('workspace:openPath', ${JSON.stringify(REPO_ROOT)});
          await new Promise((r) => setTimeout(r, 6000));
          cur = await window.yunaShell.invoke('workspace:get');
        }
        const main = (cur.folders || []).find((f) => f.kind === 'main');
        return { ok: true, root: cur.root, rootKey: main && main.rootKey };
      } catch (e) { return { ok: false, err: String(e).slice(0, 200) }; }
    })()`);
    check('已打开被验证工作区', wsInfo?.ok === true && !!wsInfo?.rootKey, JSON.stringify(wsInfo));
    if (!wsInfo?.ok || !wsInfo?.rootKey) throw new Error('工作区未就绪，后续断言无法执行');

    // ── 1. 打开 SCM 面板 ─────────────────────────────────────────
    //    面板开合有过渡动画，连点会丢，因此每步都以「实际渲染状态」为准再决定是否继续点。
    //    另外：面板打开时不会重新读取 git 状态（外部 git 操作后仍显示旧数据），
    //    故先关闭再打开，强制重新挂载以拿到当前真实状态。
    const isRendered = async () => (await evalJs(readState))?.rendered === true;
    const setScmOpen = async (want) => {
      for (let i = 0; i < 8; i += 1) {
        if ((await isRendered()) === want) return true;
        await evalJs(clickScmEntry);
        await sleep(3000);
      }
      return (await isRendered()) === want;
    };
    const openedOk = await setScmOpen(true);
    check('打开源代码管理面板', openedOk === true, openedOk ? '' : '多次点击后摘要区仍未渲染');
    const refreshedOk = (await setScmOpen(false)) && (await setScmOpen(true));
    check('重开面板以刷新 git 状态', refreshedOk === true, refreshedOk ? '' : '关闭或重开失败');
    const s0 = await evalJs(readState);
    check('提交摘要区已渲染', s0?.rendered === true, s0?.rendered ? '' : '打开面板后摘要区仍不可见');
    if (!s0?.rendered) throw new Error('摘要区未渲染，后续断言无法执行');

    // ── 2. 与主进程 git 状态比对（数量必须来自真实数据，不能是过期缓存）──
    const truth = await evalJs(`(async () => {
      const s = await window.yunaShell.invoke('git:statusForRoot', ${JSON.stringify(wsInfo.rootKey)});
      return s;
    })()`);
    const staged = truth?.stagedRels ?? [];
    const unstaged = truth?.unstagedRels ?? [];
    const untracked = truth?.untrackedRels ?? [];
    const conflicts = truth?.conflictRels ?? [];
    const truthTotal = new Set([...conflicts, ...staged, ...unstaged, ...untracked]).size;
    const truthAutoStage = staged.length === 0 && conflicts.length === 0 && (unstaged.length + untracked.length) > 0;
    const truthCommitCount = truthAutoStage ? unstaged.length + untracked.length : staged.length;
    check('摘要条目数与主进程 git 状态一致', s0.items.length === truthTotal,
      `ui=${s0.items.length} git=${truthTotal} (staged=${staged.length} unstaged=${unstaged.length} untracked=${untracked.length} conflict=${conflicts.length})`);

    // ── 3. 摘要内容：数量行 + 分组 + 勾选项 ───────────────────────
    check('数量行文案已渲染', typeof s0.countText === 'string' && s0.countText.length > 0, JSON.stringify(s0.countText));
    check('摘要含分组与勾选项', s0.items.length > 0 && s0.groups.length > 0,
      `items=${s0.items.length} groups=${JSON.stringify(s0.groups)}`);
    check('勾选态与暂存区一致', s0.checkedCount === staged.length,
      `checked=${s0.checkedCount} staged=${staged.length}`);

    // ── 4. 提交按钮带提交数量，且与 git 真值一致 ───────────────────
    //    文案用全角括号「（28）」，正则须同时兼容全角/半角
    const countFromText = /[（(]\s*(\d+)\s*[)）]/.exec(s0.btn?.text ?? '')?.[1];
    check('提交按钮展示提交数量', countFromText != null && Number(countFromText) === truthCommitCount,
      `btn=${JSON.stringify(s0.btn)} expected=${truthCommitCount}`);
    const titleCount = /\d+/.exec(s0.btn?.title ?? '')?.[0];
    check('提交按钮 title 同步数量', titleCount != null && Number(titleCount) === truthCommitCount,
      `title=${JSON.stringify(s0.btn?.title)} expected=${truthCommitCount}`);

    // ── 5. 勾选切换真实改暂存区（按文件路径定位，避免列表重排点错项）──
    const target = s0.items.find((i) => !i.checked);
    if (!target) {
      check('存在未勾选的可切换项', false, '摘要内全部已勾选，无法验证切换');
    } else {
      const clickItem = async (path) => {
        const box = await evalJs(`(() => {
          const vis = (n) => n.getClientRects().length > 0;
          const el = Array.from(document.querySelectorAll('[data-testid="commit-summary"]')).find(vis);
          const row = Array.from(el.querySelectorAll('.ref-scm-commit-summary-item'))
            .find((r) => r.getAttribute('title') === ${JSON.stringify(path)});
          if (!row) return null;
          const b = row.querySelector('input[type="checkbox"]');
          b.scrollIntoView({ block: 'center' });
          const r = b.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        })()`);
        if (!box) return false;
        await sleep(300);
        await clickAt(call, box.x, box.y);
        return true;
      };
      // 轮询直到目标项勾选态翻转（git 状态回读有延迟）
      const waitChecked = async (path, want) => {
        for (let i = 0; i < 25; i += 1) {
          await sleep(1000);
          const st = await evalJs(readState);
          const it = st?.items?.find((x) => x.path === path);
          if (it && it.checked === want) return st;
        }
        return await evalJs(readState);
      };
      try {
        const clicked = await clickItem(target.path);
        const after = await waitChecked(target.path, true);
        const nowChecked = after?.items?.find((x) => x.path === target.path)?.checked;
        check('勾选切换改变了暂存区', clicked === true && nowChecked === true,
          `path=${target.path} before=${target.checked} after=${nowChecked} checkedCount=${after?.checkedCount}`);
        check('数量文案随暂存区变化', after?.countText !== s0.countText,
          `before=${JSON.stringify(s0.countText)} after=${JSON.stringify(after.countText)}`);
      } finally {
        // 还原：取消勾选，回到初始暂存状态（无论断言是否失败都执行）
        const back = await clickItem(target.path);
        const restored = await waitChecked(target.path, false);
        const nowBack = restored?.items?.find((x) => x.path === target.path)?.checked;
        check('已还原暂存区到初始状态', back === true && nowBack === false,
          `path=${target.path} checked=${nowBack} checkedCount=${restored?.checkedCount}`);
      }
    }

    // ── 6. 截图留证 ──────────────────────────────────────────────
    const shot = await call('Page.captureScreenshot', { format: 'png' });
    const file = 'node_modules/.cache/yuna-verify/scm-commit-summary.png';
    await fs.mkdir('node_modules/.cache/yuna-verify', { recursive: true });
    await fs.writeFile(file, Buffer.from(shot.data, 'base64'));
    check('截图已保存', true, file);
  } finally {
    ws.close();
  }

  const failed = results.filter((r) => !r.pass);
  for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'} | ${r.name}${r.detail ? ' | ' + r.detail : ''}`);
  console.log(`\nTOTAL=${results.length} PASSED=${results.length - failed.length} FAILED=${failed.length}`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => { console.error('ERROR', e.message); process.exit(2); });
