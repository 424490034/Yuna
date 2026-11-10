#!/usr/bin/env node
/**
 * CDP 驱动工具：模型自主测试时通过 Chrome DevTools Protocol 驱动 Electron 真实窗口。
 *
 * 前置：先运行 `pnpm start:debug` 启动调试会话，待 ready.json 出现（应用就绪）后再调用本工具。
 * 用途：页面分析（analyze / snapshot / screenshot）与功能调用（click / fill / eval），
 *       以及窗口发现（list）。所有输出为可解析的 JSON 行，方便外部 agent 消费。
 *
 * 用法示例：
 *   node scripts/cdp-driver.mjs list
 *   node scripts/cdp-driver.mjs analyze
 *   node scripts/cdp-driver.mjs snapshot
 *   node scripts/cdp-driver.mjs screenshot node_modules/.cache/yuna-debug/screen.png
 *   node scripts/cdp-driver.mjs click "button:text 新建会话"   # 或 CSS 选择器
 *   node scripts/cdp-driver.mjs dblclick "div.dskApp"          # 双击（桌面图标打开）
 *   node scripts/cdp-driver.mjs fill "textarea" "你好"
 *   node scripts/cdp-driver.mjs eval "document.title"
 *   node scripts/cdp-driver.mjs wait 2000
 *
 * 可选参数（须置于子命令之后）：
 *   --port 9222      CDP 调试端口（默认取 YUNA_DEBUG_CDP_PORT 或 9222）
 *   --target Yuna    按标题匹配目标页面（默认取首个非 DevTools 页面）
 */
import { writeFileSync, mkdirSync } from 'fs';
import { dirname } from 'path';

// CDP 端口：环境变量优先，其次命令行，最后默认 9222
const argPort = process.argv.indexOf('--port');
const PORT = argPort !== -1
  ? process.argv[argPort + 1]
  : process.env.YUNA_DEBUG_CDP_PORT || '9222';

// 目标页面标题过滤（--target）
const argTarget = process.argv.indexOf('--target');
const TARGET_FILTER = argTarget !== -1 ? process.argv[argTarget + 1] : null;

// 单次调用统一超时（毫秒），避免 CDP 无响应时挂死
const CALL_TIMEOUT = 15000;

// 向标准输出打印一行 JSON（外部 agent 解析用）
function emit(payload) {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

// 连接并返回页面 target 的 WebSocket 调试端点
async function connectTarget() {
  let list;
  try {
    const resp = await fetch(`http://127.0.0.1:${PORT}/json/list`, { signal: AbortSignal.timeout(3000) });
    list = await resp.json();
  } catch (err) {
    // info 假死分类诊断：端口态三分（无监听=会话已退出 / 监听但超时=孤儿端口或 DevTools 假死）
    const listening = await isPortListening(PORT);
    if (!listening) {
      throw new Error(
        `CDP 端口 ${PORT} 无监听（${err.message}）。判定：调试会话已退出（ready-ide.json 为残留）。` +
          `恢复：重新启动 pnpm start:debug:ide（建议换 YUNA_DEBUG_CDP_PORT 避开可能的孤儿端口）`,
      );
    }
    throw new Error(
      `CDP 端口 ${PORT} 监听中但请求超时（${err.message}）。判定：DevTools HTTP 端点假死或孤儿端口（进程已死内核未释放）。` +
        `恢复：确认 ready-ide.json 的 pid 存活（tasklist /FI "PID eq <pid>"）；进程死→重启会话并换端口；进程活→重启实例（touch 任一 src/main 文件触发 electronmon）`,
    );
  }
  const page = list.find((t) => {
    if (t.type !== 'page') return false;
    if (t.title === 'DevTools') return false;
    if (TARGET_FILTER && !(t.title.includes(TARGET_FILTER) || t.url.includes(TARGET_FILTER))) return false;
    return true;
  });
  if (!page) {
    throw new Error(`未找到可调试页面 target（当前端口 ${PORT} 上的 target 列表：${JSON.stringify(list.map((t) => ({ title: t.title, type: t.type })))}）`);
  }
  return page;
}

// 端口监听探测（netstat 快照；LISTENING 归属进程可能已死，仅供假死分类参考）
async function isPortListening(port) {
  try {
    const { execFile } = await import('child_process');
    const out = await new Promise((resolve, reject) => {
      execFile('netstat', ['-ano'], { timeout: 4000, windowsHide: true }, (e, stdout) => (e ? reject(e) : resolve(stdout)));
    });
    return out.split('\n').some((line) => line.includes(`:${port}`) && line.includes('LISTENING'));
  } catch {
    return false;
  }
}

// 建立 WebSocket 连接并返回带 call() 的 CDP 客户端
async function createCdpClient() {
  const page = await connectTarget();
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error(`WebSocket 连接页面失败（${page.webSocketDebuggerUrl}）`));
  });

  let seq = 0;
  const pending = new Map();

  // 连接中断时统一失败所有挂起的调用，避免等满超时（应用重启场景 fail-fast）
  const failAllPending = (msg) => {
    for (const { reject } of pending.values()) reject(new Error(msg));
    pending.clear();
  };

  ws.onclose = () => failAllPending('CDP 连接已断开（应用可能已重启），请轮询 ready.json 后重试');
  ws.onerror = () => failAllPending('CDP 连接异常');

  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
  };

  // CDP 方法调用封装：带超时与序列号匹配
  const call = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const mid = ++seq;
      pending.set(mid, { resolve, reject });
      ws.send(JSON.stringify({ id: mid, method, params }));
      setTimeout(() => {
        if (pending.has(mid)) {
          pending.delete(mid);
          reject(new Error(`CDP 调用超时：${method}`));
        }
      }, CALL_TIMEOUT);
    });

  return { ws, call, page };
}

