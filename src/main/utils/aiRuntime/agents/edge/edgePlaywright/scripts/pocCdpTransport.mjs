#!/usr/bin/env node
// info PoC — CDP transport 可行性验证（Task 1 临时脚本，验证通过后删除）
// info 通过 Electron webContents.debugger 构造最小 CDP transport，
// info 桥接 playwright-core 的 chromium.connectOverCDP，验证新版 Edge 内核链路五点可行性。
// info 参考 VS Code browserViewDebugger.ts / playwrightService.ts 的 transport 接线方式（注释已按开源脱敏规则改写）。

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

// info PoC 日志（统一前缀，便于在启动日志 output 中检索）
// eslint-disable-next-line no-console
const log = (tag, ...args) => console.log(`[PoC-CDP][${tag}]`, ...args);

// info PoC 调试跟踪（文件级，避免依赖 dev server 的 output 重定向）
const CDP_TRACE_FILE = path.join(process.cwd(), 'poc-cdp-trace.log');
const cdpTrace = (...args) => {
  // eslint-disable-next-line no-console
  fs.appendFileSync(CDP_TRACE_FILE, `[${new Date().toISOString()}] ${args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')}\n`);
};

/**
 * 记录单个验证点结果并打印。
 * @param {Array<{ name: string; pass: boolean; detail: string }>} points 结果收集容器
 * @param {string} name 验证点名
 * @param {boolean} pass 是否通过
 * @param {string} [detail] 详细说明
 */
function recordPoint(points, name, pass, detail = '') {
  points.push({ name, pass: Boolean(pass), detail });
  log(pass ? 'PASS' : 'FAIL', name, detail || '--');
}

/**
 * 等待 connectOverCDP 之后页面上出现首个 page 实例。
 * connectOverCDP 接到现有页面 target 上时，页面是异步注册为 Playwright page 的。
 * @param {import('playwright-core').Browser} browser
 * @param {number} timeoutMs
 * @returns {Promise<import('playwright-core').Page | undefined>}
 */
