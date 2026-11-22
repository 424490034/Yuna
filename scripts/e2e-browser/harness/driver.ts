// info CDP 驱动器：连接 Electron 调试端口，定位（必要时打开）Edge 浏览器窗口并确保存在已注册视图
import { chromium, type Page } from 'playwright-core';

// info 渲染进程 window.electron 的最小类型面（仅声明 E2E 用到的能力）
interface ElectronBridge {
  edge?: { openWindow?: () => Promise<void> };
}

export class AppDriver {
  private browser: import('playwright-core').Browser | null = null;
  private edgePage: Page | null = null;
  // info 最近一次引导发送命中的 yuna 线程 id（openAiDrawer 时读取）
  private lastProbeYunaThreadId = '';

  // info 遍历所有 context 的页面（新窗口可能落在任一 context）
  private collectPages(): Page[] {
    return this.browser
      ? this.browser.contexts().flatMap((c) => c.pages())
      : [];
  }

  // info 按 URL 特征识别 Edge 浏览器窗口（dev 态为 index.html?hashRouter=edgeBrowserRoute）
  private isEdgeUrl(url: string): boolean {
    return (
      url.includes('hashRouter=edgeBrowserRoute') ||
      /edgewindow|edge-browse/i.test(url)
    );
  }

  // info 按 URL 特征找出全部 Edge 窗口页（按创建顺序，越靠后越新）
  private findEdgePages(): Page[] {
    return this.collectPages().filter((p) => this.isEdgeUrl(p.url()));
  }

  // info 对本连接的全部页面挂 no-op dialog 监听
  // info Playwright 对没有 dialog 监听器的 CDP 连接会自动 dismiss 对话框，
  // info 这会与应用内 edgePlaywrightService 的连接竞速，抢先把对话框 dismiss
  // info （现象：page_handle_dialog 返回成功但页面回显 DISMISSED），必须禁用
  // info 关键：对话框发生在 webview guest target 上（独立 CDP target → 独立 page 对象），
  // info 必须对所有 page 挂监听，仅挂 Edge 宿主窗口页无效
  // info 注意：Edge 宿主窗口是现有 context 中的新 page，不触发 browser 的 context 事件；
  // info webview guest 同理，因此除 context.on('page') 外还需轮询补挂（WeakSet 防重复）
  private readonly dialogHookedPages = new WeakSet<Page>();

  // info 为单个页面挂 no-op dialog 监听（幂等）
  private hookDialog(page: Page): void {
    if (this.dialogHookedPages.has(page)) {
      return;
    }
    this.dialogHookedPages.add(page);
    page.on('dialog', () => {
      /* no-op：仅注册监听以禁用本连接的 Playwright 自动 dismiss */
    });
  }

  // info 对当前全部 context 的全部 page 补挂 dialog 监听
  private suppressAutoDialogDismiss(): void {
    if (!this.browser) {
      return;
    }
    for (const context of this.browser.contexts()) {
      for (const p of context.pages()) {
        this.hookDialog(p);
      }
    }
  }

  // info 公开补挂入口：供编排层在关键节点（用例执行前）显式调用
  rehookDialogSuppression(): void {
    this.suppressAutoDialogDismiss();
  }

  // info 订阅全部 context 的新 page 事件：webview guest / 新窗口出现时立即补挂，
  // info 消除轮询间隔内对话框抢先被本连接自动 dismiss 的窗口期
  private subscribeContextPages(): void {
    if (!this.browser) {
      return;
    }
    for (const context of this.browser.contexts()) {
      context.on('page', (p) => this.hookDialog(p));
    }
  }

  // info 取最新一个 Edge 窗口页（旧运行遗留的僵尸窗口排在前面，跳过）
  private findEdgePage(): Page | null {
    const pages = this.findEdgePages();
    return pages.length > 0 ? pages[pages.length - 1] : null;
  }

  // info 渲染进程 console 缓冲（openAiDrawer 期间捕获，定位引导执行真相）
  private rendererLogs: string[] = [];
  // info 已挂 console 监听的页面（WeakSet 防重复）
  private readonly consoleHookedPages = new WeakSet<Page>();