// Runtime.evaluate 的返回值统一解包（避免异常被吞掉）
async function evaluate(call, expression, awaitPromise = false) {
  const r = await call('Runtime.evaluate', { expression, awaitPromise, returnByValue: true });
  if (r.exceptionDetails) {
    return { error: r.exceptionDetails.exception?.description ?? 'evaluate 异常' };
  }
  return r.result?.value;
}

// ---- 各子命令实现 ----

// list：枚举当前 CDP 端口上的全部页面 target（窗口发现）
async function actionList() {
  let list;
  try {
    const resp = await fetch(`http://127.0.0.1:${PORT}/json/list`, { signal: AbortSignal.timeout(3000) });
    list = await resp.json();
  } catch (_err) {
    // info 与 connectTarget 同源假死分类：无监听=会话退出 / 监听超时=孤儿端口或端点假死
    const listening = await isPortListening(PORT);
    if (!listening) {
      emit({ error: `CDP 端口 ${PORT} 无监听。判定：调试会话已退出。恢复：重启 pnpm start:debug:ide（建议换端口避开孤儿端口）` });
      return;
    }
    emit({ error: `CDP 端口 ${PORT} 监听中但超时。判定：DevTools 端点假死或孤儿端口。恢复：核对 ready-ide.json pid 存活；进程死→换端口重启；进程活→touch src/main 触发 electronmon 重启` });
    return;
  }
  emit({ targets: list.map((t) => ({ id: t.id, title: t.title, type: t.type, url: t.url })) });
}

// analyze：页面分析——标题/URL/正文/可交互元素统计与可见元素文本
async function actionAnalyze({ call }) {
  const expr = `JSON.stringify({
    title: document.title,
    url: location.href,
    readyState: document.readyState,
    bodyTextLen: document.body ? document.body.innerText.length : -1,
    buttons: Array.from(document.querySelectorAll('button')).filter((b) => b.offsetParent !== null).map((b) => (b.innerText || b.title || b.getAttribute('aria-label') || '').trim()).filter((t) => t.length > 0),
    inputs: Array.from(document.querySelectorAll('input, textarea, select')).filter((i) => i.offsetParent !== null).map((i) => i.tagName + '[' + (i.name || i.placeholder || i.type || '') + ']'),
    links: Array.from(document.querySelectorAll('a')).filter((a) => a.offsetParent !== null && a.innerText.trim()).map((a) => a.innerText.trim().slice(0, 20))
  })`;
  const value = await evaluate(call, expr);
  emit({ page: value });
}

