// info 孤儿浏览器回收器测试：受管 profile 边界校验、owner 存活判定与回收动作
// info 进程枚举依赖操作系统探测，故以可注入依赖（枚举/杀进程/删目录）驱动测试
// info 用例不真实杀进程、不真实删目录：所有副作用均由记录调用的替身承担

import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import {
  managedProfileRoot,
  reapOrphanBrowsers,
  type BrowserProcessInfo,
  type OrphanReaperDependencies,
} from '../orphanBrowserReaper';

/** 受管 Chromium 镜像路径（替身用） */
const MANAGED_EXECUTABLE = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

/** 非 Chromium 镜像路径（替身用） */
const FOREIGN_EXECUTABLE = 'C:\\Tools\\notepad.exe';

/** 替身依赖集合 */
interface FakeDeps {
  /** 注入给回收器的依赖 */
  deps: Partial<OrphanReaperDependencies>;
  /** 被终止的进程 pid */
  killed: number[];
  /** 被删除的目录 */
  removed: string[];
}

/** 构造记录型替身依赖（不触碰真实进程与真实磁盘） */
function createFakeDeps(overrides: Partial<OrphanReaperDependencies> = {}): FakeDeps {
  /** 被终止的进程 pid 列表 */
  const killed: number[] = [];
  /** 被删除的目录列表 */
  const removed: string[] = [];
  /** 注入依赖集合 */
  const deps: Partial<OrphanReaperDependencies> = {
    listProcesses: async () => [],
    isProcessAlive: () => false,
    killProcessTree: async (pid: number) => {
      killed.push(pid);
    },
    removeDir: (dirPath: string) => {
      removed.push(dirPath);
    },
    tmpRoot: resolve(tmpdir()),
    ...overrides,
  };
  return { deps, killed, removed };
}

/** 构造浏览器进程记录 */
function makeProcess(overrides: Partial<BrowserProcessInfo> = {}): BrowserProcessInfo {
  return {
    pid: 4321,
    parentPid: 1234,
    commandLine: '',
    executablePath: MANAGED_EXECUTABLE,
    ...overrides,
  };
}

describe('受管 profile 根目录', () => {
  it('以临时目录与受管 profile 前缀组成', () => {
    expect(managedProfileRoot()).toBe(join(tmpdir(), 'omp-chrome-profile-'));
    expect(managedProfileRoot()).toContain('omp-chrome-profile-');
  });
});