async function waitForFirstPage(browser, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const contexts = browser.contexts();
    const context = contexts[0];
    if (context) {
      const pages = context.pages();
      if (pages.length > 0) {
        return pages[0];
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  return undefined;
}

/**
 * 运行 CDP transport 可行性验证：对 Edge webview 的真实 webContents 逐点验证。
 * @param {import('electron').WebContents} wc Edge 页面的真实 webContents
 * @returns {Promise<{ points: Array<{ name: string; pass: boolean; detail: string }>, conclusion: string, durationMs: number }>}
 */
export async function runPocCdpTransport(wc) {
  // info 捕获被 Playwright 吞掉的异常，避免静默挂起难以定位
  const onUnhandled = (reason) => {
    // eslint-disable-next-line no-console
    fs.appendFileSync(CDP_TRACE_FILE, `[${new Date().toISOString()}] UNHANDLED ${reason instanceof Error ? (reason.stack || reason.message) : String(reason)}\n`);
  };
  process.on('unhandledRejection', onUnhandled);
  process.on('uncaughtException', onUnhandled);

  const startedAt = Date.now();
  const points = [];
  const debugger_ = wc.debugger;
  let attached = false;
  let browser = null;
  let context = null;
  let page = null;

  // info PoC 最小协议桥（PoC 版 CDPBrowserProxy 语义，正式实现由 edge/interceptor/CDPTarget 层承担）
  // info ① Electron webContents.debugger 是"直接 attach 到页面 target"的连接，根 session 就是该页面 session；
  // info    因此普通命令一律走根，无需（也无法）建立真实 child session。
  // info ② Chromium autoAttach 不会对"已 attach 的自身 target"上报 attachedToTarget，
  // info    Playwright 因而收不到任何 target，context.pages() 恒为空。
  // info    解法：拦截 Target.setAutoAttach 直接回 {}，随后合成该页面的 Target.attachedToTarget 事件；
  // info    同时用固定 PAGE_SESSION_ID 作为 Playwright 侧 child session 标识——请求剥离、响应/事件回填。
  const PAGE_SESSION_ID = 'edge-view-page';
  let injectedAttached = false;
  // info targetId 必须为字符串：Playwright 的 _crPages/_sessions 以它为 key，
  // info 且要与真实主 frame id（frameId）完全一致，否则 _sessionForFrame 找不到 session。
  // info 上次运行发现：wc.getDevToolsTargetId() 返回短串（如 "3"），而真实 CDP targetId 是 GUID
  // info （如 6BB755...），frameNavigated/getFrameTree 全是 GUID，短串 targetId 导致 frame id 不一致、
  // info Page.navigate 响应 frameId 无法匹配、goto 超时。因此先 attach 后取真实 targetId 作为合成 id。
  let targetId = String(wc.getDevToolsTargetId?.() ?? wc.id);
  let realTargetId = null;

  // info 主 frame 真实 id：从首次 Page.getFrameTree 响应捕获。
  // info Playwright 认为"主 frame 的 id == 页面 target 的 id"（真实 CDP 即如此）。
  // info Electron webContents.debugger 直接 attach 页面，frameId 与 wc.id 不同，
  // info 必须把主 frame 相关的所有 frameId 统一改写为 targetId，保持协议一致性。
  let realMainFrameId = null;
  const setRealMainFrameId = (id) => {
    if (!realMainFrameId && id) realMainFrameId = id;
  };
  // info 主 frame 当前 loader 与已创建上下文集合：用于导航时合成 lifecycleEvent / executionContextDestroyed。
  // info Electron 在 JS 触发导航时不发这两类协议事件（探针验证 lifecycle=[]），必须由代理层补齐。
  let currentMainLoaderId = null;
  const mainFrameContextIds = new Set();

  // info 递归改写 frameTree：仅主 frame 改 id（子 frame 保留原 id，各自有独立 session）
  const rewriteFrameTree = (node) => {
    if (!node || typeof node !== 'object') return;
    if (node.frame && node.frame.id === realMainFrameId) node.frame.id = targetId;
    for (const child of node.childFrames || []) rewriteFrameTree(child);
  };

  // info 统一改写主 frame 相关字段（frameId / frame.id / executionContext.auxData.frameId）
  const rewriteFrameIds = (msg) => {
    const p = msg?.params;
    if (!p || typeof p !== 'object') return msg;
    if (typeof p.frameId === 'string' && p.frameId === realMainFrameId) p.frameId = targetId;
    if (p.frame && p.frame.id === realMainFrameId) p.frame.id = targetId;
    if (p.context && p.context.auxData && typeof p.context.auxData.frameId === 'string' && p.context.auxData.frameId === realMainFrameId) {
      p.context.auxData.frameId = targetId;
    }
    return msg;
  };

  // info 出站命令 frameId 反写：把 Playwright 侧（改写后）的 targetId 还原为 Electron 真实 frame id
  const rewriteOutgoingFrameIds = (params) => {
    if (!realMainFrameId || !params || typeof params !== 'object') return params;
    if (params.frameId === targetId) params.frameId = realMainFrameId;
    return params;
  };

  const injectPageAttached = () => {
    if (injectedAttached) return;
    injectedAttached = true;
    cdpTrace('EVENT inject attachedToTarget');
    deliver({
      method: 'Target.attachedToTarget',
      params: {
        sessionId: PAGE_SESSION_ID,
        waitingForDebugger: false,
        targetInfo: {
          targetId,
          type: 'page',
          title: wc.getTitle(),
          url: wc.getURL(),
          attached: true,
          canAccessOpener: false,
          // info Playwright _onAttachedToTarget 断言 browserContextId 非空；
          // info 伪造 id 后会因查不到 context 而回落到 _defaultContext。
          browserContextId: 'default',
        },
      },
    });
  };

  // info 触发 after close 的回调由 Playwright 内部赋值（transport.onclose）
  const transport = {};
  // info 统一出口：记录 Playwright 实际收到的每条消息（响应/事件）
  const deliver = (msg) => {
    cdpTrace('DELIVER', msg);
    transport.onmessage?.(msg);
  };
  const onDebuggerMessage = (_event, method, params, sessionId) => {
    // info 记录 webview 根 session 收到的真实事件（含响应与事件）
    cdpTrace('WC_EVENT', method, sessionId ?? '', params ?? {});
    // info 将根 session 收到的事件统一路由到 PLAY 页面 session（force PAGE_SESSION_ID），
    // info 使 Playwright 的 CRPage child session 能收到 Page/Runtime 等域事件。
    void sessionId;
    const p = params ?? {};
    // info Electron webContents.debugger 在 JS 触发导航时不发 Page.lifecycleEvent 与
    // info Runtime.executionContextDestroyed，导致 Playwright 的 goto 永远等不到 commit/load、
    // info 且残留已销毁的 executionContext id。此处依据真实事件合成缺失协议事件（VS Code 代理同职责）。
    if (method === 'Page.frameNavigated') {
      const newLoader = p.frame?.loaderId;
      if (newLoader && newLoader !== currentMainLoaderId) {
        // info 先发 commit（Chromium 顺序：commit → frameNavigated），并销毁旧文档主 frame 上下文
        deliver({ method: 'Page.lifecycleEvent', params: { frameId: targetId, loaderId: newLoader, name: 'commit', timestamp: p.frame?.timestamp ?? 0 }, sessionId: PAGE_SESSION_ID });
        for (const cid of mainFrameContextIds) {
          deliver({ method: 'Runtime.executionContextDestroyed', params: { executionContextId: cid, executionContextUniqueId: '' }, sessionId: PAGE_SESSION_ID });
        }
        mainFrameContextIds.clear();
        currentMainLoaderId = newLoader;
      }
    } else if (method === 'Page.domContentEventFired' && currentMainLoaderId) {
      deliver({ method: 'Page.lifecycleEvent', params: { frameId: targetId, loaderId: currentMainLoaderId, name: 'DOMContentLoaded', timestamp: p.timestamp ?? 0 }, sessionId: PAGE_SESSION_ID });
    } else if (method === 'Page.loadEventFired' && currentMainLoaderId) {
      deliver({ method: 'Page.lifecycleEvent', params: { frameId: targetId, loaderId: currentMainLoaderId, name: 'load', timestamp: p.timestamp ?? 0 }, sessionId: PAGE_SESSION_ID });
    } else if (method === 'Runtime.executionContextCreated' && p.context?.auxData?.frameId === realMainFrameId && typeof p.context?.id === 'number') {
      mainFrameContextIds.add(p.context.id);
    }
    // info 改写主 frame 相关字段，保证与合成 targetId 一致（详见 rewriteFrameIds）
    deliver({ method, params: rewriteFrameIds(JSON.parse(JSON.stringify({ params: p }))).params, sessionId: PAGE_SESSION_ID });
  };
  const closeTransport = () => {
    if (attached) {
      try {
        debugger_.removeListener('message', onDebuggerMessage);
        debugger_.detach();
      } catch {
        // info 忽略 detach 过程中的销毁异常
      }
      attached = false;
    }
    transport.onclose?.();
  };
  transport.send = (rawMessage) => {
    // info PoC 调试：记录 Playwright 发出的请求
    cdpTrace('SEND', rawMessage);
    // info Playwright 发来的是结构化 CDP 请求（id + method + params + sessionId）
    // info 用 Promise 取回响应后，按 VS Code CDPBrowserProxy.sendMessage 的做法，
    // info 将结果以 { id, result, sessionId } 回给 Playwright，从而完成请求/响应关联
    if (!rawMessage || typeof rawMessage.id !== 'number' || typeof rawMessage.method !== 'string') {
      throw new Error(`PoC 未知 CDP transport 载荷: ${typeof rawMessage}`);
    }
    const { id, method, params, sessionId } = rawMessage;
    const respond = (payload) => {
      cdpTrace('RESP', id, method, payload);
      deliver({ id, ...payload, sessionId });
    };
    // info 本地拦截的响应必须延迟到 setImmediate 再回：
    // info Playwright 的 _CRSession.send 是先调 _rawSend（同步进入 transport.send）再注册 callback，
    // info 若同步 respond，回调尚未注册，_onMessage 会 assert(!object.id) 抛错导致整个连接失败。
    const respondAsync = (payload) => setImmediate(() => respond(payload));

    // info 拦截 autoAttach：返回空结果并注入合成 attachedToTarget，让 Playwright 感知到该页面
    if (method === 'Target.setAutoAttach') {
      respondAsync({ result: {} });
      setImmediate(injectPageAttached);
      return;
    }
    // info 已建立 child session（PAGE_SESSION_ID）后的命令：剥离伪造的 sessionId，统一走根 session
    if (method === 'Target.getTargetInfo') {
      respondAsync({ result: { targetInfo: { targetId, type: 'page', title: wc.getTitle(), url: wc.getURL(), attached: true } } });
      return;
    }
    // info 浏览器级 CDP session（context.newCDPSession）在 Electron 上无真实 browser target：
    // info 必须返回独立合成 sessionId（不能复用页面 session id！）。Playwright 的
    // info createChildSession 会把 _sessions[sessionId] 覆写为 browser 子会话；若复用了
    // info PAGE_SESSION_ID，后续页面命令响应与 Page/Runtime 事件会全部路由到错误的会话，
    // info 触发 assert(!object.id) 且 goto 永远收不到 frameNavigated（本次研判定位的根因）。
    if (method === 'Target.attachToBrowserTarget') {
      respondAsync({ result: { sessionId: 'edge-view-browser' } });
      return;
    }
    // info attachToTarget（在合成 browser session 上 attach 到页面）Electron 不支持：
    // info 返回独立合成 sessionId，避免覆盖页面 session，命令仍统一走根 session。
    if (method === 'Target.attachToTarget') {
      respondAsync({ result: { sessionId: 'edge-view-cdp' } });
      return;
    }
    if (method === 'Target.detachFromTarget') {
      respondAsync({ result: {} });
      return;
    }
    // info 出站命令 frameId 反写：Playwright 侧已是改写后的 targetId，需还原为 Electron 真实 frame id，
    // info 否则 Page.createIsolatedWorld / Page.navigate 等按 frameId 路由的命令会失败。
    const outgoingParams = rewriteOutgoingFrameIds(JSON.parse(JSON.stringify(params ?? {})));
    debugger_
      .sendCommand(method, outgoingParams, undefined)
      .then((result) => {
        // info 捕获主 frame 真实 id，并把 getFrameTree 返回的主 frame id 改写为 targetId，
        // info 保证 Playwright 的 _sessionForFrame 能命中主 frame session（详见 rewriteFrameTree）
        if (method === 'Page.getFrameTree') {
          setRealMainFrameId(result?.frameTree?.frame?.id);
          rewriteFrameTree(result.frameTree);
        }
        // info Page.navigate 响应中的 frameId 必须与 Playwright 主 frame id 一致，
        // info 否则 goto 的导航跟踪无法关联（上次运行超时的根因之一）
        if (method === 'Page.navigate' && result?.frameId) {
          result = { ...result, frameId: targetId };
        }
        respond({ result });
      })
      .catch((error) => {
        cdpTrace('SEND_ERR', id, method, error?.message ?? String(error));
        respond({ error: { code: -32000, message: error?.message ?? String(error) } });
      });
  };
  transport.close = closeTransport;

  // info ① attach webContents.debugger（协议版本 1.3）
  try {
    if (debugger_.isAttached()) {
      // info 已被占用（如 DevTools 打开）：先让渡重连
      debugger_.detach();
    }
    debugger_.on('message', onDebuggerMessage);
    debugger_.attach('1.3');
    attached = true;
    // info 取真实 CDP targetId（GUID）作为合成 targetId，与主 frame id 保持一致
    try {
      const info = await debugger_.sendCommand('Target.getTargetInfo');
      realTargetId = info?.targetInfo?.targetId ?? null;
      if (realTargetId) targetId = realTargetId;
      cdpTrace('realTargetId resolved', targetId);
    } catch {
      // info 取不到真实 targetId 时回退到短串（不阻塞后续流程）
    }
    recordPoint(points, 'attach-1.3', true, `targetId=${targetId}`);
  } catch (err) {
    recordPoint(points, 'attach-1.3', false, `webContents.debugger.attach 失败: ${err?.message}`);
    return { points, conclusion: 'FAIL: debugger attach', durationMs: Date.now() - startedAt };
  }

  // info 连接 Playwright（走自有 transport，无需下载浏览器二进制；缩短超时便于快速迭代）
  try {
    browser = await chromium.connectOverCDP(transport, { timeout: 12000 });
  } catch (err) {
    recordPoint(points, 'connect', false, `chromium.connectOverCDP 失败: ${err?.message}`);
    closeTransport();
    return { points, conclusion: 'FAIL: connectOverCDP', durationMs: Date.now() - startedAt };
  }

  try {
    // info 等待首个 page 出现
    page = await waitForFirstPage(browser);
    if (!page) {
      recordPoint(points, 'page-match', false, 'connectOverCDP 后 context.pages() 一直为空');
      return { points, conclusion: 'FAIL: no page', durationMs: Date.now() - startedAt };
    }
    context = page.context();

    // info ② 验证拿到 Page 且 targetId 匹配 webview
    let pageTargetId = null;
    let targetInfoError = null;
    try {
      const session = await context.newCDPSession(page);
      const { targetInfo } = await session.send('Target.getTargetInfo');
      pageTargetId = targetInfo?.targetId ?? null;
    } catch (err) {
      targetInfoError = err?.message ?? String(err);
    }
    const expectedTargetId = targetId;
    const urlNotBlank = page.url() !== 'about:blank';
    recordPoint(
      points,
      'page-match',
      pageTargetId !== null && expectedTargetId !== null && pageTargetId === expectedTargetId && urlNotBlank,
      `pages=${browser.contexts()[0]?.pages().length ?? 0} targetId=${pageTargetId} expected=${expectedTargetId} url=${page.url()}${targetInfoError ? ` err=${targetInfoError}` : ''}`,
    );

    // info 导航到中文页面，为后续操作与快照准备稳定环境
    recordPoint(
      points,
      'navigate',
      await page
        .goto('https://www.baidu.com', { waitUntil: 'domcontentloaded', timeout: 20000 })
        .then(() => page.url().includes('baidu.com'))
        .catch((err) => {
          log('navigate', 'goto 失败', err?.message);
          return false;
        }),
      `finalUrl=${page.url()}`,
    );

    // info ③ ariaSnapshot({ mode: 'ai' }) 输出 AI 快照
    let aiSnapshot = '';
    try {
      aiSnapshot = await page.ariaSnapshot({ mode: 'ai' });
    } catch (err) {
      log('aria-ai', 'ariaSnapshot(mode:ai) 抛错', err?.message);
    }
    recordPoint(
      points,
      'aria-ai-snapshot',
      typeof aiSnapshot === 'string' && aiSnapshot.length > 0 && aiSnapshot.includes('[ref='),
      `bytes=${String(aiSnapshot).length} 首段=${String(aiSnapshot).slice(0, 120).replace(/\n/g, ' ')}`,
    );

    // info [DIAG] 可见性诊断：定位 fill 行动性检查 missingState=visible 的根因
    try {
      const diag = await page.evaluate(() => {
        // info 枚举全部输入框：找出实际可见、可交互的搜索框（baidu 存在 display:none 的 virtual-form 虚拟输入框）
        const inputs = Array.from(document.querySelectorAll('input'))
          .map((el, i) => {
            const r = el.getBoundingClientRect();
            return {
              i,
              id: el.id || '',
              name: el.name || '',
              type: el.type || '',
              display: getComputedStyle(el).display,
              vis: getComputedStyle(el).visibility,
              rect: [Math.round(r.width), Math.round(r.height)],
              onscreen: r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth,
            };
          })
          .filter((x) => x.type === 'text' || x.name === 'wd' || x.id === 'kw');
        const el = document.querySelector('#kw');
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        const chain = [];
        let cur = el;
        let depth = 0;
        while (cur && depth < 12) {
          const cs2 = getComputedStyle(cur);
          const rr = cur.getBoundingClientRect();
          chain.push({
            tag: cur.tagName.toLowerCase(),
            id: cur.id || '',
            cls: (cur.className && String(cur.className).slice(0, 30)) || '',
            display: cs2.display,
            vis: cs2.visibility,
            rect: [Math.round(rr.width), Math.round(rr.height)],
          });
          cur = cur.parentElement;
          depth++;
        }
        return {
          found: true,
          inputs,
          chain,
          rect: { w: r.width, h: r.height },
          display: cs.display,
          innerWH: [window.innerWidth, window.innerHeight],
        };
      });
      log('diag-visible', JSON.stringify(diag));
      cdpTrace('DIAG_VISIBLE', diag);
    } catch (err) {
      log('diag-visible', '诊断失败', err?.message);
    }

    // info ⑤ console / pageerror 事件可接收
    const consoleProbe = await new Promise((resolve) => {
      let received = false;
      const handler = (msg) => {
        if (msg.text().includes('poc-console-probe')) {
          received = true;
        }
      };
      page.on('console', handler);
      page
        .evaluate(() => console.log('poc-console-probe', 123))
        .catch(() => { /* ignore */ })
        .finally(() => {
          setTimeout(() => {
            page.off('console', handler);
            resolve(received);
          }, 500);
        });
    });
    const errorProbe = await new Promise((resolve) => {
      let received = false;
      const handler = (err) => {
        if (String(err?.message ?? err).includes('poc-error-probe')) {
          received = true;
        }
      };
      page.on('pageerror', handler);
      page
        .evaluate(() => {
          const el = document.createElement('div');
          el.onclick = () => {
            throw new Error('poc-error-probe');
          };
          document.body.appendChild(el);
          el.click();
        })
        .catch(() => { /* ignore */ })
        .finally(() => {
          setTimeout(() => {
            page.off('pageerror', handler);
            resolve(received);
          }, 500);
        });
    });
    recordPoint(points, 'page-events', consoleProbe && errorProbe, `console=${consoleProbe} pageerror=${errorProbe}`);

    // info ⑥ CDP CSS.getMatchedStylesForNode 返回数据
    let cssCfg = null;
    try {
      const session = await context.newCDPSession(page);
      await session.send('DOM.enable');
      await session.send('CSS.enable');
      const doc = await session.send('DOM.getDocument');
      const query = await session.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#kw' });
      const styles = await session.send('CSS.getMatchedStylesForNode', { nodeId: query.nodeId });
      const matched = styles?.matchedCSSRules ?? [];
      cssCfg = { matchedCount: Array.isArray(matched) ? matched.length : -1 };
      // info 还原根会话域状态并释放 CDP 会话：排除「泄漏的 DOM/CSS 域会话干扰后续 fill」这一变量
      await session.send('DOM.disable').catch(() => { /* ignore */ });
      await session.send('CSS.disable').catch(() => { /* ignore */ });
      await session.detach().catch(() => { /* ignore */ });
    } catch (err) {
      log('css', 'CSS.getMatchedStylesForNode 失败', err?.message);
    }
    recordPoint(
      points,
      'css-matched-styles',
      cssCfg !== null && cssCfg.matchedCount > 0,
      cssCfg ? `matchedCSSRules=${cssCfg.matchedCount}` : 'CSS 域不可用',
    );

    // info ③b 真实模型页输入判定（决定性）：百度是真实模型操作页。#kw 位于 display:none 的
    // info    virtual-form 内，先 JS 强制显示表单再 Playwright fill——验证「首次真实页导航后
    // info    键盘输入链路」是否可用，与后续 http→data 场景（locator-interact）对照，
    // info    定位键盘输入失效是否仅限跨 scheme 导航（真实使用为 http→http，不受影响则 PoC 成立）。
    let baiduRealVal = null;
    let baiduRealErr = '';
    try {
      await page.evaluate(() => {
        const form = document.getElementById('form');
        if (form) {
          form.style.display = 'block';
          form.style.visibility = 'visible';
        }
        const kw = document.getElementById('kw');
        if (kw) {
          kw.style.display = 'block';
          kw.style.visibility = 'visible';
        }
      });
      await page.waitForTimeout(300);
      // info 同 locator-interact：先真实点击 #kw（已 JS 强制显示），建立输入路由后再 fill，
      // info 验证方向A在真实 http 页对首条输入同样生效。
      await page.locator('#kw').click().catch(async () => {
        // info 若 display 强制后仍被判定不可见（百度虚拟表单结构复杂），回退用鼠标坐标点击
        const box = await page.locator('#kw').boundingBox().catch(() => null);
        if (box) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2).catch(() => { /* ignore */ });
      });
      await page.waitForTimeout(120);
      await page.fill('#kw', 'baidu-real');
      baiduRealVal = await page.evaluate(() => (document.querySelector('#kw') ? document.querySelector('#kw').value : 'NO-KW'));
    } catch (err) {
      baiduRealErr = err?.message ?? String(err);
      log('real-baidu', '真实页 fill 失败', baiduRealErr);
    }
    recordPoint(
      points,
      'real-baidu-fill',
      baiduRealVal === 'baidu-real',
      `fill#kw→'${String(baiduRealVal)}'${baiduRealErr ? ` err=${baiduRealErr.slice(0, 120)}` : ''}`,
    );

    // info ④ locator 元素操作（受控页）：百度首页 #kw 位于 display:none 的 virtual-form 内，
    // info    Playwright 行动性检查判定不可见（页面 DOM 特性，非传输层缺陷）。此处导航到本地
    // info    data URL 的可见表单页，将传输层 Input 域（键盘输入 + 鼠标点击）与页面 DOM 隔离，
    // info    决定性验证 fill/click 链路是否真实可用。
    let fillOk = false;
    let clickOk = false;
    let verifyOk = false;
    let interactDetail = '';
    // info 受控表单页（可被后续多个测试复用，需提升到 try 外层避免作用域隔离 bug）
    const formHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="margin:0;font-family:sans-serif;padding:20px">
<input id="q" style="width:320px;height:32px;font-size:16px;display:block;margin-bottom:12px">
<button id="go" style="width:120px;height:32px;font-size:16px">Go</button>
<div id="out"></div>
<script>
  document.getElementById('go').addEventListener('click', function () {
    document.getElementById('out').textContent = 'searched:' + document.getElementById('q').value;
  });
</script></body></html>`;
    try {
      await page.goto('data:text/html;charset=utf-8,' + encodeURIComponent(formHtml), { waitUntil: 'load', timeout: 15000 });
      // info nav-then-wait-fill 实证：等待 500ms 后 fill 成功、400ms 失败 → 管线约 500ms 就绪。
      // info 缓解策略（Task 4 正式实现采用）：导航完成后等待 ≥500ms 再执行首次输入。
      await page.waitForTimeout(600);
      // info [方向A] 首条输入路由预热：导航 commit 后 Electron 根 session 的 Input 目标帧未就位，
      // info 先发一次真实鼠标点击 #q（PoC 已证 click 可靠）建立 CDP 输入路由，再 fill 判定是否消除丢字。
      await page.locator('#q').click();
      await page.waitForTimeout(120);
      await page.fill('#q', 'yuna poc');
      // info 值提交时间线诊断：fill 后每 150ms 轮询 value（最长 4.5s），定位首次导航后
      // info 输入管线真实的就绪窗口；双通道读数（evaluate 默认world / locator 句柄路径）排除 context 错位。
      const commitTimeline = [];
      let committedVal = 'NO-READ';
      for (let i = 0; i < 30; i++) {
        const viaEval = await page.evaluate(() => (document.querySelector('#q') ? document.querySelector('#q').value : 'NO-Q'));
        let viaLoc = 'ERR';
        try {
          viaLoc = await page.locator('#q').inputValue();
        } catch {
          // info inputValue 读取失败时记录占位
        }
        const docUrl = await page.evaluate(() => String(document.URL).slice(0, 26));
        commitTimeline.push(`${i}:ev=${viaEval}/loc=${viaLoc}/${docUrl.replace(/^data:text\/html;charset=utf-8,/, 'data:')}`);
        if (viaEval === 'yuna poc' || viaLoc === 'yuna poc') {
          committedVal = viaEval === 'yuna poc' ? viaEval : viaLoc;
          break;
        }
        await page.waitForTimeout(150);
      }
      // info 若长时间仍未提交，重试 fill 并继续轮询（最长 3s）：判定「冷启动后 insertText 延迟提交」
      // info 与「真死（insertText 永久丢弃）」二选一——单次读会漏掉延迟提交，造成误判。
      if (committedVal !== 'yuna poc') {
        await page.fill('#q', 'yuna poc');
        for (let i = 0; i < 20 && committedVal !== 'yuna poc'; i++) {
          const retryEval = await page.evaluate(() => (document.querySelector('#q') ? document.querySelector('#q').value : 'NO-Q'));
          let retryLoc = 'ERR';
          try {
            retryLoc = await page.locator('#q').inputValue();
          } catch {
            // info 读取失败记录占位
          }
          commitTimeline.push(`retry${i}:ev=${retryEval}/loc=${retryLoc}`);
          if (retryEval === 'yuna poc' || retryLoc === 'yuna poc') {
            committedVal = retryEval === 'yuna poc' ? retryEval : retryLoc;
          }
          await page.waitForTimeout(150);
        }
      }
      // info 若 retry 轮询仍空，追加 keyboard.type 诊断：区分「Input.insertText 路径整体失效」
      // info 与「仅 fill 内部注入 insertText 的时序失败」（dispatchKeyEvent+insertText 组合是否可用）
      if (committedVal !== 'yuna poc') {
        try {
          await page.evaluate(() => {
            const el = document.querySelector('#q');
            if (el) {
              el.value = '';
              el.focus();
            }
          });
          await page.keyboard.type('KB-TYPE', { delay: 15 });
          const kv = await page.evaluate(() => (document.querySelector('#q') ? document.querySelector('#q').value : 'NO-Q'));
          const kbWorks = kv === 'KB-TYPE';
          commitTimeline.push(`kbTypeDiag=${kbWorks ? 'WORKS' : `EMPTY(kv=${kv})`}`);
          if (kbWorks) committedVal = kv;
        } catch (err) {
          commitTimeline.push(`kbTypeDiag=ERR:${String(err?.message ?? err).slice(0, 80)}`);
        }
      }
      fillOk = true;
      // info 值丢失点定位：fill 后读 activeElement + value，区分「focus 未生效 / insertText 丢失」
      const stateAfterFill = await page.evaluate(() => ({
        active: document.activeElement ? document.activeElement.id : null,
        val: document.querySelector('#q') ? document.querySelector('#q').value : 'NO-Q',
      }));
      await page.waitForTimeout(300);
      await page.click('#go');
      clickOk = true;
      const out = await page.textContent('#out');
      verifyOk = out === 'searched:yuna poc';
      interactDetail = `active=${String(stateAfterFill.active)} valAfterFill='${String(stateAfterFill.val)}' out=${String(out)} timeline=[${commitTimeline.join(',')}]`;
    } catch (err) {
      log('interact', '受控页 locator 操作失败', err?.message);
    }
    recordPoint(points, 'locator-interact', fillOk && clickOk && verifyOk, `fill=#q:${fillOk} click=#go:${clickOk} verify=${verifyOk} ${interactDetail}`);

    // info ④e 导航后等待再输入：验证「首次 insertText 丢弃」可通过等待规避（Task 4 缓解方案证据）
    let waitFillVal = null;
    let waitFillErr = '';
    try {
      const formHtml2 = formHtml.replace('searched:', 'searched2:');
      await page.goto('data:text/html;charset=utf-8,' + encodeURIComponent(formHtml2), { waitUntil: 'load', timeout: 15000 });
      await page.waitForTimeout(500);
      await page.fill('#q', 'wait-works');
      waitFillVal = await page.evaluate(() => (document.querySelector('#q') ? document.querySelector('#q').value : 'NO-Q'));
    } catch (err) {
      waitFillErr = err?.message ?? String(err);
      log('nav-wait-fill', '导航等待后 fill 失败', waitFillErr);
    }
    recordPoint(points, 'nav-then-wait-fill', waitFillVal === 'wait-works', `value='${String(waitFillVal)}'${waitFillErr ? ` err=${waitFillErr.slice(0, 160)}` : ''}`);

    // info ④b 键盘输入判定（决定性）：fill 值未写入的根因二选一——
    // info    ① Playwright fill 的注入式 focus 未生效 → insertText 落到无焦点元素；
    // info    ② Electron 不接受 Input.insertText（值写入链路真实不可用）。
    // info    此处用已证明可用的 page.evaluate 通道确认 activeElement，再发 keyboard.insertText，
    // info    排除 focus 干扰，单测 insertText 在传输层是否真实生效。
    let kbFocusId = null;
    let kbValue = null;
    let jsSetValue = null;
    try {
      kbFocusId = await page.evaluate(() => {
        const el = document.querySelector('#q');
        if (!el) return 'NO-Q';
        // info 先清空残留值（上一测试 fill 写入的 wait-works），保证 insertText 断言隔离
        el.value = '';
        el.focus();
        return document.activeElement ? document.activeElement.id : 'NO-ACTIVE';
      });
      await page.keyboard.insertText('KB-INS');
      await page.waitForTimeout(300);
      kbValue = await page.evaluate(() => (document.querySelector('#q') ? document.querySelector('#q').value : 'NO-Q'));
      // info JS 设值兜底路径：验证 Runtime.evaluate 直接写 value 在真实 DOM 生效（transport 可行性兜底）
      jsSetValue = await page.evaluate(() => {
        const el = document.querySelector('#q');
        if (!el) return 'NO-Q';
        el.value = 'JS-OK';
        el.dispatchEvent(new Event('input', { bubbles: true }));
        return el.value;
      });
    } catch (err) {
      log('keyboard', 'keyboard.insertText 探针失败', err?.message);
    }
    recordPoint(
      points,
      'keyboard-insert',
      kbFocusId === 'q' && kbValue === 'KB-INS',
      `focus=${String(kbFocusId)} insertText→value='${String(kbValue)}'`,
    );
    recordPoint(points, 'js-set-value', jsSetValue === 'JS-OK', `jsSet→value='${String(jsSetValue)}'`);

    // info ④c fill 注入 focus 有效性判定：fill 后立即读 activeElement + value，
    // info    区分「注入 focus 未生效（active≠q）」与「focus/insertText 时序竞态（active=q 但 val 空）」。
    let afterFill = null;
    try {
      await page.fill('#q', 'FILL-CHECK');
      afterFill = await page.evaluate(() => ({
        active: document.activeElement ? document.activeElement.id : null,
        val: document.querySelector('#q') ? document.querySelector('#q').value : 'NO-Q',
      }));
    } catch (err) {
      log('fill-focus', 'fill 后读状态失败', err?.message);
    }
    recordPoint(
      points,
      'fill-focus-state',
      Boolean(afterFill) && afterFill.active === 'q' && afterFill.val === 'FILL-CHECK',
      `active=${String(afterFill && afterFill.active)} val='${String(afterFill && afterFill.val)}'`,
    );

    // info ④d keyboard.type 逐键输入判定（工具层真实输入链路：dispatchKeyEvent + insertText 组合）
    let typedVal = null;
    try {
      await page.evaluate(() => {
        const el = document.querySelector('#q');
        if (el) {
          // info 先清空残留值（上一测试 fill 写入的 FILL-CHECK），避免期望值失配（测试隔离 bug）
          el.value = '';
          el.focus();
        }
      });
      await page.keyboard.type('TYPE-KEYS', { delay: 10 });
      typedVal = await page.evaluate(() => (document.querySelector('#q') ? document.querySelector('#q').value : 'NO-Q'));
    } catch (err) {
      log('type', 'keyboard.type 失败', err?.message);
    }
    recordPoint(points, 'keyboard-type', typedVal === 'TYPE-KEYS', `typed→value='${String(typedVal)}'`);


    const allPass = points.every((p) => p.pass);
    const conclusion = allPass ? 'PASS: 五点可行性全部通过，PoC 成立' : 'PARTIAL: 存在失败点，需人工研判';
    log('conclusion', conclusion);
    return { points, conclusion, durationMs: Date.now() - startedAt };
  } catch (err) {
    recordPoint(points, 'unexpected', false, `PoC 执行异常: ${err?.message}`);
    return { points, conclusion: 'FAIL: unexpected', durationMs: Date.now() - startedAt };
  } finally {
    // info 释放连接与 debugger，并清理全局错误 hook
    if (browser) {
      try {
        await browser.close();
      } catch {
        // ignore
      }
    }
    closeTransport();
    process.removeListener('unhandledRejection', onUnhandled);
    process.removeListener('uncaughtException', onUnhandled);
  }
}

// info 直接以脚本方式执行时（node scripts/pocCdpTransport.mjs），从全局获取 webContents 兜底占位
const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  log('direct', '直接脚本模式不执行，需由主进程触发并传入 Edge webview 的 webContents');
}