// snapshot：可访问性快照——从 body 递归输出可交互元素缩进树（页面结构分析）
async function actionSnapshot({ call }) {
  const expr = `(() => {
    const lines = [];
    const walk = (node, depth) => {
      const tag = node.tagName ? node.tagName.toLowerCase() : node.nodeName.toLowerCase();
      const text = (node.childNodes.length === 1 && node.childNodes[0].nodeType === 3 ? node.childNodes[0].textContent : '').trim();
      const role = node.getAttribute ? node.getAttribute('role') : null;
      const label = text || node.getAttribute('aria-label') || node.getAttribute('placeholder') || '';
      if (['button','input','textarea','select','a','img','[role]'].some((s) => s === tag || (s === '[role]' && role))) {
        lines.push('  '.repeat(depth) + tag + (label ? ': ' + label.slice(0, 30) : ''));
      }
      for (const child of node.children || []) walk(child, depth + 1);
    };
    walk(document.body, 0);
    return lines.slice(0, 120).join('\\n');
  })()`;
  const value = await evaluate(call, expr);
  emit({ snapshot: value });
}

// screenshot：截图保存为 PNG，输出文件绝对路径
async function actionScreenshot({ call }, filePath) {
  const shot = await call('Page.captureScreenshot', { format: 'png' });
  const abs = filePath.startsWith('/') || /^[A-Za-z]:/.test(filePath) ? filePath : `${process.cwd()}/${filePath}`;
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, Buffer.from(shot.data, 'base64'));
  emit({ screenshot: abs, bytes: Buffer.byteLength(shot.data, 'base64') });
}

// 定位目标元素中心点。支持 CSS 选择器或 "tag:text 文本" 便捷语法。
// 在页面侧完成定位（避免跨调用传 index），供 click / dblclick 复用
async function findTargetPoint(call, selector) {
  // info 坐标语法 "@x,y"：直接按坐标点击（配合只读 eval 定位结果做真实输入）
  if (selector.startsWith('@')) {
    const [cx, cy] = selector.slice(1).split(',').map((v) => Number(v.trim()));
    if (Number.isFinite(cx) && Number.isFinite(cy)) {
      return { ok: true, x: cx, y: cy };
    }
    return { ok: false, reason: '坐标语法非法（应为 @x,y）' };
  }
  const colon = selector.indexOf(':text ');
  let expr;
  if (colon !== -1) {
    // 便捷语法：按标签 + 文本（title/aria-label 兜底）匹配可点击元素
    // 注意：':text ' 前缀长度为 6（含尾随空格），文本从 colon+6 开始
    const tag = selector.slice(0, colon) || 'button';
    const text = selector.slice(colon + 6);
    expr = `(() => {
      const list = Array.from(document.querySelectorAll(${JSON.stringify(tag)})).filter((el) => {
        if (el.offsetParent === null) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth;
      });
      const want = ${JSON.stringify(text)};
      const label = (el) => (el.innerText || el.title || el.getAttribute('aria-label') || '').trim();
      const hit = list.find((el) => label(el) === want) || list.find((el) => label(el).includes(want));
      if (!hit) return { ok: false, reason: '元素未找到' };
      const r = hit.getBoundingClientRect();
      return { ok: true, x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`;
  } else {
    // 常规 CSS 选择器：优先命中视口内元素，规避屏幕外的隐藏副本
    expr = `(() => {
      const hit = Array.from(document.querySelectorAll(${JSON.stringify(selector)})).find((el) => {
        if (el.offsetParent === null) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth;
      });
      if (!hit) return { ok: false, reason: '元素未找到' };
      const r = hit.getBoundingClientRect();
      return { ok: true, x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`;
  }
  const r = await evaluate(call, expr);
  if (r?.ok !== true) return { ok: false, reason: r?.reason ?? '定位失败' };
  return { ok: true, x: r.x, y: r.y };
}

