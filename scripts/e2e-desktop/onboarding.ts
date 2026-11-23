// info 下载中心内联引导验收：首次打开显示使用须知/语言选择，完成后持久化且重启不再出现
import fs from 'node:fs';
import path from 'node:path';
import type { Browser } from 'playwright-core';
import {
  assertCheck,
  captureScreenshot,
  connectRenderer,
  findMainPage,
  installEvalShim,
  launchBuiltApp,
  openDownloadCenter,
  readMainWindows,
  sleep,
  stopProcessTree,
  unlockDesktop,
  waitForJson,
} from './helpers';
import type { AcceptancePhase } from './types';

/** 内联引导验收 CDP 端口 */
const ONBOARDING_CDP_PORT = 9333;

/** 内联引导验收 Inspector 端口 */
const ONBOARDING_INSPECT_PORT = 9334;

/** 引导记录 localStorage 键 */
const ONBOARDING_STORAGE_KEY = 'download-center-onboarding';

/** 启动应用并连接渲染页面 */
async function connectApp(
  userDataDir: string,
  logFile: string,
): Promise<{
  browser: Browser;
  page: import('playwright-core').Page;
  child: import('node:child_process').ChildProcess;
}> {
  const child = launchBuiltApp({
    userDataDir,
    cdpPort: ONBOARDING_CDP_PORT,
    inspectPort: ONBOARDING_INSPECT_PORT,
    logFile,
  });
  await waitForJson(`http://127.0.0.1:${ONBOARDING_CDP_PORT}/json/list`, 90_000);
  const browser = await connectRenderer(ONBOARDING_CDP_PORT);
  await sleep(1500);
  const page = await findMainPage(browser);
  await installEvalShim(page);
  return { browser, page, child };
}

/** 等待开机动画结束并完成锁屏解锁 */
async function prepareDesktop(page: import('playwright-core').Page): Promise<void> {
  await page.waitForFunction(
    () => !document.querySelector('.bootscreen'),
    null,
    { timeout: 120_000 },
  );
  await unlockDesktop(page);
  await page.waitForFunction(
    () => {
      const lock = document.querySelector('.lockscreen');
      return !lock || lock.getAttribute('data-unlock') === 'true';
    },
    null,
    { timeout: 30_000 },
  );
  await page.waitForTimeout(800);
}

/** 打开下载中心并等待内联引导出现 */
async function openInlineOnboarding(page: import('playwright-core').Page): Promise<void> {
  await prepareDesktop(page);
  await openDownloadCenter(page);
  await page.waitForFunction(
    () => {
      const root = document.querySelector('#downloadFlatApp');
      return Boolean(root?.textContent?.includes('使用须知'));
    },
    null,
    { timeout: 60_000 },
  );
}

/** 读取当前内联引导文本与按钮 */
async function readInlineStep(
  page: import('playwright-core').Page,
): Promise<{ text: string; buttons: string[] }> {
  return page.evaluate(() => {
    const root = document.querySelector('#downloadFlatApp');
    return {
      text: root?.textContent ?? '',
      buttons: Array.from(root?.querySelectorAll('button') ?? []).map((button) =>
        button.textContent?.trim() ?? '',
      ),
    };
  });
}