  // info 连接 Electron 并定位 Edge 浏览器窗口页；窗口未开时通过主窗口桥接 API 打开
  async connect(cdpPort: number): Promise<void> {
    const browser = await chromium.connectOverCDP(
      `http://127.0.0.1:${cdpPort}`,
    );
    this.browser = browser;
    if (browser.contexts().length === 0) {
      throw new Error('Electron contexts 为空');
    }
    // info 禁用本连接的 Playwright 自动 dismiss，避免与应用内连接竞速 dismiss 对话框（C11）
    this.suppressAutoDialogDismiss();
    this.subscribeContextPages();
    // info 捕获全部页面的渲染进程 console（含引导日志，供诊断上报）
    this.rendererLogs = [];
    for (const p of this.collectPages()) {
      if (this.consoleHookedPages.has(p)) continue;
      this.consoleHookedPages.add(p);
      p.on('console', (msg) => {
        this.rendererLogs.push(`[${msg.type()}] ${msg.text()}`);
        if (this.rendererLogs.length > 500) this.rendererLogs.shift();
      });
    }

    // info 先收尾本次连接前已存在的 Edge 窗口，避免连接到上一次运行的僵尸窗口
    for (const p of this.findEdgePages()) {
      await p.close().catch(() => undefined);
    }

    const deadline = Date.now() + 45000;
    while (Date.now() < deadline && !this.edgePage) {
      // info Edge 窗口作为新 page 出现在现有 context 中，发现后立即补挂 dialog 监听
      this.suppressAutoDialogDismiss();
      this.edgePage = this.findEdgePage();
      if (this.edgePage) break;

      // info Edge 窗口按需创建：通过任意已存在页面的 preload 桥接调起 openWindow IPC
      const host = this.collectPages()[0];
      if (host) {
        try {
          await host.evaluate(() => {
            const bridge = (window as unknown as { electron?: ElectronBridge })
              .electron;
            return bridge?.edge?.openWindow?.() ?? null;
          });
        } catch {
          // 主窗口尚未就绪，稍后重试
        }
      }
      await new Promise((r) => setTimeout(r, 800));
    }
    if (!this.edgePage) {
      // info 未找到时列出所有页面便于诊断
      const urls = this.collectPages().map((p) => p.url());
      throw new Error(
        `未找到 Edge 浏览器窗口页。现有页面: ${urls.join(' | ')}`,
      );
    }
  }

  // info 确保存在已加载 fixture 首页的注册视图：
  // info 冷启动时 Edge 窗口首载要等 vite 冷编译整条懒加载路由模块图（实测 1~3 分钟）+
  // info waitBackendReady(15s 兜底) 才会挂载并按 homeUrl 建默认标签，预算放宽到 6 分钟；
  // info 期间若渲染层长时间空白才按 SOP 重载恢复（阈值需大于 vite 冷编译耗时，
  // info 过早 reload 会中断在途模块转换，导致冷编译反复推倒、页面永不完成）
  // info 原生视图内核不渲染 <webview>：以标签栏 data-tab-* 上报的 URL/标题/加载态判定就绪
  async ensureView(
    fixtureBase: string,
    expectedTitle = 'E2E-FORM',
  ): Promise<void> {
    if (!this.edgePage) {
      throw new Error('driver 未连接');
    }

    const page = this.edgePage;
    // info 二次补挂 dialog 监听（ensureView 前新出现的页面，如重开窗口）
    this.suppressAutoDialogDismiss();
    await page.reload().catch(() => undefined);

    const deadline = Date.now() + 360000;
    let blankSince: number | null = null;

    while (Date.now() < deadline) {
      // info 轮询中持续补挂：原生 guest target 随时可能出现，context.on('page')
      // info 在 auto-attach 时序上可能晚于 guest target 创建，轮询兜底消除窗口期
      this.suppressAutoDialogDismiss();
      const snap = await page
        .evaluate(
          ({ base, title }) => {
            const tabs = Array.from(
              document.querySelectorAll<HTMLElement>(
                '[role="tab"][data-tab-id]',
              ),
            ).map((el) => ({
              id: el.getAttribute('data-tab-id') ?? '',
              url: el.getAttribute('data-tab-url') ?? '',
              title: el.getAttribute('data-tab-title') ?? '',
              loading: el.getAttribute('data-tab-loading') === 'true',
            }));
            return {
              bodyLen: document.body.innerText.length,
              tabs,
              hit: tabs.some(
                (tab) =>
                  tab.url.startsWith(base) &&
                  tab.title.includes(title) &&
                  !tab.loading,
              ),
            };
          },
          { base: fixtureBase, title: expectedTitle },
        )
        .catch(() => null);

      // info 标签栏已上报 fixture 标题且加载结束即成功
      if (snap?.hit) {
        return;
      }

      // info 渲染层空白超过 90 秒才重载一次（SOP：冷编译期间重载会打断在途模块请求）
      const now = Date.now();
      if (!snap || snap.bodyLen === 0) {
        blankSince ??= now;
        if (now - blankSince > 90000) {
          await page.reload().catch(() => undefined);
          blankSince = null;
        }
      } else {
        blankSince = null;
      }

      await new Promise((r) => setTimeout(r, 800));
    }
    // info 超时附带窗口现场快照（全部标签 URL/标题、默认页 URL、正文摘要）加速定位
    const diag = await page
      .evaluate(() => ({
        tabs: Array.from(
          document.querySelectorAll<HTMLElement>('[role="tab"][data-tab-id]'),
        ).map((el) => ({
          id: el.getAttribute('data-tab-id') ?? '',
          url: el.getAttribute('data-tab-url') ?? '',
          title: el.getAttribute('data-tab-title') ?? '',
          loading: el.getAttribute('data-tab-loading') === 'true',
          active: el.getAttribute('aria-selected') === 'true',
        })),
        url: location.href,
        bodyText: document.body.innerText.slice(0, 200),
      }))
      .catch((e) => `evaluate 失败: ${String(e)}`);
    throw new Error(
      `fixture 视图未加载（标签栏未上报 fixture 标题）。现场: ${JSON.stringify(diag)}`,
    );
  }

