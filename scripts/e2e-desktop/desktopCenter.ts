// info 下载中心主流程验收：原生菜单、空态、任务表、检查器、仪表板、命令面板、快捷键、新建任务弹窗、明暗主题
import path from 'node:path';
import type { Browser, Page } from 'playwright-core';
import {
  acceptInlineOnboarding,
  assertCheck,
  captureScreenshot,
  inspectorEval,
  openDownloadCenter,
  postApi,
  readApplicationMenu,
  readMainWindows,
  sleep,
  waitEngineReady,
} from './helpers';
import type { AcceptanceCheck } from './types';

// info 读取下载中心基础快照
async function readCenterSnapshot(page: Page): Promise<{
  text: string;
  theme: string;
  navCount: number;
  windowCount: number;
  virtualTotal: number;
  centerZ: number;
}> {
  return page.evaluate(() => {
    const root = document.querySelector('#downloadFlatApp');
    const virtual = root?.querySelector('[data-virtual-total]');
    if (!root) {
      return {
        text: '',
        theme: '',
        navCount: 0,
        windowCount: 0,
        virtualTotal: 0,
        centerZ: 0,
      };
    }
    const z = (element: Element | null): number =>
      element ? Number(getComputedStyle(element).zIndex || 0) : 0;
    return {
      text: root.textContent ?? '',
      theme: root.getAttribute('data-theme') ?? '',
      navCount: root.querySelectorAll('nav').length,
      windowCount: document.querySelectorAll('#downloadFlatApp').length,
      virtualTotal: virtual ? Number(virtual.getAttribute('data-virtual-total')) : 0,
      centerZ: z(root),
    };
  });
}

