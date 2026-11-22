// info 浏览器发现：按平台候选路径与环境覆盖解析 Chrome/Edge 可执行文件
// info 未安装浏览器时返回明确不可用原因，供编排层记录 SKIP，不做伪成功
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { BrowserKind } from './types';

// info 默认自动探测的浏览器
export const DEFAULT_E2E_BROWSERS: BrowserKind[] = ['chromium', 'edge'];

// info 浏览器可执行文件环境变量
const EXECUTABLE_ENV_KEYS: Record<BrowserKind, string> = {
  chromium: 'YUNA_E2E_CHROMIUM_EXECUTABLE',
  edge: 'YUNA_E2E_EDGE_EXECUTABLE',
  firefox: 'YUNA_E2E_FIREFOX_EXECUTABLE',
};

// info 浏览器发现选项
export interface BrowserDiscoveryOptions {
  // info 目标平台
  platform?: NodeJS.Platform;
  // info 环境变量
  env?: NodeJS.ProcessEnv;
  // info 文件存在判定，测试可注入
  exists?: (candidate: string) => boolean;
}

// info 浏览器是否可用
export interface BrowserAvailability {
  // info 浏览器类型
  browser: BrowserKind;
  // info 是否可用
  available: boolean;
  // info 可执行文件路径
  executable?: string;
  // info 可用状态或不可用原因
  reason: string;
}

// info 浏览器编排计划
export interface BrowserExecutionPlan {
  // info 可执行浏览器
  runnable: Array<{ browser: BrowserKind; executable: string }>;
  // info 跳过浏览器
  skipped: BrowserAvailability[];
}

/**
 * 返回第一个存在的候选路径
 * @param candidates 候选路径
 * @param exists 存在判定
 * @returns 命中的路径
 */
function firstExisting(
  candidates: readonly string[],
  exists: (candidate: string) => boolean,
): string | undefined {
  return candidates.find(
    (candidate) => candidate.length > 0 && exists(candidate),
  );
}

/**
 * 生成浏览器可执行文件候选路径
 * @param browser 浏览器类型
 * @param platform 目标平台
 * @param env 环境变量
 * @returns 候选路径列表
 */
export function browserExecutableCandidates(
  browser: BrowserKind,
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv,
): string[] {
  const localAppData = env.LOCALAPPDATA ?? '';
  if (platform === 'win32') {
    const programFiles = env.ProgramFiles ?? 'C:\\Program Files';
    const programFilesX86 =
      env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)';
    if (browser === 'chromium') {
      return [
        path.join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
        path.join(
          programFilesX86,
          'Google',
          'Chrome',
          'Application',
          'chrome.exe',
        ),
        path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      ];
    }
    if (browser === 'edge') {
      return [
        path.join(
          programFilesX86,
          'Microsoft',
          'Edge',
          'Application',
          'msedge.exe',
        ),
        path.join(
          programFiles,
          'Microsoft',
          'Edge',
          'Application',
          'msedge.exe',
        ),
        path.join(
          localAppData,
          'Microsoft',
          'Edge',
          'Application',
          'msedge.exe',
        ),
      ];
    }
    return [
      path.join(programFiles, 'Mozilla Firefox', 'firefox.exe'),
      path.join(programFilesX86, 'Mozilla Firefox', 'firefox.exe'),
    ];
  }
  if (platform === 'darwin') {
    if (browser === 'chromium') {
      return ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
    }
    if (browser === 'edge') {
      return ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'];
    }
    return ['/Applications/Firefox.app/Contents/MacOS/firefox'];
  }
  if (browser === 'chromium') {
    return [
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
    ];
  }
  if (browser === 'edge') {
    return ['/usr/bin/microsoft-edge', '/usr/bin/microsoft-edge-stable'];
  }
  return ['/usr/bin/firefox'];
}

/**
 * 解析单个浏览器的可执行文件
 * @param input 浏览器与发现选项
 * @returns 浏览器可用性
 */
export function resolveBrowserExecutable(
  input: { browser: BrowserKind } & BrowserDiscoveryOptions,
): BrowserAvailability {
  const platform = input.platform ?? process.platform;
  const env = input.env ?? process.env;
  const exists = input.exists ?? fs.existsSync;
  const envKey = EXECUTABLE_ENV_KEYS[input.browser];
  const fromEnv = env[envKey];
  if (fromEnv) {
    if (exists(fromEnv)) {
      return {
        browser: input.browser,
        available: true,
        executable: fromEnv,
        reason: 'ready',
      };
    }
    return {
      browser: input.browser,
      available: false,
      reason: `browser-executable-missing: ${envKey}=${fromEnv}`,
    };
  }
  const executable = firstExisting(
    browserExecutableCandidates(input.browser, platform, env),
    exists,
  );
  if (!executable) {
    return {
      browser: input.browser,
      available: false,
      reason: `browser-unavailable: ${input.browser} 未安装或未找到可执行文件`,
    };
  }
  return {
    browser: input.browser,
    available: true,
    executable,
    reason: 'ready',
  };
}

/**
 * 探测多个浏览器
 * @param input 浏览器列表与发现选项
 * @returns 浏览器可用性列表
 */
export function detectBrowsers(
  input: { browsers?: readonly BrowserKind[] } & BrowserDiscoveryOptions = {},
): BrowserAvailability[] {
  const browsers = input.browsers ?? DEFAULT_E2E_BROWSERS;
  return browsers.map((browser) =>
    resolveBrowserExecutable({
      browser,
      platform: input.platform,
      env: input.env,
      exists: input.exists,
    }),
  );
}

/**
 * 生成可执行与跳过计划
 * @param input 浏览器列表与发现选项
 * @returns 浏览器编排计划
 */
export function planBrowserExecutions(
  input: { browsers?: readonly BrowserKind[] } & BrowserDiscoveryOptions = {},
): BrowserExecutionPlan {
  const runnable: BrowserExecutionPlan['runnable'] = [];
  const skipped: BrowserAvailability[] = [];
  for (const item of detectBrowsers(input)) {
    if (item.available && item.executable) {
      runnable.push({ browser: item.browser, executable: item.executable });
      continue;
    }
    skipped.push(item);
  }
  return { runnable, skipped };
}