// 按坐标派发一次真实鼠标按下/释放（clickCount 递增可触发浏览器双击判定）
async function dispatchMouseClick(call, x, y, clickCount) {
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await call('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount });
  await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount });
}

// click：单击目标元素。支持 CSS 选择器或 "tag:text 文本" 便捷语法。
// 用 CDP 真实鼠标事件按元素中心坐标点击，
// 兼容 antd 等依赖 pointerdown/pointerup 事件序列的组件（el.click() 合成点击对它们无效）
async function actionClick({ call }, selector) {
  const p = await findTargetPoint(call, selector);
  if (p.ok !== true) {
    emit({ ok: false, action: 'click', target: selector, reason: p.reason });
    return;
  }
  await dispatchMouseClick(call, p.x, p.y, 1);
  emit({ ok: true, action: 'click', target: selector, at: [Math.round(p.x), Math.round(p.y)] });
}

// dblclick：双击目标元素（桌面类应用的图标常需双击打开）。
// 两次按下/释放的 clickCount 递增（1→2），浏览器据此判定为双击
async function actionDblClick({ call }, selector) {
  const p = await findTargetPoint(call, selector);
  if (p.ok !== true) {
    emit({ ok: false, action: 'dblclick', target: selector, reason: p.reason });
    return;
  }
  await dispatchMouseClick(call, p.x, p.y, 1);
  await dispatchMouseClick(call, p.x, p.y, 2);
  emit({ ok: true, action: 'dblclick', target: selector, at: [Math.round(p.x), Math.round(p.y)] });
}

// fill：向输入框填入文本并派发 input 事件（兼容 React 受控组件与 contenteditable 输入区）
async function actionFill({ call }, selector, text) {
  const expr = `(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return { ok: false, reason: 'not found' };
    if (el.isContentEditable) {
      el.textContent = ${JSON.stringify(text)};
    } else {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set || Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
      if (setter) setter.call(el, ${JSON.stringify(text)}); else el.value = ${JSON.stringify(text)};
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return { ok: true };
  })()`;
  const r = await evaluate(call, expr);
  emit({ ok: r?.ok === true, action: 'fill', target: selector, text });
}

// eval：执行任意 JS 表达式并返回结果
async function actionEval({ call }, expression) {
  // awaitPromise=true：允许 eval 执行顶层异步表达式（如 fetch、async IIFE）
  const value = await evaluate(call, expression, true);
  emit({ result: value });
}

// wheel：在指定坐标派发真实鼠标滚轮事件（Input.dispatchMouseEvent type=mouseWheel，
// isTrusted=true）。用法：wheel <deltaX> <deltaY> [x] [y]，坐标缺省为视口中心
async function actionWheel(client, deltaX, deltaY, x, y) {
  const call = (method, params = {}) => client.call(method, params);
  let px = x;
  let py = y;
  if (!px || !py) {
    const metrics = await call('Page.getLayoutMetrics');
    const w = metrics?.cssContentSize?.width ?? metrics?.contentSize?.width ?? 1280;
    const h = metrics?.cssContentSize?.height ?? metrics?.contentSize?.height ?? 800;
    px = px || Math.round(Math.min(w, 1024) / 2 + 200);
    py = py || Math.round(Math.min(h, 768) / 2);
  }
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: px, y: py });
  await call('Input.dispatchMouseEvent', { type: 'mouseWheel', x: px, y: py, deltaX, deltaY });
  emit({ ok: true, action: 'wheel', at: [Math.round(px), Math.round(py)], deltaX, deltaY });
}

