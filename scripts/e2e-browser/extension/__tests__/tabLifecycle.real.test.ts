/**
 * @jest-environment node
 */
// info 真实浏览器标签页 E2E：自动探测 Chrome/Edge，加载扩展并打开/读取/关闭标签页
// info 无可用浏览器时整组显式 skip，不使用替身冒充真实浏览器
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  chromium,
  type BrowserContext,
} from 'playwright-core';
import { detectBrowsers } from '../browserDiscovery';
import { startDownloadFixture } from '../downloadFixture';
import { stageExtension } from '../stageExtension';
import { runTabLifecycleCheck } from '../tabLifecycle';
import type { BrowserKind } from '../types';

// info 需要探测的浏览器
const TARGET_BROWSERS: BrowserKind[] = ['chromium', 'edge'];

// info 可用浏览器
const available = detectBrowsers({ browsers: TARGET_BROWSERS }).filter(
  (item) => item.available && item.executable,
);

// info 无浏览器时显式跳过
const maybeIt = available.length > 0 ? it : it.skip;

// info 扩展加载结果
interface LoadedExtension {
  // info 浏览器上下文
  context: BrowserContext;
  // info 扩展标识
  extensionId: string;
}

/**
 * 启动浏览器并等待扩展 service worker
 * @param executable 浏览器可执行文件
 * @param profileDir profile 目录
 * @param extensionDir 扩展目录
 * @returns 扩展加载结果
 */
async function launchExtension(input: {
  executable: string;
  profileDir: string;
  extensionDir: string;
}): Promise<LoadedExtension> {
  const context = await chromium.launchPersistentContext(
    input.profileDir,
    {
      executablePath: input.executable,
      headless: true,
      locale: 'en-US',
      ignoreDefaultArgs: ['--disable-extensions'],
      args: [
        `--disable-extensions-except=${input.extensionDir}`,
        `--load-extension=${input.extensionDir}`,
        '--lang=en-US',
        '--no-proxy-server',
        '--no-first-run',
      ],
    },
  );
  context.setDefaultTimeout(20_000);
  try {
    const worker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent('serviceworker', { timeout: 15_000 }));
    return {
      context,
      extensionId: new URL(worker.url()).hostname,
    };
  } catch (error) {
    await context.close().catch(() => undefined);
    throw error;
  }
}

// info 套件名称在无浏览器时直接体现跳过原因
const suiteName =
  available.length > 0
    ? '真实浏览器标签页 E2E'
    : '真实浏览器标签页 E2E（未探测到 Chrome/Edge，已跳过）';

describe(suiteName, () => {
  if (available.length === 0) {
    console.warn('[tab-lifecycle] 未探测到 Chrome/Edge，显式跳过');
  }

  maybeIt(
    '加载扩展后打开、读取并关闭标签页',
    async () => {
      if (available.length === 0) {
        throw new Error('标签页 E2E 不应在无浏览器时执行');
      }
      const fixture = await startDownloadFixture();
      const artifactsDir = fs.mkdtempSync(
        path.join(os.tmpdir(), 'yuna-tab-lifecycle-'),
      );
      const staged = stageExtension('chromium');
      const failures: string[] = [];
      try {
        for (const item of available) {
          const executable = item.executable;
          if (!executable) {
            continue;
          }
          let loaded: LoadedExtension | null = null;
          try {
            loaded = await launchExtension({
              executable,
              profileDir: path.join(artifactsDir, item.browser),
              extensionDir: staged.directory,
            });
            const evidence = await runTabLifecycleCheck(loaded.context, {
              url: `${fixture.baseUrl}/tab-lifecycle`,
              title: 'fixture',
              textIncludes: 'download',
            });
            expect(loaded.extensionId).toMatch(/^[a-p]{32}$/);
            console.log(
              `[tab-lifecycle] ${item.browser} extensionId=${loaded.extensionId} ${evidence.join(' ')}`,
            );
            return;
          } catch (error) {
            failures.push(
              `${item.browser}: ${error instanceof Error ? error.message : String(error)}`,
            );
          } finally {
            if (loaded) {
              await loaded.context.close().catch(() => undefined);
            }
          }
        }
        throw new Error(
          `所有可用浏览器均无法完成扩展标签页 E2E：${failures.join(' | ')}`,
        );
      } finally {
        await fixture.close();
        fs.rmSync(artifactsDir, { recursive: true, force: true });
      }
    },
    120_000,
  );
});