describe('reapOrphanBrowsers', () => {
  it('临时目录内的受管 profile 会被回收（终止进程树并删除目录）', async () => {
    /** 临时目录内的受管 profile 目录 */
    const profileDir = join(tmpdir(), 'omp-chrome-profile-unit');
    /** 替身依赖 */
    const fake = createFakeDeps({
      listProcesses: async () => [
        makeProcess({
          pid: 555,
          parentPid: 111,
          commandLine: `"C:\\chrome.exe" --user-data-dir="${profileDir}"`,
        }),
      ],
    });
    await expect(reapOrphanBrowsers(fake.deps)).resolves.toBe(1);
    expect(fake.killed).toEqual([555]);
    expect(fake.removed).toEqual([resolve(profileDir)]);
  });

  it('临时目录之外的受管前缀目录不会被删除且进程不会被终止', async () => {
    /** 临时目录之外的受管前缀目录 */
    const outsideDir = 'D:\\omp-chrome-profile-backup';
    /** 替身依赖 */
    const fake = createFakeDeps({
      listProcesses: async () => [
        makeProcess({
          pid: 666,
          parentPid: 222,
          commandLine: `"C:\\chrome.exe" --user-data-dir="${outsideDir}"`,
        }),
      ],
    });
    await expect(reapOrphanBrowsers(fake.deps)).resolves.toBe(0);
    expect(fake.killed).toEqual([]);
    expect(fake.removed).toEqual([]);
  });

  it('受管前缀出现在其它路径段时不命中', async () => {
    /** 前缀只出现在中间路径段的目录 */
    const nestedOutside = 'D:\\omp-chrome-profile-backup\\profile';
    /** 前缀位于临时目录二级子目录下的目录 */
    const nestedInside = join(tmpdir(), 'nested', 'omp-chrome-profile-unit');
    /** 替身依赖 */
    const fake = createFakeDeps({
      listProcesses: async () => [
        makeProcess({
          pid: 777,
          parentPid: 333,
          commandLine: `"C:\\chrome.exe" --user-data-dir="${nestedOutside}"`,
        }),
        makeProcess({
          pid: 888,
          parentPid: 444,
          commandLine: `"C:\\chrome.exe" --user-data-dir="${nestedInside}"`,
        }),
      ],
    });
    await expect(reapOrphanBrowsers(fake.deps)).resolves.toBe(0);
    expect(fake.killed).toEqual([]);
    expect(fake.removed).toEqual([]);
  });

  it('取不到可执行文件路径时跳过该进程', async () => {
    /** 临时目录内的受管 profile 目录 */
    const profileDir = join(tmpdir(), 'omp-chrome-profile-unit');
    /** 替身依赖 */
    const fake = createFakeDeps({
      listProcesses: async () => [
        makeProcess({
          pid: 999,
          parentPid: 555,
          commandLine: `"C:\\chrome.exe" --user-data-dir="${profileDir}"`,
          executablePath: '',
        }),
      ],
    });
    await expect(reapOrphanBrowsers(fake.deps)).resolves.toBe(0);
    expect(fake.killed).toEqual([]);
    expect(fake.removed).toEqual([]);
  });

  it('可执行文件不是 Chromium 时跳过该进程', async () => {
    /** 临时目录内的受管 profile 目录 */
    const profileDir = join(tmpdir(), 'omp-chrome-profile-unit');
    /** 替身依赖 */
    const fake = createFakeDeps({
      listProcesses: async () => [
        makeProcess({
          pid: 1010,
          parentPid: 666,
          commandLine: `"C:\\chrome.exe" --user-data-dir="${profileDir}"`,
          executablePath: FOREIGN_EXECUTABLE,
        }),
      ],
    });
    await expect(reapOrphanBrowsers(fake.deps)).resolves.toBe(0);
    expect(fake.killed).toEqual([]);
    expect(fake.removed).toEqual([]);
  });

  it('owner 进程存活时不回收', async () => {
    /** 临时目录内的受管 profile 目录 */
    const profileDir = join(tmpdir(), 'omp-chrome-profile-unit');
    /** 替身依赖 */
    const fake = createFakeDeps({
      isProcessAlive: () => true,
      listProcesses: async () => [
        makeProcess({
          pid: 1111,
          parentPid: 777,
          commandLine: `"C:\\chrome.exe" --user-data-dir="${profileDir}"`,
        }),
      ],
    });
    await expect(reapOrphanBrowsers(fake.deps)).resolves.toBe(0);
    expect(fake.killed).toEqual([]);
    expect(fake.removed).toEqual([]);
  });

  it('进程枚举失败时返回 0 且不抛出', async () => {
    /** 替身依赖 */
    const fake = createFakeDeps({
      listProcesses: async () => {
        throw new Error('枚举失败');
      },
    });
    await expect(reapOrphanBrowsers(fake.deps)).resolves.toBe(0);
    expect(fake.killed).toEqual([]);
    expect(fake.removed).toEqual([]);
  });

  it('探测失败时返回 0 且不抛出', async () => {
    // info 非 Windows 环境或 CIM 不可用时应静默降级
    const originalPlatform = process.platform;
    Object.defineProperty(process, 'platform', { value: 'linux', configurable: true });
    try {
      await expect(reapOrphanBrowsers()).resolves.toBe(0);
    } finally {
      Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true });
    }
  });
});
