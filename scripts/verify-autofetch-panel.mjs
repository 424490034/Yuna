// CDP 验证：设置 → 源代码管理 → 自动抓取面板真实交互
// 覆盖：面板可达、作用域三态切换、抓取周期禁用态、持久化回读
import fs from 'node:fs/promises';

const CDP_PORT = 9223;
const results = [];
const check = (name, pass, detail) => { results.push({ name, pass, detail }); };

/** 复用 cdp-driver 的连接方式：定位 IDE 页面并建立 CDP 客户端 */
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 按元素中心派发真实鼠标点击（antd Select 依赖 pointer 事件序列） */
async function clickAt(call, x, y) {
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await call('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}

/**
 * 在页面内点击某元素中心（取第一个有实际尺寸的可见实例）
 * 注意：Input.dispatchMouseEvent 用视口坐标，元素在视口外时必须先滚动到可视区，
 * 否则坐标会落到视口外、点击静默失效（长页面底部元素常见）。
 */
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
  await clickAt(call, box.x, box.y);
  return true;
}

async function main() {
  const { ws, call, evalJs } = await connect();
  try {
    // 1. 打开设置页
    // 注意：设置面板关闭时 DOM 仍保留（.ref-settings-backdrop display:none），
    // 因此不能只看面板是否存在，必须以 backdrop 是否可见为准
    const backdropVisible = () => evalJs(`(() => {
      const b = document.querySelector('.ref-settings-backdrop');
      return !!b && getComputedStyle(b).display !== 'none' && b.getClientRects().length > 0;
    })()`);

    if (!(await backdropVisible())) {
      const ok = await clickSelector(call, evalJs, '.ref-settings-btn');
      check('点击设置入口按钮', ok === true, ok ? '' : '未找到 .ref-settings-btn');
      for (let i = 0; i < 20 && !(await backdropVisible()); i += 1) await sleep(300);
    }
    const openedOk = await backdropVisible();
    check('设置页已打开', openedOk === true, openedOk ? '' : 'ref-settings-backdrop 仍不可见');

    // 2. 切到「执行与安全」分类（分类项为 button.ref-settings-nav-row，切换走异步过渡需等待）
    const cat = await evalJs(`(() => {
      const hit = Array.from(document.querySelectorAll('button.ref-settings-nav-row'))
        .find((b) => (b.innerText || '').trim() === '执行与安全');
      if (!hit) return { ok: false, seen: Array.from(document.querySelectorAll('button.ref-settings-nav-row')).map((b) => (b.innerText || '').trim()) };
      hit.click();
      return { ok: true };
    })()`);
    check('切到执行与安全分类', cat?.ok === true, cat?.ok ? '' : JSON.stringify(cat?.seen || []).slice(0, 300));
    // 等待懒加载 + 过渡动画结束（抓取卡出现实际尺寸才算切换完成）
    let ready = false;
    for (let i = 0; i < 20 && !ready; i += 1) {
      await sleep(500);
      ready = await evalJs(`(() => {
        const el = document.querySelector('#git-autofetch-mode');
        return !!el && el.getClientRects().length > 0;
      })()`);
    }
    check('自动抓取卡可见', ready === true, ready ? '' : '等待 10s 后抓取卡仍不可见');
    // 分类高亮应停在「执行与安全」，避免误判在别的分类
    const active = await evalJs(`(document.querySelector('.ref-settings-nav-row.is-active') || {}).innerText || null`);
    check('当前分类为执行与安全', active === '执行与安全', `active=${active}`);

    // 旧分类「源代码管理」应已从导航移除
    const goneOld = await evalJs(`!Array.from(document.querySelectorAll('button.ref-settings-nav-row'))
      .some((b) => (b.innerText || '').trim() === '源代码管理')`);
    check('导航中已无「源代码管理」', goneOld === true, `present=${!goneOld}`);

    // 3. 抓取卡渲染：标题 + 两个字段可见
    const panel = await evalJs(`(() => {
      const el = Array.from(document.querySelectorAll('[data-testid="settings-git-autofetch-card"]'))
        .find((n) => n.getClientRects().length > 0);
      if (!el) return { found: false };
      const mode = el.querySelector('#git-autofetch-mode');
      const interval = el.querySelector('#git-autofetch-interval');
      return {
        found: true,
        text: el.innerText.replace(/\\s+/g, ' ').slice(0, 200),
        hasMode: !!mode,
        hasInterval: !!interval,
        modeText: mode ? (mode.innerText || '').trim() : null,
        intervalText: interval ? (interval.innerText || '').trim() : null,
        intervalDisabled: interval ? interval.disabled === true : null,
      };
    })()`);
    check('自动抓取卡已渲染', panel?.found === true, JSON.stringify(panel));
    check('作用域与周期控件均存在', panel?.hasMode === true && panel?.hasInterval === true, `mode=${panel?.modeText} interval=${panel?.intervalText}`);

    // 4. 打开作用域下拉，验证三态选项都在
    // 注意：VoidSelect 菜单 portal 到 body 且 position:fixed，offsetParent 为 null，须用 getClientRects 判可见
    const opened2 = await clickSelector(call, evalJs, '#git-autofetch-mode');
    await sleep(700);
    const options = await evalJs(`(() => {
      return Array.from(document.querySelectorAll('[role="option"]'))
        .filter((o) => o.getClientRects().length > 0)
        .map((o) => ({ text: (o.innerText || '').trim(), selected: o.getAttribute('aria-selected') }));
    })()`);
    const optText = JSON.stringify(options);
    check('点击后作用域下拉展开', opened2 === true && Array.isArray(options) && options.length > 0, `clicked=${opened2} ${optText}`);
    check('作用域下拉含关闭/所有仓库/仅当前仓库',
      ['关闭', '所有仓库', '仅当前仓库'].every((k) => optText.includes(k)), optText);

    // 5. 选「所有仓库」，验证周期控件解禁
    const picked = await evalJs(`(() => {
      const hit = Array.from(document.querySelectorAll('[role="option"]'))
        .find((o) => (o.innerText || '').trim() === '所有仓库');
      if (!hit) return false;
      const r = hit.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    if (picked) await clickAt(call, picked.x, picked.y);
    await sleep(800);
    const afterPick = await evalJs(`(() => {
      const vis = (sel) => Array.from(document.querySelectorAll(sel)).find((n) => n.getClientRects().length > 0);
      const mode = vis('#git-autofetch-mode');
      const interval = vis('#git-autofetch-interval');
      return {
        modeText: mode ? (mode.innerText || '').trim() : null,
        intervalDisabled: interval ? interval.disabled === true : null,
      };
    })()`);
    check('切到「所有仓库」后周期控件解禁',
      afterPick?.modeText === '所有仓库' && afterPick?.intervalDisabled === false,
      `${JSON.stringify(picked)} ${JSON.stringify(afterPick)}`);

    // 6. 持久化回读：直接读 localStorage 确认写入
    // 注意：不能对 JSON.stringify 结果做子串匹配（内部引号被转义），须解析后判断
    const persisted = await evalJs(`(() => {
      const raw = localStorage.getItem('yuna.git.autofetch');
      if (!raw) return { found: false };
      try { return { found: true, parsed: JSON.parse(raw) }; } catch { return { found: true, parsed: null, raw }; }
    })()`);
    check('配置已持久化到 localStorage',
      persisted?.found === true && persisted?.parsed?.mode === 'all',
      JSON.stringify(persisted));

    // 7. 截图留证
    const shot = await call('Page.captureScreenshot', { format: 'png' });
    const file = 'node_modules/.cache/yuna-verify/autofetch-panel.png';
    await fs.mkdir('node_modules/.cache/yuna-verify', { recursive: true });
    await fs.writeFile(file, Buffer.from(shot.data, 'base64'));
    check('截图已保存', true, file);

    // 8. 收尾：把作用域恢复为默认「关闭」，避免验证脚本污染用户配置
    const restored = await evalJs(`(() => {
      const cur = JSON.parse(localStorage.getItem('yuna.git.autofetch') || '{}');
      const next = { ...cur, mode: 'off' };
      localStorage.setItem('yuna.git.autofetch', JSON.stringify(next));
      return JSON.parse(localStorage.getItem('yuna.git.autofetch'));
    })()`);
    check('已恢复默认配置', restored?.mode === 'off', JSON.stringify(restored));
  } finally {
    ws.close();
  }

  const failed = results.filter((r) => !r.pass);
  for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'} | ${r.name}${r.detail ? ' | ' + r.detail : ''}`);
  console.log(`\nTOTAL=${results.length} PASSED=${results.length - failed.length} FAILED=${failed.length}`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => { console.error('ERROR', e.message); process.exit(2); });