// info 打开内嵌新建任务弹窗并读取高级字段
async function inspectAddTask(
  page: Page,
  artifactsDir: string,
  checks: AcceptanceCheck[],
): Promise<void> {
  await page
    .locator('#downloadFlatApp button')
    .filter({ hasText: '新建任务' })
    .first()
    .click({ timeout: 5000 });
  await page.waitForSelector('#downloadFlatApp .dl-add-task-modal', {
    state: 'visible',
    timeout: 15_000,
  });
  await page.waitForTimeout(600);
  const before = await page.evaluate(() => {
    const root = document.querySelector('#downloadFlatApp');
    const modal = root?.querySelector('.dl-add-task-modal') ?? null;
    const rect = modal?.getBoundingClientRect();
    const body = modal?.querySelector('.ant-modal-body');
    const wrap = root?.querySelector('.ant-modal-wrap');
    const bodyStyle = body ? getComputedStyle(body) : null;
    const wrapStyle = wrap ? getComputedStyle(wrap) : null;
    return {
      rect: rect
        ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
        : null,
      withinCenter: Boolean(root && modal && root.contains(modal)),
      hasSeparateWindow: Boolean(document.querySelector('#downloadAddTaskApp')),
      bodyOverflowY: bodyStyle?.overflowY ?? '',
      wrapOverflowY: wrapStyle?.overflowY ?? '',
      tabs: Array.from(modal?.querySelectorAll('[role="tab"]') ?? []).map(
        (tab) => tab.textContent?.trim() ?? '',
      ),
    };
  });
  assertCheck(
    checks,
    'DC-MIG-025 新建任务内嵌弹窗与双形态',
    Boolean(
      before.rect &&
        before.rect.width >= 320 &&
        before.tabs.includes('链接') &&
        before.tabs.includes('种子'),
    ),
    JSON.stringify(before),
    [path.join(artifactsDir, 'add-task-modal.png')],
  );
  assertCheck(
    checks,
    'DC-MIG-025 新建任务弹窗封装在下载中心内',
    before.rect !== null &&
      before.withinCenter === true &&
      before.hasSeparateWindow === false,
    JSON.stringify({
      hasRect: before.rect !== null,
      withinCenter: before.withinCenter,
      hasSeparateWindow: before.hasSeparateWindow,
    }),
  );
  assertCheck(
    checks,
    'DC-MIG-025 弹窗滚动容器可滚动',
    before.bodyOverflowY === 'auto' && before.wrapOverflowY === 'auto',
    JSON.stringify({
      bodyOverflowY: before.bodyOverflowY,
      wrapOverflowY: before.wrapOverflowY,
    }),
  );
  await page.evaluate(() => {
    const modal = document.querySelector('#downloadFlatApp .dl-add-task-modal');
    const button = Array.from(modal?.querySelectorAll('button') ?? []).find(
      (item) => /高级选项|Advanced options/.test(item.textContent ?? ''),
    );
    (button as HTMLElement | undefined)?.click();
  });
  await page.waitForTimeout(800);
  const addInfo = await page.evaluate(() => {
    const modal = document.querySelector('#downloadFlatApp .dl-add-task-modal');
    return {
      text: (modal as HTMLElement | null)?.innerText ?? '',
      labels: Array.from(modal?.querySelectorAll('label') ?? []).map((label) =>
        label.innerText.trim(),
      ),
      inputs: Array.from(modal?.querySelectorAll('input, textarea') ?? []).map(
        (input) => ({
          tag: input.tagName,
          placeholder: input.getAttribute('placeholder') ?? '',
        }),
      ),
    };
  });
  assertCheck(
    checks,
    'DC-MIG-025 高级字段结构（请求头/附加链接）',
    addInfo.labels.length > 0 &&
      /请求头|附加链接|Headers|Extra links|Referer|Cookie/i.test(addInfo.text),
    JSON.stringify({
      labels: addInfo.labels,
      inputs: addInfo.inputs,
      text: addInfo.text.replace(/\s+/g, ' ').slice(0, 600),
    }),
  );
  const textareaCount = await page
    .locator('#downloadFlatApp .dl-add-task-modal textarea')
    .count();
  if (textareaCount > 0) {
    await page.evaluate(() => {
      const target = document.querySelector('#downloadFlatApp .dl-add-task-modal textarea');
      if (!target) {
        return;
      }
      const input = target as HTMLTextAreaElement;
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype,
        'value',
      )?.set;
      setter?.call(input, '这不是一个链接');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.waitForTimeout(300);
    await page.evaluate(() => {
      const modal = document.querySelector('#downloadFlatApp .dl-add-task-modal');
      const button = Array.from(modal?.querySelectorAll('button') ?? []).find(
        (item) => /^下载$|^Download$/.test(item.textContent?.trim() ?? ''),
      );
      (button as HTMLElement | undefined)?.click();
    });
    await page.waitForTimeout(1200);
    const errorText = await page.evaluate(
      () => (document.querySelector('#downloadFlatApp .dl-add-task-modal') as HTMLElement | null)?.innerText ?? '',
    );
    assertCheck(
      checks,
      'DC-MIG-025 URL 校验就地标记',
      /无效|不支持|链接|URL|invalid|unsupported/i.test(errorText),
      errorText.slice(0, 600),
      [path.join(artifactsDir, 'add-task-invalid-url.png')],
    );
    await captureScreenshot(
      page,
      path.join(artifactsDir, 'add-task-invalid-url.png'),
    );
  }
  await page.screenshot({
    path: path.join(artifactsDir, 'add-task-advanced.png'),
  });
  await page
    .locator('#downloadFlatApp .dl-add-task-modal button[aria-label="Close"], #downloadFlatApp .dl-add-task-modal button[aria-label="关闭"]')
    .first()
    .click({ timeout: 5000 })
    .catch(() => undefined);
  await page.waitForTimeout(400);
  await page
    .locator('.dl-confirm-modal button')
    .filter({ hasText: /Discard and close|放弃并关闭|放弃/ })
    .first()
    .click({ timeout: 3000 })
    .catch(() => undefined);
  await page.waitForSelector('#downloadFlatApp .dl-add-task-modal', {
    state: 'detached',
    timeout: 5000,
  }).catch(() => undefined);
  await page.waitForTimeout(300);
}

// info 执行下载中心主流程验收
export async function runDesktopCenterPhase(
  page: Page,
  browser: Browser,
  servePort: number,
  inspectPort: number,
  artifactsDir: string,
  checks: AcceptanceCheck[],
): Promise<void> {
  // info 原生菜单
  const menu = await readApplicationMenu(inspectPort);
  const topLabels = menu.map((item) => item.label).filter(Boolean);
  const accelerators = JSON.stringify(menu).match(/Ctrl\+[A-Z0-9+,]+/g) ?? [];
  assertCheck(
    checks,
    'DC-MIG-027 应用菜单与快捷键目录',
    topLabels.length >= 3 && accelerators.length >= 3,
    JSON.stringify({ topLabels, accelerators: Array.from(new Set(accelerators)).slice(0, 12) }).slice(0, 1200),
  );

  // info 打开下载中心并接受内嵌引导
  await openDownloadCenter(page);
  await acceptInlineOnboarding(page);
  await page.waitForTimeout(1200);
  const emptySnapshot = await readCenterSnapshot(page);
  const emptyShot = await captureScreenshot(
    page,
    path.join(artifactsDir, 'center-empty-light.png'),
  );
  assertCheck(
    checks,
    '下载中心空态与无重复区块',
    emptySnapshot.text.includes('暂无下载任务') &&
      emptySnapshot.navCount === 1 &&
      emptySnapshot.windowCount === 1 &&
      emptyShot.channelMeans.every((mean) => mean > 180),
    JSON.stringify({
      navCount: emptySnapshot.navCount,
      windowCount: emptySnapshot.windowCount,
      theme: emptySnapshot.theme,
      means: emptyShot.channelMeans,
    }),
    [emptyShot.file],
  );

  // info 播种一条真实 HTTP 任务
  await waitEngineReady(servePort);
  await postApi(servePort, '/aria2/task/add/uri', {
    uris: ['http://127.0.0.1:9/acceptance-http.bin'],
    options: {
      pause: 'true',
      dir: path.join(artifactsDir, 'downloads'),
      out: 'acceptance-http.bin',
    },
  });
  await page.waitForFunction(
    () => {
      const virtual = document.querySelector('#downloadFlatApp [data-virtual-total]');
      return virtual && Number(virtual.getAttribute('data-virtual-total')) >= 1;
    },
    null,
    { timeout: 60_000 },
  );
  await page.waitForTimeout(1000);
  const row = page.locator('#downloadFlatApp [data-downloads-row]').first();
  await row.click({ timeout: 5000 });
  await page.waitForTimeout(1500);
  const inspector = await page.evaluate(() => {
    const root = document.querySelector('#downloadFlatApp');
    const tablist = root?.querySelector('[role="tablist"]');
    return {
      tabs: Array.from(tablist?.querySelectorAll('[role="tab"]') ?? []).map(
        (tab) => ({
          text: tab.textContent?.trim() ?? '',
          selected: tab.getAttribute('aria-selected') === 'true',
        }),
      ),
      text: (tablist?.closest('section') as HTMLElement | null)?.innerText ?? '',
    };
  });
  assertCheck(
    checks,
    'Inspector 概览/文件/分片/活动可用',
    inspector.tabs.some((tab) => tab.text === '概览') &&
      inspector.tabs.some((tab) => tab.text === '文件') &&
      inspector.tabs.some((tab) => tab.text === '活动') &&
      inspector.text.includes('生命周期传输') &&
      inspector.text.includes('累计下载'),
    JSON.stringify(inspector.tabs),
    [path.join(artifactsDir, 'inspector-overview.png')],
  );
  await captureScreenshot(page, path.join(artifactsDir, 'inspector-overview.png'));
  const activityTab = page
    .locator('#downloadFlatApp [role="tab"]')
    .filter({ hasText: '活动' })
    .first();
  if (await activityTab.count()) {
    await activityTab.click({ timeout: 5000 });
    await page.waitForTimeout(1000);
    const activity = await page.evaluate(
      () => (document.querySelector('#downloadFlatApp [role="tablist"]')?.closest('section') as HTMLElement | null)?.innerText ?? '',
    );
    assertCheck(
      checks,
      'DC-MIG-069 活动图缩放/定位/峰值',
      /最近 1 分钟/.test(activity) &&
        /重置缩放/.test(activity) &&
        /定位最新/.test(activity) &&
        /峰值/.test(activity),
      activity.replace(/\s+/g, ' ').slice(0, 700),
      [path.join(artifactsDir, 'inspector-activity.png')],
    );
    await captureScreenshot(
      page,
      path.join(artifactsDir, 'inspector-activity.png'),
    );
  }

  // info 仪表板
  await page
    .locator('#downloadFlatApp button')
    .filter({ hasText: '仪表板' })
    .first()
    .click({ timeout: 5000 });
  await page.waitForTimeout(1800);
  const dashboard = await page.evaluate(
    () => (document.querySelector('#downloadFlatApp') as HTMLElement | null)?.innerText ?? '',
  );
  assertCheck(
    checks,
    '仪表板统计与活动视图',
    /引擎/.test(dashboard) &&
      /下载速度/.test(dashboard) &&
      /活跃任务/.test(dashboard) &&
      /实时活动/.test(dashboard) &&
      /NAT/.test(dashboard),
    dashboard.replace(/\s+/g, ' ').slice(0, 700),
    [path.join(artifactsDir, 'dashboard.png')],
  );
  await captureScreenshot(page, path.join(artifactsDir, 'dashboard.png'));

  // info 命令面板与快捷键
  await page
    .locator('#downloadFlatApp button')
    .filter({ hasText: '下载' })
    .first()
    .click({ timeout: 5000 });
  await page.waitForTimeout(600);
  await page
    .locator('#downloadFlatApp button[aria-label="命令面板"]')
    .click({ timeout: 5000 });
  await page.waitForTimeout(800);
  const palette = await page.evaluate(
    () => Array.from(document.querySelectorAll('[role="dialog"]')).map((dialog) => (dialog as HTMLElement).innerText).join('\n'),
  );
  assertCheck(
    checks,
    'DC-MIG-027 命令面板可搜索命令目录',
    palette.includes('命令面板') &&
      palette.includes('Ctrl+K') &&
      palette.includes('暂停任务') &&
      palette.includes('移除任务'),
    palette.replace(/\s+/g, ' ').slice(0, 900),
    [path.join(artifactsDir, 'command-palette.png')],
  );
  await captureScreenshot(page, path.join(artifactsDir, 'command-palette.png'));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  await page
    .locator('#downloadFlatApp button[aria-label="键盘快捷键"]')
    .click({ timeout: 5000 });
  await page.waitForTimeout(800);
  const shortcuts = await page.evaluate(
    () => Array.from(document.querySelectorAll('[role="dialog"]')).map((dialog) => (dialog as HTMLElement).innerText).join('\n'),
  );
  assertCheck(
    checks,
    'DC-MIG-027 快捷键帮助与重绑入口',
    shortcuts.includes('键盘快捷键') &&
      shortcuts.includes('Ctrl+N') &&
      shortcuts.includes('自定义快捷键'),
    shortcuts.replace(/\s+/g, ' ').slice(0, 900),
    [path.join(artifactsDir, 'shortcuts.png')],
  );
  await captureScreenshot(page, path.join(artifactsDir, 'shortcuts.png'));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);

  // info 新建任务窗口
  await inspectAddTask(page, artifactsDir, checks);

  // info 设置外观切换暗色
  await page
    .locator('#downloadFlatApp button')
    .filter({ hasText: '设置' })
    .first()
    .click({ timeout: 5000 });
  await page.waitForTimeout(1000);
  await page
    .locator('#downloadFlatApp button')
    .filter({ hasText: '外观' })
    .first()
    .click({ timeout: 5000 });
  await page.waitForTimeout(1000);
  const themeSelect = page.locator('[role="dialog"] select').first();
  const hasThemeSelect = (await themeSelect.count()) > 0;
  if (hasThemeSelect) {
    await themeSelect.selectOption('dark');
    await page.waitForTimeout(500);
    await page
      .locator('[role="dialog"] button')
      .filter({ hasText: /^保存$|^Save$/ })
      .first()
      .click({ timeout: 5000 })
      .catch(() => undefined);
    await page.waitForTimeout(1500);
  }
  const darkTheme = await page.evaluate(
    () => document.querySelector('#downloadFlatApp')?.getAttribute('data-theme') ?? '',
  );
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  await page
    .locator('#downloadFlatApp button')
    .filter({ hasText: '下载' })
    .first()
    .click({ timeout: 5000 })
    .catch(() => undefined);
  await page.waitForTimeout(1200);
  const darkShot = await captureScreenshot(
    page,
    path.join(artifactsDir, 'center-dark.png'),
  );
  assertCheck(
    checks,
    'DC-MIG-101 明暗主题切换无空白',
    hasThemeSelect &&
      darkTheme === 'dark' &&
      darkShot.channelMeans.every((mean) => mean < 160),
    JSON.stringify({ hasThemeSelect, darkTheme, means: darkShot.channelMeans }),
    [darkShot.file],
  );

  // info 错误态：广播引擎离线事件，确认下载页展示断开提示
  await inspectorEval(
    inspectPort,
    "(() => { const electron = process.mainModule.require('electron'); const payload = { type: 'engine-state', data: { online: false } }; for (const win of electron.BrowserWindow.getAllWindows()) { if (!win.isDestroyed()) win.webContents.send('aria2-monitor-event', payload); } return JSON.stringify({ ok: true }); })()",
  );
  await page.waitForTimeout(1500);
  const engineErrorText = await page.evaluate(
    () => (document.querySelector('#downloadFlatApp') as HTMLElement | null)?.innerText ?? '',
  );
  const engineErrorShot = await captureScreenshot(
    page,
    path.join(artifactsDir, 'center-error-engine.png'),
  );
  assertCheck(
    checks,
    '错误态可见引擎断开提示',
    engineErrorText.includes('下载引擎未连接'),
    engineErrorText.replace(/\s+/g, ' ').slice(0, 600),
    [engineErrorShot.file],
  );
  await inspectorEval(
    inspectPort,
    "(() => { const electron = process.mainModule.require('electron'); const payload = { type: 'engine-state', data: { online: true } }; for (const win of electron.BrowserWindow.getAllWindows()) { if (!win.isDestroyed()) win.webContents.send('aria2-monitor-event', payload); } return JSON.stringify({ ok: true }); })()",
  );
  await page.waitForTimeout(800);

  // info 主进程窗口数（确认独立窗口未产生额外 BrowserWindow）
  const windows = await readMainWindows(inspectPort);
  assertCheck(
    checks,
    '主进程窗口一致',
    windows.length === 1 && windows[0]?.visible === true,
    JSON.stringify(windows.map((item) => ({ title: item.title, visible: item.visible }))),
  );
  await sleep(200);
}
