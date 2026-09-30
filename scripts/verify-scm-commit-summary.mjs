// CDP 验证：源代码管理面板提交摘要区（本次提交包含哪些文件 + 数量）
// 覆盖：摘要区渲染、数量文案、提交按钮带计数、勾选切换真实改暂存区（可回滚）
import fs from 'node:fs/promises';

const CDP_PORT = 9223;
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

/** 在页面内点击某元素中心（先滚动到可视区，视口坐标才有效） */
async function clickSelector(call, evalJs, selector) {
  const box = await evalJs(`(() => {
    const el = Array.from(document.querySelectorAll(${JSON.stringify(selector)}))
      .find((n) => n.getClientRects().length > 0);
    if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
  if (!box) return false;
  await sleep(300);
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y });
  await call('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  return true;
}

async function main() {
  const { ws, call, evalJs } = await connect();
  try {
    // 1. 打开源代码管理面板（左侧栏 Git 图标）
    const opened = await evalJs(`(() => {
      const vis = (n) => n.getClientRects().length > 0;
      const hit = Array.from(document.querySelectorAll('button,[role="tab"],[data-testid]'))
        .filter(vis)
        .find((b) => /源代码管理|source control/i.test(
          (b.innerText || '') + '|' + (b.getAttribute('aria-label') || '') + '|' + (b.getAttribute('title') || '')
        ));
      if (hit) { hit.click(); return { ok: true }; }
      return { ok: false, seen: Array.from(document.querySelectorAll('button')).filter(vis)
        .map((b) => ((b.innerText || '') + '|' + (b.getAttribute('aria-label') || '') + '|' + (b.getAttribute('title') || '')).slice(0, 40))
        .filter(Boolean).slice(0, 60) };
    })()`);
    check('打开源代码管理面板', opened?.ok === true, opened?.ok ? '' : JSON.stringify(opened?.seen || []).slice(0, 400));

    // 2. 等待提交摘要区出现（面板懒加载 + git 状态回读）
    let ready = false;
    for (let i = 0; i < 30 && !ready; i += 1) {
      await sleep(500);
      ready = await evalJs(`(() => {
        const el = Array.from(document.querySelectorAll('[data-testid="commit-summary"]'))
          .find((n) => n.getClientRects().length > 0);
        return !!el;
      })()`);
    }
    check('提交摘要区已渲染', ready === true, ready ? '' : '等待 15s 后摘要区仍不可见');
    if (!ready) throw new Error('摘要区未渲染，后续断言无法执行');

    // 3. 摘要内容：数量行 + 分组 + 勾选项
    const summary = await evalJs(`(() => {
      const el = Array.from(document.querySelectorAll('[data-testid="commit-summary"]'))
        .find((n) => n.getClientRects().length > 0);
      const countEl = el.querySelector('[data-testid="commit-summary-count"]');
      const boxes = Array.from(el.querySelectorAll('input[type="checkbox"]'));
      return {
        countText: countEl ? countEl.innerText.trim() : null,
        groups: Array.from(el.querySelectorAll('.ref-scm-commit-summary-group-head')).map((g) => g.innerText.trim().replace(/\\s+/g, ' ')),
        itemCount: boxes.length,
        checkedCount: boxes.filter((b) => b.checked).length,
        firstItems: Array.from(el.querySelectorAll('.ref-scm-commit-summary-item')).slice(0, 3)
          .map((i) => ({ name: (i.querySelector('.ref-scm-commit-summary-name') || {}).innerText, title: i.getAttribute('title') })),
      };
    })()`);
    check('数量行文案已渲染', typeof summary?.countText === 'string' && summary.countText.length > 0, JSON.stringify(summary?.countText));
    check('摘要含分组与勾选项', summary?.itemCount > 0 && summary?.groups.length > 0, `items=${summary?.itemCount} groups=${JSON.stringify(summary?.groups)}`);

    // 4. 提交按钮带提交数量
    const btn = await evalJs(`(() => {
      const vis = (n) => n.getClientRects().length > 0;
      const b = Array.from(document.querySelectorAll('.ref-scm-commit-btn')).find(vis);
      if (!b) return null;
      return { text: b.innerText.trim(), title: b.getAttribute('title'), disabled: b.disabled };
    })()`);
    const countFromText = /\\((\\d+)\\)/.exec(btn?.text ?? '')?.[1];
    check('提交按钮展示提交数量', countFromText != null && Number(countFromText) > 0, JSON.stringify(btn));
    check('提交按钮数量与摘要勾选数一致', String(summary?.checkedCount ?? -1) === String(countFromText),
      `checked=${summary?.checkedCount} btnCount=${countFromText}`);

    // 5. 勾选切换真实改暂存区：找一个未勾选项点一下，等刷新后再点回来（最终回到原状态）
    const before = await evalJs(`(() => {
      const vis = (n) => n.getClientRects().length > 0;
      const el = Array.from(document.querySelectorAll('[data-testid="commit-summary"]')).find(vis);
      const boxes = Array.from(el.querySelectorAll('input[type="checkbox"]'));
      return { total: boxes.length, checked: boxes.filter((b) => b.checked).length };
    })()`);
    const targetIdx = await evalJs(`(() => {
      const vis = (n) => n.getClientRects().length > 0;
      const el = Array.from(document.querySelectorAll('[data-testid="commit-summary"]')).find(vis);
      const boxes = Array.from(el.querySelectorAll('input[type="checkbox"]'));
      return boxes.findIndex((b) => !b.checked);
    })()`);
    if (targetIdx < 0) {
      check('存在未勾选的可切换项', false, '摘要内全部已勾选，无法验证切换');
    } else {
      const sel = `.ref-scm-commit-summary-item:nth-of-type(${targetIdx + 1}) input[type="checkbox"]`;
      // info nth-of-type 在分组结构下不可靠，改为按索引点击真实元素中心
      const box = await evalJs(`(() => {
        const vis = (n) => n.getClientRects().length > 0;
        const el = Array.from(document.querySelectorAll('[data-testid="commit-summary"]')).find(vis);
        const b = Array.from(el.querySelectorAll('input[type="checkbox"]'))[${targetIdx}];
        if (!b) return null;
        b.scrollIntoView({ block: 'center' });
        const r = b.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })()`);
      await sleep(300);
      await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y });
      await call('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
      await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
      await sleep(2500);
      const afterToggle = await evalJs(`(() => {
        const vis = (n) => n.getClientRects().length > 0;
        const el = Array.from(document.querySelectorAll('[data-testid="commit-summary"]')).find(vis);
        const boxes = Array.from(el.querySelectorAll('input[type="checkbox"]'));
        return { checked: boxes.filter((b) => b.checked).length, countText: (el.querySelector('[data-testid="commit-summary-count"]')||{}).innerText };
      })()`);
      check('勾选切换改变了暂存区与数量', afterToggle?.checked !== before.checked,
        `before=${JSON.stringify(before)} after=${JSON.stringify(afterToggle)} sel=${sel}`);

      // 6. 还原：再点一次同一项，回到初始状态
      const box2 = await evalJs(`(() => {
        const vis = (n) => n.getClientRects().length > 0;
        const el = Array.from(document.querySelectorAll('[data-testid="commit-summary"]')).find(vis);
        const b = Array.from(el.querySelectorAll('input[type="checkbox"]'))[${targetIdx}];
        if (!b) return null;
        b.scrollIntoView({ block: 'center' });
        const r = b.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, checked: b.checked };
      })()`);
      if (box2) {
        await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box2.x, y: box2.y });
        await call('Input.dispatchMouseEvent', { type: 'mousePressed', x: box2.x, y: box2.y, button: 'left', clickCount: 1 });
        await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box2.x, y: box2.y, button: 'left', clickCount: 1 });
        await sleep(2500);
      }
      const restored = await evalJs(`(() => {
        const vis = (n) => n.getClientRects().length > 0;
        const el = Array.from(document.querySelectorAll('[data-testid="commit-summary"]')).find(vis);
        const boxes = Array.from(el.querySelectorAll('input[type="checkbox"]'));
        return { checked: boxes.filter((b) => b.checked).length };
      })()`);
      check('已还原暂存区到初始状态', restored?.checked === before.checked, `before=${before.checked} restored=${restored?.checked}`);
    }

    // 7. 截图留证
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