  // info 清理渲染层 Composer 跨运行残留状态（草稿缓存 / 跟进消息队列）
  // info 不清理会导致上一轮 e2e 输入的文本在本轮挂载时被恢复甚至自动提交（污染用例与视图路由）
  async clearComposerState(): Promise<void> {
    if (!this.edgePage) return;
    await this.edgePage
      .evaluate(() => {
        // info 浏览器上下文内无法使用渲染层 Storage 封装，直接操作 localStorage（通过 window 引用绕开 lint 限制）
        const ls = window.localStorage;
        const doomed: string[] = [];
        for (let i = 0; i < ls.length; i++) {
          const key = ls.key(i);
          if (key) doomed.push(key);
        }
        doomed
          .filter(
            (key) =>
              key === 'inputbar-draft' ||
              key.startsWith('composer.followup_queue') ||
              key.startsWith('agent-session-draft-'),
          )
          .forEach((key) => ls.removeItem(key));
      })
      .catch(() => undefined);
  }

  // info Plan-B：审批卡片自动放行（在聊天 UI 中点击「允许」类按钮）
  async approvePendingApproval(): Promise<boolean> {
    if (!this.edgePage) return false;
    const allowSelectors = [
      '[data-e2e="approval-allow"]',
      'button:has-text("允许")',
      'button:has-text("同意")',
      'button:has-text("Allow")',
      '[class*="approve"] button',
    ];
    for (const sel of allowSelectors) {
      try {
        const btn = this.edgePage.locator(sel).last();
        if ((await btn.count()) > 0 && (await btn.isVisible())) {
          await btn.click({ timeout: 2000 });
          return true;
        }
      } catch {
        continue;
      }
    }
    return false;
  }

  // info 读取 Edge 窗口的 yunaWinId（IDE 对话 RPC 按窗口作用域分流 browser_control 到 Edge 原生视图）
  getYunaWinId(): string | null {
    if (!this.edgePage) return null;
    try {
      return new URL(this.edgePage.url()).searchParams.get('yunaWinId');
    } catch {
      return null;
    }
  }

  // info 读取激活标签的 tabId（原生视图内核由标签栏 data-tab-id 上报）
  // info 该 tabId 即会话对话中的视图路由键（chat/stream 的 tabId 参数）
  async getActiveTabId(): Promise<string | null> {
    if (!this.edgePage) return null;
    for (let i = 0; i < 20; i++) {
      const id = await this.edgePage
        .evaluate(() => {
          const active = document.querySelector<HTMLElement>(
            '[role="tab"][aria-selected="true"][data-tab-id]',
          );
          const first = document.querySelector<HTMLElement>(
            '[role="tab"][data-tab-id]',
          );
          return (
            active?.getAttribute('data-tab-id') ??
            first?.getAttribute('data-tab-id') ??
            ''
          );
        })
        .catch(() => '');
      if (id) return id;
      await new Promise((r) => setTimeout(r, 800));
    }
    return null;
  }

