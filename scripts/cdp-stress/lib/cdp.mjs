/**
 * CDP 客户端：连接、执行、点击、键盘、重载、窗口 target 管理、异常采集
 * 连接模式与既有 CDP 脚手架一致（HTTP /json/list 发现 + WebSocket 调用）
 */

/**
 * 连接 CDP 并返回客户端
 * @param {number} port CDP 端口（ready-ide.json 的 cdpPort）
 * @returns 客户端对象
 */
export async function connectCdp(port) {
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(5000) })).json();
  // info 优先绑定 IDE 主页面 target（同端口还挂着主窗口与 DevTools，顺序不稳定）
  const page =
    list.find((t) => t.type === 'page' && t.url.includes('/packages/ide/ide.html')) ??
    list.find((t) => t.type === 'page' && t.title !== 'DevTools');
  if (!page) {
    throw new Error(`CDP 端口 ${port} 上未发现 IDE 页面 target`);
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('CDP WebSocket 连接失败'));
  });

  let seq = 0;
  const pending = new Map();
  /** 连接断开时统一失败全部挂起调用 */
  const failAll = (msg) => {
    for (const w of pending.values()) {
      w.reject(new Error(msg));
    }
    pending.clear();
  };
  ws.onclose = () => failAll('CDP 连接已断开（应用可能重启），请重连');
  ws.onerror = () => failAll('CDP 连接异常');

  /** 运行期采集的页面异常（H-NO-CRASH 用例窗口计数） */
  const exceptions = [];

  ws.onmessage = (event) => {
    const msg = JSON.parse(String(event.data));
    // info 异步事件（无 id）：异常与 console error 采集
    if (!msg.id && msg.method === 'Runtime.exceptionThrown') {
      // 异常详情对象（原始 text/description/stack 一并保留，取证需要原文）
      const details = msg.params?.exceptionDetails ?? null;
      // 页面异常原始描述（浏览器给出的人类可读文本）
      const rawText = String(details?.text ?? '');
      // 异常对象描述（含错误消息与调用栈）
      const description = String(details?.exception?.description ?? '');
      // 异常调用栈（优先结构化 stack，缺省回落到 description）
      const stack = String(details?.stackTrace?.callFrames?.map?.((frame) => `${frame.functionName || '(anonymous)'}@${frame.url}:${frame.lineNumber}:${frame.columnNumber}`).join('\n') ?? '');
      exceptions.push({
        at: Date.now(),
        text: rawText || description,
        description,
        stack,
      });
      return;
    }
    const waiter = pending.get(msg.id);
    if (waiter) {
      pending.delete(msg.id);
      msg.error ? waiter.reject(new Error(msg.error.message)) : waiter.resolve(msg.result);
    }
  };

  /** 发送 CDP 命令 */
  const call = (method, params = {}, timeoutMs = 20_000) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`CDP ${method} 超时 ${timeoutMs}ms`));
      }, timeoutMs);
      pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      ws.send(JSON.stringify({ id, method, params }));
    });

  // info 打开 Runtime 域以接收 exceptionThrown 事件
  await call('Runtime.enable').catch(() => undefined);

  /** 页面内执行表达式（返回值序列化；重负载页面可传更长超时） */
  const evalJs = async (expression, timeoutMs = 20_000) => {
    const r = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, timeoutMs);
    if (r.exceptionDetails) {
      throw new Error(`页面执行异常: ${r.exceptionDetails.text ?? ''} ${r.exceptionDetails.exception?.description ?? ''}`);
    }
    return r.result?.value;
  };

  /** 真实坐标点击（React 委托场景兜底） */
  const clickXY = async (x, y) => {
    const common = { button: 'left', buttons: 1, clickCount: 1 };
    await call('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, ...common });
    await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, ...common });
  };

  /** 点击选择器：先尝试原生 click，再按坐标补一次 */
  const click = async (selector) => {
    const rect = await evalJs(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    if (!rect) {
      throw new Error(`点击目标不存在: ${selector}`);
    }
    await evalJs(`document.querySelector(${JSON.stringify(selector)})?.click?.()`);
    await clickXY(rect.x, rect.y);
    return true;
  };

  /** 向聚焦元素插入文本（contenteditable 输入框适用） */
  const insertText = async (text) => {
    await call('Input.insertText', { text });
  };

  /** 按键下发（回车等） */
  const key = async (type, key, code, windowsVirtualKeyCode) => {
    await call('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: windowsVirtualKeyCode ?? 0 });
  };

  /** 枚举全部 target */
  const listTargets = async () => (await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(5000) })).json());

  /** 新开页面/窗口 target */
  const createTarget = (targetUrl) => call('Target.createTarget', { url: targetUrl });

  /** 关闭指定 target */
  const closeTarget = (targetId) => call('Target.closeTarget', { targetId });

  /** 重载当前页面（CH-18 应用重载） */
  const reload = () => call('Page.reload');

  /** 取用例窗口内的异常计数（取后清零） */
  const drainExceptions = () => {
    const n = exceptions.length;
    exceptions.length = 0;
    return n;
  };

  /** 查看当前窗口内异常详情（只读快照，不清零，供取证写入报告） */
  const peekExceptions = () => exceptions.map((item) => ({ ...item }));

  /** 取用例窗口内的异常详情（取后清零） */
  const drainExceptionDetails = () => {
    const list = exceptions.map((item) => ({ ...item }));
    exceptions.length = 0;
    return list;
  };

  /** 页面截图（REVIEW 证据附件用），返回 base64 字节 */
  const screenshot = async () => {
    const r = await call('Page.captureScreenshot', { format: 'png' });
    return Buffer.from(r.data, 'base64');
  };

  /** 关闭连接 */
  const close = () => {
    try {
      ws.close();
    } catch {
      // 忽略重复关闭
    }
  };

  return { evalJs, click, clickAt: clickXY, insertText, key, listTargets, createTarget, closeTarget, reload, screenshot, drainExceptions, drainExceptionDetails, peekExceptions, close, pageId: page.id, pageUrl: page.url };
}