// key：向当前聚焦元素派发真实键盘事件（Input.dispatchKeyEvent；isTrusted=true，
// 触发 React 合成事件与浏览器默认行为）。用法：key ArrowUp / key Enter / key "a"
async function actionKey({ call }, keyName) {
  if (!keyName) {
    emit({ ok: false, action: 'key', reason: '缺少键名' });
    return;
  }
  // 常见命名键的 keyCode 映射（其余按键按 0 处理，React 只读 key 属性）
  const KEY_CODES = {
    ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39,
    Enter: 13, Escape: 27, Tab: 9, Backspace: 8, Delete: 46,
  };
  const base = { key: keyName, windowsVirtualKeyCode: KEY_CODES[keyName] ?? 0, nativeVirtualKeyCode: KEY_CODES[keyName] ?? 0 };
  await call('Input.dispatchKeyEvent', { type: 'keyDown', ...base });
  await call('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  emit({ ok: true, action: 'key', key: keyName });
}

// wait：在 Node 侧等待指定毫秒（用于等待 HMR 生效 / 界面加载）
async function actionWait(ms) {
  const n = Number(ms);
  const delay = Number.isFinite(n) && n >= 0 ? n : 1000;
  await new Promise((resolve) => setTimeout(resolve, delay));
  emit({ waitedMs: delay });
}

// type：向当前聚焦元素输入文本（逐字符 dispatchKeyEvent 携带 text，真实字符注入；
// monaco 等编辑器 textarea 为 readOnly 时 Input.insertText 无效，需走按键字符注入）
async function actionType({ call }, text) {
  if (!text) {
    emit({ ok: false, action: 'type', reason: '缺少文本' });
    return;
  }
  for (const ch of text) {
    await call('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: ch,
      text: ch,
      windowsVirtualKeyCode: ch.toUpperCase().charCodeAt(0),
      nativeVirtualKeyCode: ch.toUpperCase().charCodeAt(0),
    });
    await call('Input.dispatchKeyEvent', { type: 'keyUp', key: ch });
  }
  emit({ ok: true, action: 'type', length: text.length });
}

// front：将页面带到前台（Page.bringToFront），避免隐藏窗口的定时器节流干扰 UI 观测
async function actionFront({ call }) {
  await call('Page.bringToFront', {});
  emit({ ok: true, action: 'front' });
}

// ---- 入口：解析子命令与位置参数并分发 ----

const action = process.argv[2];

// 收集位置参数：跳过 --port/--target 及其取值（便于 eval/fill 透传含空格的表达式）
const raw = process.argv.slice(3);
const args = [];
for (let i = 0; i < raw.length; i += 1) {
  if (raw[i] === '--port' || raw[i] === '--target') {
    i += 1; // 跳过选项值
    continue;
  }
  args.push(raw[i]);
}

(async () => {
  if (!action || action.startsWith('--')) {
    emit({ error: '缺少子命令。用法：node scripts/cdp-driver.mjs <list|analyze|snapshot|screenshot|click|dblclick|fill|eval|wait> [参数]' });
    process.exit(1);
  }
  if (action === 'list') return actionList();
  if (action === 'wait') return actionWait(args[0]);

  const client = await createCdpClient();
  try {
    if (action === 'analyze') return await actionAnalyze(client);
    if (action === 'snapshot') return await actionSnapshot(client);
    if (action === 'screenshot') return await actionScreenshot(client, args[0] || 'node_modules/.cache/yuna-debug/screen.png');
    if (action === 'click') return await actionClick(client, args[0]);
    if (action === 'dblclick') return await actionDblClick(client, args[0]);
    if (action === 'fill') return await actionFill(client, args[0], args[1] || '');
    if (action === 'eval') return await actionEval(client, args.join(' '));
    if (action === 'key') return await actionKey(client, args[0]);
    if (action === 'wheel') return await actionWheel(client, Number(args[0] || 0), Number(args[1] || 0), Number(args[2] || 0), Number(args[3] || 0));
    if (action === 'type') return await actionType(client, args.join(' '));
    if (action === 'front') return await actionFront(client);
    emit({ error: `未知子命令：${action}` });
    process.exit(1);
  } finally {
    client.ws.close();
  }
})().then(() => {
  // info 强制退出：WebSocket close 握手可能悬挂，短暂延迟仅用于刷出 stdout
  setTimeout(() => process.exit(0), 50);
}).catch((err) => {
  emit({ error: err.message });
  process.exit(1);
});