  // info ── UI 级驱动（模拟真实用户操作 AI 抽屉）──

  // info 打开 Edge AI 抽屉（点击工具栏 ✨ 按钮），已打开时跳过
  // info E2E 引导标记：打开前在渲染进程注入 window.__YUNA_E2E_UI_PROBE__，
  // info 应用内部引导逻辑（edge/index.tsx）检测到该标记 + 抽屉打开后会自动发起对话，
  // info 发消息走应用真实发送 API（handleSendMessage），不依赖 CDP 合成输入
  // info 返回引导实际使用的会话 id（发送成功后由应用写入 window），供用例定位轮询目标
  async openAiDrawer(modelId?: string): Promise<string> {
    if (!this.edgePage) throw new Error('driver 未连接');
    const page = this.edgePage;
    // info 补挂渲染进程 console 监听（Edge 窗口页在 connect 后才创建，需在使用前补挂）
    if (!this.consoleHookedPages.has(page)) {
      this.consoleHookedPages.add(page);
      page.on('console', (msg) => {
        this.rendererLogs.push(`[${msg.type()}] ${msg.text()}`);
        if (this.rendererLogs.length > 500) this.rendererLogs.shift();
      });
    }
    // info 注入 E2E 引导标记并重置已发送标记（确保本轮引导触发，防跨运行残留误命中）
    // info 信号走 <body> data 属性（DOM 跨执行世界共享，规避 evaluate 落入隔离世界的问题）
    await page
      .evaluate((mid) => {
        const b = document.body;
        b.setAttribute('data-yuna-e2e-probe', '1');
        b.setAttribute('data-yuna-e2e-sent', '');
        b.setAttribute('data-yuna-e2e-error', '');
        b.setAttribute('data-yuna-e2e-session', '');
        b.setAttribute('data-yuna-e2e-yuna-thread', '');
        b.setAttribute('data-yuna-e2e-model', mid ?? '');
      }, modelId ?? '')
      .catch(() => undefined);
    // info 判断抽屉是否真正打开：AiPanelLayout 折叠态为 width:0（内部 composer 仍有
    // info 盒尺寸，isVisible 会误判可见），须以 AIPanel 的 data-e2e 打开态标记为准
    const openVisible = await page
      .locator('[data-e2e="ai-panel-open"]')
      .count()
      .then((c) => c > 0)
      .catch(() => false);
    // eslint-disable-next-line no-console
    console.log(
      `[e2e][driver] 打开抽屉前 ai-panel-open=${openVisible}（false=需点击 ✨）`,
    );
    if (openVisible) {
      await this.waitProbeSent(page);
      const sid = await this.readProbeSession(page);
      await this.readProbeYunaThread(page);
      return sid;
    }
    // info 点击工具栏 AI 按钮（aria-label=Tooltip 文本「Edge AI 助手」）
    const toggle = page.locator('button[aria-label="Edge AI 助手"]');
    await toggle.waitFor({ state: 'visible', timeout: 30000 });
    await toggle.click();
    // info 等待抽屉真正展开（AIPanel 打开态标记出现；composer visible 对 width:0 折叠态误判）
    await page
      .locator('[data-e2e="ai-panel-open"]')
      .waitFor({ state: 'attached', timeout: 30000 });
    // info 等待应用引导逻辑自动发起对话（edge/index.tsx 检测标记 + 抽屉打开后经
    // info handleSendMessage 发出；轮询 window.__YUNA_E2E_PROBE_SENT__ 确认生效）
    await this.waitProbeSent(page);
    const sid = await this.readProbeSession(page);
    await this.readProbeYunaThread(page);
    return sid;
  }

