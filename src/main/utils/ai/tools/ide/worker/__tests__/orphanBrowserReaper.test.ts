// info 孤儿浏览器回收器测试：受管 profile 边界校验、owner 存活判定与回收动作
// info 进程枚举依赖操作系统探测，故以可注入依赖（枚举/杀进程/删目录）驱动测试
// info 用例不真实杀进程、不真实删目录：所有副作用均由记录调用的替身承担

import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import {
  managedProfileRoot,
  parsePosixCommList,
  parsePosixProcessList,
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
    // info ps/CIM 探测失败时应静默降级，不阻断业务流程
    const originalPlatform = process.platform;
    Object.defineProperty(process, 'platform', { value: 'linux', configurable: true });
    try {
      /** 注入抛错的 ps 执行器，模拟命令不可用 */
      const failingPs = async (): Promise<string> => {
        throw new Error('ps 不可用');
      };
      await expect(reapOrphanBrowsers({ runPs: failingPs })).resolves.toBe(0);
    } finally {
      Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true });
    }
  });
});

describe('POSIX ps 输出解析', () => {
  it('解析 pid/ppid/镜像与完整命令行（含 --user-data-dir 与空格路径行）', () => {
    /** 含空格路径的 args 行（宽松切分后镜像只取首个空白前 token） */
    const spacedLine = '  999   800 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --flag=1';
    const parsed = parsePosixProcessList(
      '  4321   1234 /opt/chrome/chrome /opt/chrome/chrome --user-data-dir=/tmp/omp-chrome-profile-abc\n' + spacedLine,
    );
    expect(parsed).toHaveLength(2);
    expect(parsed[0]?.pid).toBe(4321);
    expect(parsed[0]?.parentPid).toBe(1234);
    expect(parsed[0]?.executablePath).toBe('/opt/chrome/chrome');
    expect(parsed[0]?.commandLine).toContain('--user-data-dir=/tmp/omp-chrome-profile-abc');
    // info args 首列按首个空白切分，命令行仍保留完整文本供 user-data-dir 提取
    expect(parsed[1]?.commandLine).toBe(spacedLine.slice(spacedLine.indexOf('/') === 0 ? 0 : spacedLine.indexOf('/')));
    expect(parsed[1]?.executablePath).toBe('/Applications/Google');
  });

  it('表头行、空行与非数字行被忽略', () => {
    const text = [
      '  PID  PPID COMMAND',
      '',
      '   ',
      'not-a-process-line',
    ].join('\n');
    expect(parsePosixProcessList(text)).toEqual([]);
  });

  it('非浏览器进程行同样保留解析结果（过滤由枚举层负责）', () => {
    const parsed = parsePosixProcessList('   12     1 /usr/sbin/sshd -D');
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.executablePath).toBe('/usr/sbin/sshd');
  });
});

describe('POSIX comm 镜像路径解析', () => {
  it('comm 为末列时保留含空格的完整镜像路径', () => {
    const commByPid = parsePosixCommList(
      ' 555   111 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    );
    expect(commByPid.get(555)).toBe('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
  });

  it('僵尸进程无 comm 值时不产生映射', () => {
    const commByPid = parsePosixCommList('  99     1');
    expect(commByPid.size).toBe(0);
  });
});

describe('POSIX 枚举分支', () => {
  it('非 Windows 平台经 ps 枚举并只回收受管 Chromium（comm 短名命中）', async () => {
    /** 临时目录内的受管 profile 目录 */
    const profileDir = join(tmpdir(), 'omp-chrome-profile-posix');
    /** ps 双查询宽输出（comm 截断为短名 + 无关 sshd 行） */
    const psText = ' 555   111 chrome /opt/chrome/chrome --user-data-dir=' + profileDir;
    const psCommText = ' 555   111 chrome';
    /** 替身依赖 */
    const fake = createFakeDeps({
      platform: 'linux',
      runPs: async (args: string[]) => (args[1]?.includes('args=') ? psText : psCommText),
    });
    await expect(reapOrphanBrowsers(fake.deps)).resolves.toBe(1);
    expect(fake.killed).toEqual([555]);
    expect(fake.removed).toEqual([resolve(profileDir)]);
  });

  it('comm 含空格的完整镜像路径仍可命中受管可执行名', async () => {
    /** 临时目录内的受管 profile 目录 */
    const profileDir = join(tmpdir(), 'omp-chrome-profile-mac');
    /** 替身依赖 */
    const fake = createFakeDeps({
      platform: 'darwin',
      runPs: async (args: string[]) =>
        args[1]?.includes('args=')
          ? ' 777   222 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --user-data-dir=' + profileDir
          : ' 777   222 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    });
    await expect(reapOrphanBrowsers(fake.deps)).resolves.toBe(1);
    expect(fake.killed).toEqual([777]);
    expect(fake.removed).toEqual([resolve(profileDir)]);
  });

  it('非受管镜像路径在枚举层被过滤', async () => {
    /** 替身依赖 */
    const fake = createFakeDeps({
      platform: 'linux',
      runPs: async (args: string[]) =>
        args[1]?.includes('args=') ? '  12     1 sshd /usr/sbin/sshd -D' : '  12     1 sshd',
    });
    await expect(reapOrphanBrowsers(fake.deps)).resolves.toBe(0);
    expect(fake.killed).toEqual([]);
    expect(fake.removed).toEqual([]);
  });

  it('ps 命令执行失败时返回 0 且不杀进程', async () => {
    /** 替身依赖 */
    const fake = createFakeDeps({
      platform: 'linux',
      runPs: async () => {
        throw new Error('ps 不可用');
      },
    });
    await expect(reapOrphanBrowsers(fake.deps)).resolves.toBe(0);
    expect(fake.killed).toEqual([]);
    expect(fake.removed).toEqual([]);
  });
});
