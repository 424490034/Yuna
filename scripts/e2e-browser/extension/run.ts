// info 真实浏览器扩展 E2E 编排：调试应用 → 本地桥 → fixture → 扩展场景 → 报告
// info 用法：pnpm test:e2e:extension [--no-launch] [--keep-app] [--packaged]
// info 可用 YUNA_E2E_SCENARIOS 指定场景，YUNA_E2E_DEBUG_EXTENSION=1 输出后台日志
// info --packaged 或 YUNA_E2E_EXTENSION_PACKAGE=1 先打包再加载 dist 干净目录
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { AppLauncher } from '../harness/appLauncher';
import {
  createAppBridgeClient,
  type AppBridgeClient,
} from './appBridgeClient';
import {
  startDownloadFixture,
  type DownloadFixture,
} from './downloadFixture';
import { stageExtension } from './stageExtension';
import { createChromiumLauncher } from './chromiumExtension';
import { createFirefoxLauncher } from './firefoxExtension';
import { runNativeHostCheck } from './nativeHostCheck';
import { browserScenarios } from './scenarios';
import { poll } from './scenarios/helpers';
import { writeExtensionReports } from './report';
import type {
  BrowserKind,
  BrowserLauncher,
  ScenarioDeps,
  ScenarioDefinition,
  ScenarioResult,
} from './types';

// info 支持的浏览器
const VALID_BROWSERS: BrowserKind[] = ['chromium', 'edge', 'firefox'];

// info 扩展调试脚本名
const DEBUG_SCRIPT = 'start:debug:extension';

// info 扩展打包脚本
const PACKAGE_SCRIPT = path.resolve(
  process.cwd(),
  'scripts/package-download-extension.mjs',
);

// info 命令行开关
const args = process.argv.slice(2);
const noLaunch = args.includes('--no-launch');
const keepApp = args.includes('--keep-app');
const packaged =
  args.includes('--packaged') || process.env.YUNA_E2E_EXTENSION_PACKAGE === '1';
const scenarioFilter = new Set(
  (process.env.YUNA_E2E_SCENARIOS ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean),
);

/**
 * 读取参与浏览器列表
 * @returns 浏览器列表
 */
function readBrowsers(): BrowserKind[] {
  const raw = process.env.YUNA_E2E_EXTENSION_BROWSERS ?? 'chromium';
  const parsed = raw
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter((item): item is BrowserKind =>
      VALID_BROWSERS.includes(item as BrowserKind),
    );
  return Array.from(new Set(parsed.length > 0 ? parsed : ['chromium']));
}

/**
 * 返回第一个存在的路径
 * @param candidates 候选路径
 * @returns 存在的路径
 */
function firstExisting(candidates: string[]): string | undefined {
  return candidates.find((item) => fs.existsSync(item));
}

/**
 * 读取打包登记的 Chromium 扩展 ID
 * @returns 扩展 ID
 */
function readPackagedExtensionId(): string {
  const file = path.resolve(
    process.cwd(),
    'resources/download-extension/extension-id.json',
  );
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as {
    chrome?: unknown;
  };
  if (typeof parsed.chrome !== 'string' || !parsed.chrome) {
    throw new Error('extension-id.json 缺少 chrome 扩展 ID');
  }
  return parsed.chrome;
}

/**
 * 解析浏览器可执行文件（环境变量优先）
 * @param browser 浏览器种类
 * @returns 可执行文件路径
 */