  // info 轮询引导发送结果：sent=1 表示发送已提交；error 非空则上报失败详情
  // info 附带 trace 引导执行轨迹，精确定位卡点（信号走 <body> data 属性）
  private async waitProbeSent(page: Page): Promise<void> {
    const sentDeadline = Date.now() + 20000;
    let lastError = '';
    let lastTrace = '';
    while (Date.now() < sentDeadline) {
      const snap = await page
        .evaluate(() => {
          const b = document.body;
          return {
            sent: b.getAttribute('data-yuna-e2e-sent') === '1',
            error: b.getAttribute('data-yuna-e2e-error') ?? '',
            trace: b.getAttribute('data-yuna-e2e-trace') ?? '',
          };
        })
        .catch(() => ({ sent: false, error: '', trace: '' }));
      if (snap.error) lastError = snap.error;
      if (snap.trace) lastTrace = snap.trace;
      if (snap.sent) return;
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error(
      `AI 抽屉引导未自动发起对话（应用内 E2E 引导逻辑未触发）${lastError ? `：${lastError}` : ''}${lastTrace ? `；引导轨迹=${lastTrace}` : ''}\n${await this.diagnoseProbe(page)}`,
    );
  }

  // info 探针诊断快照：列出全部页面与 edgePage 上的关键标记/信号值，定位引导未触发原因
  private async diagnoseProbe(page: Page): Promise<string> {
    const urls = this.collectPages().map((p) => p.url());
    const snap = await page
      .evaluate(() => {
        const b = document.body;
        const w = window as unknown as {
          __YUNA_EDGE_PAGE_MODULE_LOADED__?: number;
        };
        return {
          probe: b.getAttribute('data-yuna-e2e-probe') ?? '',
          sent: b.getAttribute('data-yuna-e2e-sent') ?? '',
          error: b.getAttribute('data-yuna-e2e-error') ?? '',
          trace: b.getAttribute('data-yuna-e2e-trace') ?? '',
          session: b.getAttribute('data-yuna-e2e-session') ?? '',
          yunaThread: b.getAttribute('data-yuna-e2e-yuna-thread') ?? '',
          diag: b.getAttribute('data-yuna-e2e-diag') ?? '',
          moduleLoaded: w.__YUNA_EDGE_PAGE_MODULE_LOADED__ ?? 0,
          aiOpen: document.querySelectorAll('[data-e2e="ai-panel-open"]')
            .length,
          aiClosed: document.querySelectorAll('[data-e2e="ai-panel-closed"]')
            .length,
          composer: document.querySelectorAll('[data-ui="chat.composer"]')
            .length,
          toggleBtn: document.querySelectorAll(
            'button[aria-label="Edge AI 助手"]',
          ).length,
        };
      })
      .catch((e) => `evaluate 失败: ${String(e)}`);
    return `--- 探针诊断 ---\n页面=${JSON.stringify(urls)}\nedgePage=${JSON.stringify(snap)}`;
  }

  // info 读取引导写入的会话 id（SENT 后由应用写入 <body> data 属性）
  private async readProbeSession(page: Page): Promise<string> {
    const sid = await page
      .evaluate(() => document.body.getAttribute('data-yuna-e2e-session') ?? '')
      .catch(() => '');
    if (!sid) {
      // eslint-disable-next-line no-console
      console.warn(
        '[e2e][driver] 引导未写入会话 id，UI 用例将回退到最新会话定位',
      );
    }
    return sid;
  }

  // info 读取引导写入的 yuna 线程 id（新增诊断字段，供线程消息查询）
  private async readProbeYunaThread(page: Page): Promise<string> {
    // info yuna 线程 id 与旧会话 id 异步落定顺序不固定，短暂轮询避免误读空值
    const deadline = Date.now() + 3000;
    let threadId = '';
    while (Date.now() < deadline) {
      threadId = await page
        .evaluate(
          () => document.body.getAttribute('data-yuna-e2e-yuna-thread') ?? '',
        )
        .catch(() => '');
      if (threadId) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    this.lastProbeYunaThreadId = threadId;
    return threadId;
  }

  // info 返回最近一次引导发送的 yuna 线程 id
  getProbeYunaThreadId(): string {
    return this.lastProbeYunaThreadId;
  }

  // info 返回渲染进程 console 缓冲（失败诊断用）
  rendererLog(): string[] {
    return this.rendererLogs.slice();
  }

  // info 结束连接
  async close(): Promise<void> {
    // info 断开 CDP 连接即可（不关闭应用本身）
    this.browser = null;
    this.edgePage = null;
  }
}
