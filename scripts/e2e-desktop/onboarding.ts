// info DC-MIG-026：首次启动独立引导窗口实机验收（生产构建 + 独立 userData）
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
  readMainWindows,
  sleep,
  stopProcessTree,
  waitForJson,
} from './helpers';
import type { AcceptancePhase } from './types';

// info 首次引导窗口 CDP 端口
const ONBOARDING_CDP_PORT = 9333;
// info 首次引导窗口 Inspector 端口
const ONBOARDING_INSPECT_PORT = 9334;

// info 在 userData 中查找引导完成记录
function findOnboardingStore(userDataDir: string): unknown {
  for (const file of fs.readdirSync(userDataDir)) {
    if (!file.endsWith('.json')) {
      continue;
    }
    try {
      const content = JSON.parse(
        fs.readFileSync(path.join(userDataDir, file), 'utf-8'),
      ) as Record<string, unknown>;
      if (Object.prototype.hasOwnProperty.call(content, 'DOWNLOAD_ONBOARDING_STORE')) {
        return content.DOWNLOAD_ONBOARDING_STORE;
      }
    } catch {
      // info 非 JSON 文件跳过
    }
  }
  return null;
}

// info 等待引导目标出现并返回 CDP 连接与页面
async function connectOnboarding(
  userDataDir: string,
  logFile: string,
): Promise<{ browser: Browser; page: import('playwright-core').Page; child: import('node:child_process').ChildProcess }> {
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

// info 执行引导窗口验收
export async function runOnboardingPhase(
  artifactsDir: string,
): Promise<AcceptancePhase> {
  // info 检查项
  const checks: AcceptancePhase['checks'] = [];
  // info 每个会话独立 userData
  const userDataDir = path.join(artifactsDir, 'onboarding-userdata');
  // info 日志文件
  const logFile = path.join(artifactsDir, 'onboarding-electron.log');
  fs.rmSync(userDataDir, { recursive: true, force: true });
  fs.mkdirSync(userDataDir, { recursive: true });
  let browser: Browser | null = null;
  let child: import('node:child_process').ChildProcess | null = null;
  try {
    const session = await connectOnboarding(userDataDir, logFile);
    browser = session.browser;
    child = session.child;
    const page = session.page;
    await page.waitForFunction(
      () => document.body.innerText.includes('使用须知'),
      null,
      { timeout: 60_000 },
    );
    assertCheck(
      checks,
      '独立引导窗口路由',
      page.url().includes('hashRouter=downloadOnboardingRoute'),
      page.url(),
    );
    const windows = await readMainWindows(ONBOARDING_INSPECT_PORT);
    const onboardingWindow = windows.find((item) =>
      item.url.includes('downloadOnboardingRoute'),
    );
    assertCheck(
      checks,
      '引导窗口真实 BrowserWindow 与尺寸',
      Boolean(
        onboardingWindow &&
          onboardingWindow.bounds.width >= 520 &&
          onboardingWindow.bounds.height >= 600,
      ),
      onboardingWindow ? JSON.stringify(onboardingWindow.bounds) : '未找到窗口',
    );
    const stepOne = await page.evaluate(() => ({
      text: document.body.innerText,
      buttons: Array.from(document.querySelectorAll('button')).map((button) =>
        button.innerText.trim(),
      ),
      theme: document
        .querySelector('[data-theme]')
        ?.getAttribute('data-theme'),
    }));
    assertCheck(
      checks,
      '使用须知步骤与操作按钮',
      stepOne.text.includes('第 1 步') &&
        stepOne.buttons.includes('不同意') &&
        stepOne.buttons.includes('继续'),
      JSON.stringify({ theme: stepOne.theme, buttons: stepOne.buttons }),
    );
    const lightShot = await captureScreenshot(
      page,
      path.join(artifactsDir, 'onboarding-light.png'),
    );
    assertCheck(
      checks,
      '明色引导页非空白',
      lightShot.channelMeans.every((mean) => mean > 200),
      JSON.stringify(lightShot.channelMeans),
      [lightShot.file],
    );

    await page.evaluate(() =>
      window.localStorage.setItem(
        'setting',
        JSON.stringify({ person: { theme: 'dark' } }),
      ),
    );
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => document.body.innerText.includes('使用须知'),
      null,
      { timeout: 60_000 },
    );
    await page.waitForTimeout(1200);
    const darkShot = await captureScreenshot(
      page,
      path.join(artifactsDir, 'onboarding-dark.png'),
    );
    const darkMetrics = await page.evaluate(() => {
      const surface = document.querySelector('[role="dialog"]');
      const card = document.querySelector('section');
      return {
        attribute:
          document.querySelector('[data-theme]')?.getAttribute('data-theme') ??
          '',
        surface: surface ? getComputedStyle(surface).backgroundColor : '',
        card: card ? getComputedStyle(card).backgroundColor : '',
        title: (() => {
          const title = document.querySelector('h1');
          return title ? getComputedStyle(title).color : '';
        })(),
      };
    });
    assertCheck(
      checks,
      '暗色引导页实际换色且非空白',
      darkShot.channelMeans.every((mean) => mean < 120),
      JSON.stringify({ stats: darkShot.channelMeans, ...darkMetrics }),
      [darkShot.file],
    );

    await page.getByRole('button', { name: '继续' }).click({ timeout: 5000 });
    await page.waitForTimeout(800);
    const languageStep = await page.evaluate(() => ({
      text: document.body.innerText,
      options: Array.from(
        document.querySelectorAll('[role="group"] button'),
      ).map((button) => ({
        text: (button as HTMLElement).innerText.replace(/\s+/g, ' ').trim(),
        pressed: button.getAttribute('aria-pressed'),
      })),
    }));
    assertCheck(
      checks,
      '语言步骤从全局语言资源生成选项',
      languageStep.text.includes('第 2 步') &&
        languageStep.options.length >= 2 &&
        languageStep.options.some((option) => option.text.includes('English')),
      JSON.stringify(languageStep.options),
    );
    await captureScreenshot(
      page,
      path.join(artifactsDir, 'onboarding-language-dark.png'),
    );

    await page
      .getByRole('button', { name: /同意并开始|Agree and start/ })
      .click({ timeout: 5000 });
    const storeDeadline = Date.now() + 30_000;
    let record: unknown = null;
    while (Date.now() < storeDeadline && !record) {
      record = findOnboardingStore(userDataDir);
      if (!record) {
        await sleep(700);
      }
    }
    assertCheck(
      checks,
      '引导完成记录写入主进程存储',
      Boolean(record),
      JSON.stringify(record),
    );
    await browser.close();
    browser = null;
    await stopProcessTree(child);
    child = null;

    // info 重启同 userData，验证不再弹出独立引导
    const relaunch = launchBuiltApp({
      userDataDir,
      cdpPort: ONBOARDING_CDP_PORT,
      inspectPort: ONBOARDING_INSPECT_PORT,
      logFile: path.join(artifactsDir, 'onboarding-relaunch.log'),
    });
    await waitForJson(`http://127.0.0.1:${ONBOARDING_CDP_PORT}/json/list`, 90_000);
    await sleep(12_000);
    const targets = await waitForJson<Array<{ type: string; url: string }>>(
      `http://127.0.0.1:${ONBOARDING_CDP_PORT}/json/list`,
      15_000,
    );
    const hasOnboarding = targets.some(
      (target) => target.type === 'page' && target.url.includes('downloadOnboardingRoute'),
    );
    const hasMain = targets.some(
      (target) => target.type === 'page' && !target.url.includes('downloadOnboardingRoute'),
    );
    assertCheck(
      checks,
      '重启后不再弹出独立引导且进入主窗口',
      !hasOnboarding && hasMain,
      JSON.stringify(targets.map((target) => target.url)),
    );
    await stopProcessTree(relaunch);
    return {
      name: 'DC-MIG-026 独立引导窗口',
      status: checks.every((check) => check.passed) ? 'pass' : 'fail',
      checks,
    };
  } catch (error) {
    return {
      name: 'DC-MIG-026 独立引导窗口',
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