function resolveExecutable(browser: BrowserKind): string | undefined {
  const envKey =
    browser === 'chromium'
      ? 'YUNA_E2E_CHROMIUM_EXECUTABLE'
      : browser === 'edge'
        ? 'YUNA_E2E_EDGE_EXECUTABLE'
        : 'YUNA_E2E_FIREFOX_EXECUTABLE';
  const fromEnv = process.env[envKey];
  if (fromEnv) {
    return fromEnv;
  }
  const localAppData = process.env.LOCALAPPDATA ?? '';
  if (process.platform === 'win32') {
    if (browser === 'chromium') {
      return firstExisting([
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
        path.join(localAppData, 'Google/Chrome/Application/chrome.exe'),
      ]);
    }
    if (browser === 'edge') {
      return firstExisting([
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      ]);
    }
    return firstExisting([
      'C:\\Program Files\\Mozilla Firefox\\firefox.exe',
      'C:\\Program Files (x86)\\Mozilla Firefox\\firefox.exe',
    ]);
  }
  if (process.platform === 'darwin') {
    if (browser === 'chromium') {
      return firstExisting([
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      ]);
    }
    if (browser === 'edge') {
      return firstExisting([
        '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      ]);
    }
    return firstExisting(['/Applications/Firefox.app/Contents/MacOS/firefox']);
  }
  if (browser === 'chromium') {
    return firstExisting([
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium',
    ]);
  }
  if (browser === 'edge') {
    return firstExisting(['/usr/bin/microsoft-edge']);
  }
  return firstExisting(['/usr/bin/firefox']);
}

/**
 * 构建浏览器启动器
 * @param input 启动参数
 * @returns 启动器
 */
function buildLauncher(input: {
  browser: BrowserKind;
  executablePath: string;
  extensionDir: string;
  fixtureBaseUrl: string;
  headless: boolean;
}): BrowserLauncher {
  if (input.browser === 'firefox') {
    return createFirefoxLauncher({
      extensionDir: input.extensionDir,
      fixtureBaseUrl: input.fixtureBaseUrl,
      executablePath: input.executablePath,
      headless: input.headless,
    });
  }
  return createChromiumLauncher({
    browser: input.browser,
    extensionDir: input.extensionDir,
    fixtureBaseUrl: input.fixtureBaseUrl,
    executablePath: input.executablePath,
    headless: input.headless,
  });
}

/**
 * 生成 SKIP 结果
 * @param browser 浏览器种类
 * @param id 场景标识
 * @param reason 原因
 * @returns 结果
 */
function skipResult(
  browser: BrowserKind,
  id: string,
  reason: string,
): ScenarioResult {
  return {
    id,
    browser,
    name: '浏览器不可用',
    status: 'SKIP',
    durationMs: 0,
    failures: [reason],
    evidence: [],
  };
}

/**
 * 执行单个场景并捕获异常
 * @param input 执行参数
 * @returns 场景结果
 */
async function executeScenario(input: {
  deps: ScenarioDeps;
  scenario: ScenarioDefinition;
}): Promise<ScenarioResult> {
  const started = Date.now();
  const { deps, scenario } = input;
  process.stdout.write(
    `[extension-e2e][${deps.browser}] ${scenario.id} ${scenario.name} ... `,
  );
  try {
    const evidence = await scenario.run(deps);
    console.log('PASS');
    return {
      id: scenario.id,
      browser: deps.browser,
      name: scenario.name,
      status: 'PASS',
      durationMs: Date.now() - started,
      failures: [],
      evidence,
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.stack ?? error.message : String(error);
    console.log('FAIL');
    return {
      id: scenario.id,
      browser: deps.browser,
      name: scenario.name,
      status: 'FAIL',
      durationMs: Date.now() - started,
      failures: [message],
      evidence: [],
    };
  }
}

/**
 * 执行原生主机检查
 * @param input 检查参数
 * @returns 场景结果
 */
async function executeNativeHost(input: {
  client: AppBridgeClient;
  browser: BrowserKind;
  extensionId?: string;
  functional: boolean;
}): Promise<ScenarioResult> {
  const started = Date.now();
  const name = input.functional
    ? '原生主机安装/卸载（功能腿）'
    : '原生主机结构断言';
  process.stdout.write(
    `[extension-e2e][${input.browser}] native-host ${name} ... `,
  );
  try {
    const result = await runNativeHostCheck(input);
    console.log('PASS');
    return {
      id: 'native-host',
      browser: input.browser,
      name,
      status: 'PASS',
      durationMs: Date.now() - started,
      failures: [],
      evidence: [
        `hostName=${result.status.hostName}`,
        `launcher=${result.status.launcherKind}`,
        `warnings=${result.warnings.length}`,
        `installed=${result.installed.join(',')}`,
        `removed=${result.removed.join(',')}`,
      ],
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.stack ?? error.message : String(error);
    console.log('FAIL');
    return {
      id: 'native-host',
      browser: input.browser,
      name,
      status: 'FAIL',
      durationMs: Date.now() - started,
      failures: [message],
      evidence: [],
    };
  }
}

/**
 * 编排入口
 * @returns 退出码
 */
async function main(): Promise<number> {
  const browsers = readBrowsers();
  const headless = process.env.YUNA_E2E_HEADLESS === '1';
  const keepProfile = process.env.YUNA_E2E_KEEP_PROFILE === '1';
  const nativeHostFunctional = process.env.YUNA_E2E_NATIVE_HOST === '1';
  const startedAt = new Date().toISOString();
  const stamp = startedAt.replace(/[:.]/g, '-').slice(0, 19);
  const artifactsDir = path.resolve(
    process.cwd(),
    `node_modules/.cache/yuna-e2e/extension-${stamp}`,
  );
  const profileRoot = path.join(artifactsDir, 'profiles');
  const downloadDir = path.join(artifactsDir, 'downloads');
  fs.mkdirSync(profileRoot, { recursive: true });
  fs.mkdirSync(downloadDir, { recursive: true });

  const results: ScenarioResult[] = [];
  const notes: string[] = [];
  const extensionIds: Partial<Record<BrowserKind, string>> = {};
  const launcher = new AppLauncher();
  let fixture: DownloadFixture | null = null;
  let client: AppBridgeClient | null = null;
  let ready: Awaited<ReturnType<AppLauncher['waitReady']>> | null = null;
  let originalDownloadDir: string | undefined;

  // info 先判定浏览器可用性，缺失时明确 SKIP
  const runnable: Array<{ browser: BrowserKind; executable: string }> = [];
  for (const browser of browsers) {
    const executable = resolveExecutable(browser);
    if (!executable || !fs.existsSync(executable)) {
      const reason = executable
        ? `${browser} 可执行文件不存在：${executable}`
        : `${browser} 未安装或未找到可执行文件`;
      results.push(skipResult(browser, 'browser-unavailable', reason));
      notes.push(`${browser}：${reason}，已 SKIP`);
      continue;
    }
    runnable.push({ browser, executable });
  }

  if (runnable.length > 0) {
    try {
      if (packaged) {
        console.log('[extension-e2e] 打包扩展并准备干净加载目录 ...');
        const result = spawnSync(process.execPath, [PACKAGE_SCRIPT], {
          cwd: process.cwd(),
          stdio: 'inherit',
        });
        if (result.status !== 0) {
          throw new Error(`扩展打包失败（退出码 ${result.status ?? 'unknown'}）`);
        }
        notes.push('扩展来源：dist-download-extension 打包产物');
      } else {
        notes.push('扩展来源：resources/download-extension 源码');
      }
      if (!noLaunch) {
        console.log('[extension-e2e] 拉起 start:debug:extension ...');
        await launcher.startDebugWithScriptName(DEBUG_SCRIPT, 'main');
      }
      const readyInfo = await launcher.waitReady();
      ready = readyInfo;
      if (!launcher.isAlive(readyInfo.pid)) {
        throw new Error(`主进程 pid=${readyInfo.pid} 已退出`);
      }
      console.log(
        `[extension-e2e] 应用就绪 servePort=${readyInfo.servePort} cdpPort=${readyInfo.cdpPort}`,
      );

      const fixtureServer = await startDownloadFixture();
      fixture = fixtureServer;
      const bridge = createAppBridgeClient({ servePort: readyInfo.servePort });
      client = bridge;

      await poll(
        async () => {
          const health = await bridge.health();
          return health.running ? health : null;
        },
        { timeoutMs: 60_000, label: '等待本地下载桥启动' },
      );
      const preferences = await poll(
        async () => {
          const current = await bridge.loadAria2Preferences();
          return typeof current.system.dir === 'string' ? current : null;
        },
        { timeoutMs: 120_000, label: '等待 aria2 引擎就绪' },
      );
      const currentDir = preferences.system.dir;
      originalDownloadDir =
        typeof currentDir === 'string' ? currentDir : undefined;
      await bridge.setDownloadDir(downloadDir);
      await poll(
        async () => {
          const current = await bridge.loadAria2Preferences();
          return current.system.dir === downloadDir ? true : null;
        },
        { timeoutMs: 30_000, label: '切换 aria2 下载目录' },
      );
      notes.push(`aria2 下载目录已切换到 ${downloadDir}`);

      const chromiumStage = stageExtension('chromium', packaged);
      const firefoxStage = stageExtension('firefox', packaged);

      for (const item of runnable) {
        const extensionDir =
          item.browser === 'firefox'
            ? firefoxStage.directory
            : chromiumStage.directory;
        notes.push(`${item.browser}：扩展目录 ${extensionDir}`);
        const browserLauncher = buildLauncher({
          browser: item.browser,
          executablePath: item.executable,
          extensionDir,
          fixtureBaseUrl: fixtureServer.baseUrl,
          headless,
        });
        const deps: ScenarioDeps = {
          client: bridge,
          fixture: fixtureServer,
          launcher: browserLauncher,
          browser: item.browser,
          downloadDir,
          fixtureBaseUrl: fixtureServer.baseUrl,
          headless,
          profileRoot,
          log: (message) => console.log(message),
          extensionIds,
        };
        for (const scenario of browserScenarios) {
          if (
            scenarioFilter.size > 0 &&
            !scenarioFilter.has(scenario.id)
          ) {
            continue;
          }
          results.push(await executeScenario({ deps, scenario }));
        }
        if (packaged && item.browser !== 'firefox') {
          const loadedId = extensionIds[item.browser];
          const expected = readPackagedExtensionId();
          if (loadedId && loadedId !== expected) {
            results.push({
              id: 'packaged-extension-id',
              browser: item.browser,
              name: '打包产物固定扩展 ID',
              status: 'FAIL',
              durationMs: 0,
              failures: [
                `浏览器实际扩展 ID=${loadedId}，打包固定 ID=${expected}`,
              ],
              evidence: [],
            });
          } else if (loadedId) {
            notes.push(`${item.browser}：打包固定扩展 ID 校验通过`);
          }
        }
        results.push(
          await executeNativeHost({
            client: bridge,
            browser: item.browser,
            extensionId: extensionIds[item.browser],
            functional: nativeHostFunctional,
          }),
        );
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.stack ?? error.message : String(error);
      notes.push(`编排失败：${message}`);
      results.push({
        id: 'orchestration',
        browser: browsers[0],
        name: '编排',
        status: 'FAIL',
        durationMs: 0,
        failures: [message],
        evidence: [],
      });
    } finally {
      if (client && originalDownloadDir) {
        await client
          .setDownloadDir(originalDownloadDir)
          .catch((error: unknown) => {
            notes.push(
              `恢复下载目录失败：${error instanceof Error ? error.message : String(error)}`,
            );
          });
      }
      if (fixture) {
        await fixture.close().catch(() => undefined);
      }
      if (!noLaunch && !keepApp) {
        await launcher.stop();
      }
      if (!keepProfile) {
        fs.rmSync(profileRoot, { recursive: true, force: true });
      }
    }
  }

  const finishedAt = new Date().toISOString();
  const { jsonPath, mdPath } = writeExtensionReports(
    {
      startedAt,
      finishedAt,
      servePort: ready?.servePort ?? 0,
      cdpPort: ready?.cdpPort ?? 0,
      browsers,
      originalDownloadDir,
      downloadDir,
      results,
      notes,
    },
    artifactsDir,
  );
  console.log(
    `[extension-e2e] 报告已生成：\n  - ${mdPath}\n  - ${jsonPath}\n  - 产物目录 ${artifactsDir}`,
  );
  return results.some((item) => item.status === 'FAIL') ? 1 : 0;
}

void main().then((code) => process.exit(code));
