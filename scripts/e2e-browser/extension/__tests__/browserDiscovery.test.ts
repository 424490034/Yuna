/**
 * @jest-environment node
 */
// info 浏览器发现测试：注入平台、环境与存在判定，覆盖 Chrome/Edge 与跳过路径
import * as path from 'node:path';
import {
  detectBrowsers,
  planBrowserExecutions,
  resolveBrowserExecutable,
} from '../browserDiscovery';

// info Windows Chrome 候选路径
const WIN_CHROME = path.join(
  'C:\\Program Files',
  'Google',
  'Chrome',
  'Application',
  'chrome.exe',
);

// info Windows Edge 候选路径
const WIN_EDGE = path.join(
  'C:\\Program Files (x86)',
  'Microsoft',
  'Edge',
  'Application',
  'msedge.exe',
);

// info Windows 探测环境
const WIN_ENV: NodeJS.ProcessEnv = {
  ProgramFiles: 'C:\\Program Files',
  'ProgramFiles(x86)': 'C:\\Program Files (x86)',
};

describe('browserDiscovery', () => {
  it('Windows 自动探测 Chrome 与 Edge', () => {
    const plan = planBrowserExecutions({
      browsers: ['chromium', 'edge'],
      platform: 'win32',
      env: WIN_ENV,
      exists: (candidate) => candidate === WIN_CHROME || candidate === WIN_EDGE,
    });
    expect(plan.runnable).toEqual([
      { browser: 'chromium', executable: WIN_CHROME },
      { browser: 'edge', executable: WIN_EDGE },
    ]);
    expect(plan.skipped).toEqual([]);
  });

  it('环境变量覆盖优先于平台候选', () => {
    const override = 'D:\\tools\\chrome-for-testing\\chrome.exe';
    const result = resolveBrowserExecutable({
      browser: 'chromium',
      platform: 'win32',
      env: {
        ...WIN_ENV,
        YUNA_E2E_CHROMIUM_EXECUTABLE: override,
      },
      exists: (candidate) => candidate === override,
    });
    expect(result.available).toBe(true);
    expect(result.executable).toBe(override);
    expect(result.reason).toBe('ready');
  });

  it('环境变量指向缺失文件时明确不可用', () => {
    const override = 'D:\\missing\\msedge.exe';
    const result = resolveBrowserExecutable({
      browser: 'edge',
      platform: 'win32',
      env: {
        ...WIN_ENV,
        YUNA_E2E_EDGE_EXECUTABLE: override,
      },
      exists: () => false,
    });
    expect(result.available).toBe(false);
    expect(result.executable).toBeUndefined();
    expect(result.reason).toContain('YUNA_E2E_EDGE_EXECUTABLE');
    expect(result.reason).toContain(override);
  });

  it('无浏览器时返回明确跳过原因', () => {
    const plan = planBrowserExecutions({
      browsers: ['chromium', 'edge'],
      platform: 'win32',
      env: WIN_ENV,
      exists: () => false,
    });
    expect(plan.runnable).toEqual([]);
    expect(plan.skipped).toHaveLength(2);
    expect(plan.skipped[0].reason).toContain('browser-unavailable');
    expect(plan.skipped[1].reason).toContain('browser-unavailable');
  });

  it('按请求顺序拆分可执行与跳过浏览器', () => {
    const plan = planBrowserExecutions({
      browsers: ['edge', 'chromium', 'firefox'],
      platform: 'win32',
      env: WIN_ENV,
      exists: (candidate) => candidate === WIN_EDGE,
    });
    expect(plan.runnable).toEqual([
      { browser: 'edge', executable: WIN_EDGE },
    ]);
    expect(plan.skipped.map((item) => item.browser)).toEqual([
      'chromium',
      'firefox',
    ]);
  });

  it('Linux 探测 Chrome 与 Edge 候选路径', () => {
    const linuxChrome = '/usr/bin/google-chrome';
    const linuxEdge = '/usr/bin/microsoft-edge';
    const detected = detectBrowsers({
      browsers: ['chromium', 'edge'],
      platform: 'linux',
      env: {},
      exists: (candidate) =>
        candidate === linuxChrome || candidate === linuxEdge,
    });
    expect(detected.map((item) => item.executable)).toEqual([
      linuxChrome,
      linuxEdge,
    ]);
  });

  it('Windows 通过 LOCALAPPDATA 兜底发现 Edge', () => {
    const localAppData = 'C:\\Users\\e2e\\AppData\\Local';
    const fallbackEdge = path.join(
      localAppData,
      'Microsoft',
      'Edge',
      'Application',
      'msedge.exe',
    );
    const result = resolveBrowserExecutable({
      browser: 'edge',
      platform: 'win32',
      env: {
        'ProgramFiles(x86)': 'C:\\Program Files (x86)',
        ProgramFiles: 'C:\\Program Files',
        LOCALAPPDATA: localAppData,
      },
      exists: (candidate) => candidate === fallbackEdge,
    });
    expect(result.available).toBe(true);
    expect(result.executable).toBe(fallbackEdge);
  });

  it('macOS 探测 Chrome 与 Edge', () => {
    const chrome =
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
    const edge =
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge';
    const detected = detectBrowsers({
      browsers: ['chromium', 'edge'],
      platform: 'darwin',
      env: {},
      exists: (candidate) => candidate === chrome || candidate === edge,
    });
    expect(detected.map((item) => item.executable)).toEqual([chrome, edge]);
  });

  it('默认探测 Chrome 与 Edge', () => {
    const detected = detectBrowsers({
      platform: 'win32',
      env: WIN_ENV,
      exists: () => false,
    });
    expect(detected.map((item) => item.browser)).toEqual([
      'chromium',
      'edge',
    ]);
  });
});
