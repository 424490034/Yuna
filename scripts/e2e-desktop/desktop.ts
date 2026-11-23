// info 桌面下载中心验收编排：拉起 start:debug、连接 CDP、解锁桌面、打开下载中心并执行主流程/规模流程
import fs from 'node:fs';
import path from 'node:path';
import type { Browser } from 'playwright-core';
import { AppLauncher } from '../e2e-browser/harness/appLauncher';
import {
  acceptInlineOnboarding,
  connectRenderer,
  findMainPage,
  installEvalShim,
  openDownloadCenter,
  sleep,
  unlockDesktop,
} from './helpers';
import { runDesktopCenterPhase } from './desktopCenter';
import {
  prepareSignedPlugin,
  runDesktopPluginPhase,
} from './desktopPlugins';
import { runDesktopScalePhase } from './desktopScale';
import type { AcceptancePhase } from './types';

// info 执行桌面验收阶段
export async function runDesktopPhase(
  artifactsDir: string,
): Promise<AcceptancePhase> {
  // info 检查项
  const checks: AcceptancePhase['checks'] = [];
  // info 隔离 userData，避免历史窗口/任务污染
  const userDataDir = path.join(artifactsDir, 'debug-userdata');
  fs.rmSync(userDataDir, { recursive: true, force: true });
  fs.mkdirSync(userDataDir, { recursive: true });
  const pluginFixture = prepareSignedPlugin(artifactsDir);
  const launcher = new AppLauncher();
  let browser: Browser | null = null;
  try {
    await launcher.startDebug({
      YUNA_DEBUG_USER_DATA: userDataDir,
      YUNA_DOWNLOAD_PLUGIN_TRUSTED_KEYS: pluginFixture.trustRootPath,
    });
    const ready = await launcher.waitReady();
    browser = await connectRenderer(ready.cdpPort);
    await sleep(4000);
    let page = await findMainPage(browser);
    await installEvalShim(page);
    try {
      await unlockDesktop(page);
    } catch (error) {
      // info 首次热编译可能重建页面，重连后重试
      await browser.close();
      browser = await connectRenderer(ready.cdpPort);
      page = await findMainPage(browser);
      await installEvalShim(page);
      await unlockDesktop(page);
      checks.push({
        name: 'CDP 页面重连',
        passed: true,
        detail: String(error).slice(0, 200),
        evidence: [],
      });
    }
    await openDownloadCenter(page);
    await acceptInlineOnboarding(page);
    await runDesktopCenterPhase(
      page,
      browser,
      ready.servePort,
      ready.inspectPort,
      artifactsDir,
      checks,
    );
    await runDesktopScalePhase(page, ready.inspectPort, artifactsDir, checks);
    await runDesktopPluginPhase({
      page,
      servePort: ready.servePort,
      checks,
      artifactsDir,
      sourcePath: pluginFixture.sourcePath,
    });
    return {
      name: '桌面下载中心实机验收',
      status: checks.every((check) => check.passed) ? 'pass' : 'fail',
      checks,
    };
  } catch (error) {
    return {
      name: '桌面下载中心实机验收',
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
    await launcher.stop();
  }
}