/**
 * 原始 debugger 能力探针：不经 Playwright，直接探测 Electron webContents.debugger 对
 * Target.* / Page.* 域的真实支持度，为 PoC 传输层与正式实现（Task 4-8）提供架构证据。
 * @param {import('electron').WebContents} wc Edge 页面的真实 webContents
 * @returns {Promise<Array<{ name: string; detail: string }>>}
 */
export async function runRawDebuggerProbe(wc) {
  const probeLog = [];
  const debugger_ = wc.debugger;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const record = (name, detail) => {
    probeLog.push({ name, detail });
    cdpTrace('PROBE', name, detail);
    log('probe', name, detail);
  };

  // info 监听真实事件，观察 setAutoAttach 是否会自发 attachedToTarget，以及 frame id 是否稳定
  const realEvents = [];
  const onMsg = (_event, method, params, sessionId) => {
    realEvents.push({ method, sessionId: sessionId ?? '', params });
    cdpTrace('PROBE_EVENT', method, sessionId ?? '', params ?? {});
  };
  debugger_.on('message', onMsg);
  if (debugger_.isAttached()) debugger_.detach();
  debugger_.attach('1.3');
  record('attach', 'webContents.debugger.attach(1.3) OK');

  // info ① 根 target 信息与已知 target 列表
  try {
    const info = await debugger_.sendCommand('Target.getTargetInfo');
    record('getTargetInfo', JSON.stringify(info.targetInfo ?? info).slice(0, 320));
  } catch (e) {
    record('getTargetInfo', `FAIL ${e?.message ?? String(e)}`);
  }
  try {
    const r = await debugger_.sendCommand('Target.getTargets');
    record('getTargets', JSON.stringify(r.targetInfos ?? r).slice(0, 400));
  } catch (e) {
    record('getTargets', `FAIL ${e?.message ?? String(e)}`);
  }

  // info ② 自 attach（flatten:true）——VS Code BrowserViewDebugger.attachToTarget 依赖此能力
  const selfId = wc.getDevToolsTargetId?.() ?? wc.id;
  try {
    const r = await debugger_.sendCommand('Target.attachToTarget', { targetId: selfId, flatten: true });
    record('attachToTarget-self', `OK sessionId=${r?.sessionId ?? '(none)'}`);
  } catch (e) {
    record('attachToTarget-self', `FAIL ${e?.message ?? String(e)}`);
  }

  // info ③ setAutoAttach：观察是否产生真实 attachedToTarget 事件
  try {
    await debugger_.sendCommand('Target.setAutoAttach', { autoAttach: true, flatten: true, waitForDebuggerOnStart: false });
    await sleep(1500);
    const att = realEvents.filter((x) => x.method === 'Target.attachedToTarget');
    record('setAutoAttach', `OK events=${att.length} ${JSON.stringify(att.map((a) => a.params?.targetInfo)).slice(0, 320)}`);
  } catch (e) {
    record('setAutoAttach', `FAIL ${e?.message ?? String(e)}`);
  }

  // info ④ frame id 基线：getFrameTree 返回的主 frame id
  try {
    await debugger_.sendCommand('Page.enable');
    const tree = await debugger_.sendCommand('Page.getFrameTree');
    const f = tree?.frameTree?.frame;
    record('getFrameTree', `frameId=${f?.id} url=${f?.url} loaderId=${f?.loaderId}`);
  } catch (e) {
    record('getFrameTree', `FAIL ${e?.message ?? String(e)}`);
  }

  // info ⑤ 同 URL 导航：观察 frameNavigated 的 frame id 是否变化（当前 PoC 的 goto 卡点）
  const before = realEvents.length;
  try {
    const nav = await debugger_.sendCommand('Page.navigate', { url: 'https://www.baidu.com/' });
    await sleep(2000);
    const navFrameIds = realEvents
      .slice(before)
      .filter((x) => x.method === 'Page.frameNavigated')
      .map((x) => x.params?.frame?.id);
    const lifecycle = realEvents
      .slice(before)
      .filter((x) => x.method === 'Page.lifecycleEvent')
      .map((x) => `${x.params?.name}:${x.params?.frameId}`);
    record('navigate-same-url', `resp=${JSON.stringify(nav).slice(0, 160)} frameNavigated=[${navFrameIds.join(',')}] lifecycle=[${lifecycle.join(',')}]`);
  } catch (e) {
    record('navigate-same-url', `FAIL ${e?.message ?? String(e)}`);
  }

  debugger_.removeListener('message', onMsg);
  try {
    debugger_.detach();
  } catch {
    // info 忽略 detach 过程中的销毁异常
  }
  return probeLog;
}