/** 执行内联引导验收 */
export async function runOnboardingPhase(
  artifactsDir: string,
): Promise<AcceptancePhase> {
  const checks: AcceptancePhase['checks'] = [];
  const userDataDir = path.join(artifactsDir, 'onboarding-userdata');
  const logFile = path.join(artifactsDir, 'onboarding-electron.log');
  fs.rmSync(userDataDir, { recursive: true, force: true });
  fs.mkdirSync(userDataDir, { recursive: true });
  let browser: Browser | null = null;
  let child: import('node:child_process').ChildProcess | null = null;
  try {
    const session = await connectApp(userDataDir, logFile);
    browser = session.browser;
    child = session.child;
    const page = session.page;

    const windows = await readMainWindows(ONBOARDING_INSPECT_PORT);
    const hasSeparateOnboarding = windows.some((item) =>
      item.url.includes('downloadOnboardingRoute'),
    );
    const hasMainWindow = windows.some((item) => item.url.includes('index.html'));
    assertCheck(
      checks,
      '启动后直接进入主窗口且无独立引导窗口',
      hasMainWindow && !hasSeparateOnboarding,
      JSON.stringify(windows.map((item) => item.url)),
    );

    await openInlineOnboarding(page);
    assertCheck(
      checks,
      '使用须知在下载中心内联展示',
      !page.url().includes('downloadOnboardingRoute'),
      page.url(),
    );

    const stepOne = await readInlineStep(page);
    assertCheck(
      checks,
      '使用须知步骤与操作按钮',
      stepOne.text.includes('第 1 步') &&
        stepOne.buttons.includes('继续') &&
        stepOne.buttons.includes('不同意'),
      JSON.stringify(stepOne.buttons),
    );
    await captureScreenshot(
      page,
      path.join(artifactsDir, 'onboarding-inline-light.png'),
    );

    await page.getByRole('button', { name: '继续' }).click({ timeout: 5000 });
    await page.waitForFunction(
      () => {
        const root = document.querySelector('#downloadFlatApp');
        return Boolean(root?.textContent?.includes('选择语言'));
      },
      null,
      { timeout: 10_000 },
    );
    const languageStep = await page.evaluate(() => {
      const root = document.querySelector('#downloadFlatApp');
      return {
        text: root?.textContent ?? '',
        options: Array.from(
          root?.querySelectorAll('[role="group"] button') ?? [],
        ).map((button) => ({
          text: button.textContent?.replace(/\s+/g, ' ').trim() ?? '',
          pressed: button.getAttribute('aria-pressed'),
        })),
      };
    });
    assertCheck(
      checks,
      '语言选择在下载中心内联展示',
      languageStep.text.includes('第 2 步') &&
        languageStep.options.length >= 2 &&
        languageStep.options.some((option) => option.text.includes('English')),
      JSON.stringify(languageStep.options),
    );
    await captureScreenshot(
      page,
      path.join(artifactsDir, 'onboarding-inline-language.png'),
    );

    await page
      .getByRole('button', { name: /同意并开始|Agree and start/ })
      .click({ timeout: 5000 });
    await page.waitForFunction(
      (storageKey) => {
        const root = document.querySelector('#downloadFlatApp');
        const raw = window.localStorage.getItem(storageKey);
        return Boolean(
          raw &&
            root &&
            !root.textContent?.includes('使用须知') &&
            (root.textContent ?? '').trim().length > 0,
        );
      },
      ONBOARDING_STORAGE_KEY,
      { timeout: 30_000 },
    );
    const record = await page.evaluate(
      (storageKey) => window.localStorage.getItem(storageKey),
      ONBOARDING_STORAGE_KEY,
    );
    assertCheck(
      checks,
      '同意后写入下载中心 localStorage 且进入内容页',
      Boolean(record),
      record ?? '',
    );

    // info 留出 localStorage 落盘时间，并走应用退出通道避免强制结束后丢记录
    await page.waitForTimeout(4000);
    await page.evaluate(() => {
      const bridge = (
        window as unknown as {
          electron?: { ipcRenderer?: { sendMessage: (channel: string) => void } };
        }
      ).electron?.ipcRenderer;
      bridge?.sendMessage('exit-main-window');
    });
    await sleep(3000);
    await browser.close();
    browser = null;
    if (child && child.exitCode === null) {
      await stopProcessTree(child);
    }
    child = null;

    const relaunch = await connectApp(
      userDataDir,
      path.join(artifactsDir, 'onboarding-relaunch.log'),
    );
    browser = relaunch.browser;
    child = relaunch.child;
    await prepareDesktop(relaunch.page);
    await openDownloadCenter(relaunch.page);
    await sleep(1200);
    const relaunchText = await relaunch.page.evaluate(
      () => document.querySelector('#downloadFlatApp')?.textContent ?? '',
    );
    assertCheck(
      checks,
      '重启后下载中心不再显示使用须知',
      !relaunchText.includes('使用须知'),
      relaunchText.slice(0, 200),
    );

    return {
      name: 'DC-MIG-026 下载中心内联引导',
      status: checks.every((check) => check.passed) ? 'pass' : 'fail',
      checks,
    };
  } catch (error) {
    return {
      name: 'DC-MIG-026 下载中心内联引导',
      status: 'fail',
      checks,
      error: error instanceof Error ? error.stack : String(error),
    };
  } finally {
    try {
      await browser?.close();
    } catch {
      // info 连接可能已断开
    }
    if (child) {
      await stopProcessTree(child);
    }
  }
}