/**
 * Input 域原始能力探针：不经 Playwright，直接验证 Electron webContents.debugger 对
 * Input.insertText / Input.dispatchKeyEvent 的真实支持度（研判 locator-interact 值未写入根因）。
 * 结论判据：受控页上先 JS focus 再发 Input 命令，随后读回 input.value。
 * @param {import('electron').WebContents} wc Edge 页面的真实 webContents
 * @returns {Promise<Array<{ name: string; pass: boolean; detail: string }>>}
 */
export async function runInputDomainProbe(wc) {
  const debugger_ = wc.debugger;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const points = [];
  const record = (name, pass, detail) => {
    points.push({ name, pass: Boolean(pass), detail });
    cdpTrace('INPUT_PROBE', name, String(pass), detail);
    log('input-probe', name, String(pass), detail);
  };

  const formHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="margin:0;padding:20px">
<input id="q" style="width:320px;height:32px;font-size:16px;display:block">
<button id="go">Go</button>
<div id="out"></div></body></html>`;

  // info 监听并收集 executionContextCreated，导航后须用新 context 的 id 显式执行 evaluate，
  // info 否则 Electron 默认落到旧文档过期 context，探针结果被污染（js-set-value 也假失败的根因）。
  const contexts = [];
  let mainFrameId = null;
  const onMsg = (_event, method, params) => {
    if (method === 'Runtime.executionContextCreated') {
      contexts.push({ id: params?.context?.id, frameId: params?.context?.auxData?.frameId, url: params?.context?.auxData?.url ?? params?.context?.origin ?? '' });
    } else if (method === 'Page.frameNavigated' && params?.frame?.parentId === undefined) {
      mainFrameId = params?.frame?.id;
    }
  };
  debugger_.on('message', onMsg);

  const evalInContext = async (expression) => {
    // info Electron 复用 context id，数组顺序不代表新旧；按 id 降序取最新（id 越大越新）
    const c = [...contexts].filter((x) => x.frameId === mainFrameId).sort((a, b) => b.id - a.id)[0];
    if (!c) {
      const r = await debugger_.sendCommand('Runtime.evaluate', { expression, returnByValue: true });
      return r?.result?.result?.value;
    }
    const r = await debugger_.sendCommand('Runtime.evaluate', { expression, returnByValue: true, contextId: c.id });
    return r?.result?.result?.value;
  };

  if (debugger_.isAttached()) debugger_.detach();
  debugger_.attach('1.3');
  try {
    await debugger_.sendCommand('Page.enable');
    await debugger_.sendCommand('Runtime.enable');
    const tree = await debugger_.sendCommand('Page.getFrameTree');
    mainFrameId = tree?.frameTree?.frame?.id;
    await debugger_.sendCommand('Page.navigate', { url: 'data:text/html;charset=utf-8,' + encodeURIComponent(formHtml) });
    // info 等待导航后的新 context 出现（Electron 会发 executionContextCreated，只是过期 context 未被销毁）
    const deadline = Date.now() + 6000;
    while (Date.now() < deadline) {
      const c = contexts.filter((x) => x.frameId === mainFrameId);
      if (c.length >= 1 && (c.some((x) => x.url.includes('data:') || x.url.includes('about:blank')))) break;
      await sleep(120);
    }

    const ctxInfo = contexts.filter((x) => x.frameId === mainFrameId).map((x) => `${x.id}@${x.url}`).join(',');
    record('context-track', contexts.length > 0, `contexts=${contexts.length} main=[${ctxInfo}] frameId=${mainFrameId}`);

    // info ① JS focus 到 #q，确认 activeElement（须在正确 context 上执行）
    let focused = false;
    try {
      const v = await evalInContext(`(() => { const el = document.getElementById('q'); if (!el) return 'NO-Q'; el.focus(); return document.activeElement ? document.activeElement.id : 'NO-ACTIVE'; })()`);
      focused = v === 'q';
      record('focus-active', focused, `activeElement='${String(v)}'`);
    } catch (e) {
      record('focus-active', false, `FAIL ${e?.message ?? String(e)}`);
    }

    // info ② Input.insertText：验证文本插入是否真实生效
    let insertOk = false;
    try {
      await debugger_.sendCommand('Input.insertText', { text: 'PROBE-INS' });
      await sleep(300);
      const v = await evalInContext(`document.getElementById('q') ? document.getElementById('q').value : 'NO-Q'`);
      insertOk = v === 'PROBE-INS';
      record('insertText', insertOk, `value='${String(v)}'`);
    } catch (e) {
      record('insertText', false, `FAIL ${e?.message ?? String(e)}`);
    }

    // info ③ Input.dispatchKeyEvent（keyDown+char+keyUp）：验证逐键输入链路
    let keyOk = false;
    try {
      await debugger_.sendCommand('Input.dispatchKeyEvent', { type: 'keyDown', key: 'K', code: 'KeyK', windowsVirtualKeyCode: 75, nativeVirtualKeyCode: 75, text: 'K', unmodifiedText: 'K', modifiers: 0 });
      await debugger_.sendCommand('Input.dispatchKeyEvent', { type: 'keyUp', key: 'K', code: 'KeyK', windowsVirtualKeyCode: 75, nativeVirtualKeyCode: 75, modifiers: 0 });
      await sleep(300);
      const v = await evalInContext(`document.getElementById('q') ? document.getElementById('q').value : 'NO-Q'`);
      keyOk = typeof v === 'string' && v.includes('K');
      record('dispatchKeyEvent', keyOk, `value='${String(v)}'`);
    } catch (e) {
      record('dispatchKeyEvent', false, `FAIL ${e?.message ?? String(e)}`);
    }

    // info ④ Runtime.evaluate 直接设值（JS 兜底路径）：验证 JS 设值在真实 DOM 生效
    let jsOk = false;
    try {
      await evalInContext(`(() => { const el = document.getElementById('q'); if (!el) return 'NO-Q'; el.value = 'JS-VAL'; el.dispatchEvent(new Event('input', { bubbles: true })); return el.value; })()`);
      const v = await evalInContext(`document.getElementById('q') ? document.getElementById('q').value : 'NO-Q'`);
      jsOk = v === 'JS-VAL';
      record('js-set-value', jsOk, `value='${String(v)}'`);
    } catch (e) {
      record('js-set-value', false, `FAIL ${e?.message ?? String(e)}`);
    }
  } catch (e) {
    record('unexpected', false, `FAIL ${e?.message ?? String(e)}`);
  } finally {
    debugger_.removeListener('message', onMsg);
    try {
      debugger_.detach();
    } catch {
      // info 忽略 detach 过程中的销毁异常
    }
  }
  return points;
}

/**
 * 将 PoC 报告写入 scripts 目录（供 Task 汇报参考）。
 * @param {unknown} report
 */
export function writePocReport(report) {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  const file = path.join(dir, 'poc-report.md');
  const text = `# PoC CDP transport 可行性验证报告（临时产物）\n\n- 时间: ${new Date().toISOString()}\n- 结论: ${String(report.conclusion)}\n- 耗时: ${String(report.durationMs)}ms\n\n## 验证点明细\n\n\`\`\`json\n${JSON.stringify(report.points, null, 2)}\n\`\`\`\n`;
  // eslint-disable-next-line no-undef
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
  log('report', `已写入 ${file}`);
}