// info 外部工具启动核心（Trae/VS Code/终端等 spawn 链路）单测：
// info 重点回归 Windows shell 模式下含空格命令/参数的引号处理与启动失败显式上报
import { EventEmitter } from 'node:events';

// info 隔离真实子进程：spawn 全部走 mock，按首个参数分发行为
const spawnMock = jest.fn();
jest.mock('node:child_process', () => ({
  spawn: (...args: unknown[]) => spawnMock(...args),
}));

import {
  spawnDetached,
  commandExists,
  launchExternalTerminal,
  EDITOR_CLI_CANDIDATES,
} from '../externalToolLaunchCore';

/** 构造可控假子进程（EventEmitter + unref 桩） */
function makeFakeChild(): EventEmitter & { unref: jest.Mock } {
  const child = new EventEmitter() as EventEmitter & { unref: jest.Mock };
  child.unref = jest.fn();
  return child;
}

/** 读取 spawn 最近一次调用的 (command, args) */
function lastSpawnCall(): { command: string; args: string[]; options: Record<string, unknown> } {
  const call = spawnMock.mock.calls[spawnMock.mock.calls.length - 1] as [
    string,
    string[],
    Record<string, unknown>,
  ];
  return { command: call[0], args: call[1], options: call[2] };
}

// info process.platform 为值属性（无 getter），用 defineProperty 打桩并在用例后还原
const originalPlatformDescriptor = Object.getOwnPropertyDescriptor(process, 'platform');

/** 临时替换 process.platform（child_process 平台分支依赖） */
function setPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', { value: platform, configurable: true });
}

beforeEach(() => {
  spawnMock.mockReset();
});

afterEach(() => {
  if (originalPlatformDescriptor) {
    Object.defineProperty(process, 'platform', originalPlatformDescriptor);
  }
});

describe('spawnDetached Windows shell 模式', () => {
  beforeEach(() => {
    setPlatform('win32');
  });

  it('命令含空格时整体加引号（Trae CN 默认安装路径场景）', async () => {
    spawnMock.mockImplementation(() => {
      const c = makeFakeChild();
      queueMicrotask(() => c.emit('spawn'));
      return c;
    });

    const ok = await spawnDetached('C:\\Users\\u\\AppData\\Local\\Programs\\Trae CN\\Trae CN.exe', ['D:\\ws'], 'D:\\ws');

    expect(ok).toBe(true);
    const { command, args, options } = lastSpawnCall();
    // info 关键回归：cmd /d /s /c 在首个空格截断命令，命令必须带引号
    expect(command).toBe('"C:\\Users\\u\\AppData\\Local\\Programs\\Trae CN\\Trae CN.exe"');
    expect(args).toEqual(['D:\\ws']);
    expect(options.shell).toBe(true);
  });

  it('参数含空格时加引号、命令不含空格时保持原样', async () => {
    spawnMock.mockImplementation(() => {
      const c = makeFakeChild();
      queueMicrotask(() => c.emit('spawn'));
      return c;
    });

    await spawnDetached('D:\\Trae\\Trae.exe', ['D:\\my projects\\demo'], 'D:\\Trae');

    const { command, args } = lastSpawnCall();
    expect(command).toBe('D:\\Trae\\Trae.exe');
    expect(args).toEqual(['"D:\\my projects\\demo"']);
  });

  it('spawn 事件触发时解析 true 并 unref 分离进程', async () => {
    // info 用对象容器持有子进程（闭包内赋值不参与 TS 控制流收窄，避免 null→never 误报）
    const created: { child: (EventEmitter & { unref: jest.Mock }) | null } = { child: null };
    spawnMock.mockImplementation(() => {
      const c = makeFakeChild();
      created.child = c;
      queueMicrotask(() => c.emit('spawn'));
      return c;
    });
    await expect(spawnDetached('code', ['-n', 'D:\\ws'], 'D:\\ws')).resolves.toBe(true);
    expect(created.child?.unref).toHaveBeenCalled();
  });

  it('spawn 失败（error 事件）时解析 false 而非静默假成功', async () => {
    spawnMock.mockImplementation(() => {
      const c = makeFakeChild();
      queueMicrotask(() => c.emit('error', new Error('ENOENT')));
      return c;
    });

    await expect(spawnDetached('missing-tool', [], 'D:\\ws')).resolves.toBe(false);
  });
});

describe('spawnDetached POSIX 非 shell 模式', () => {
  beforeEach(() => {
    setPlatform('darwin');
  });

  it('命令与参数均不加引号（argv 直传无需 shell 转义）', async () => {
    spawnMock.mockImplementation(() => {
      const c = makeFakeChild();
      queueMicrotask(() => c.emit('spawn'));
      return c;
    });

    await spawnDetached('/Applications/Trae CN.app/Trae', ['/tmp/some dir'], '/tmp');

    const { command, args, options } = lastSpawnCall();
    expect(command).toBe('/Applications/Trae CN.app/Trae');
    expect(args).toEqual(['/tmp/some dir']);
    expect(options.shell).toBe(false);
  });
});

describe('commandExists', () => {
  it('Windows 用 where 检测且 exit 0 视为存在', async () => {
    setPlatform('win32');
    spawnMock.mockImplementation(() => {
      const c = makeFakeChild();
      queueMicrotask(() => c.emit('close', 0));
      return c;
    });

    await expect(commandExists('trae')).resolves.toBe(true);
    expect(lastSpawnCall().command).toBe('where');
  });

  it('检测命令 exit 非 0 视为不存在', async () => {
    setPlatform('win32');
    spawnMock.mockImplementation(() => {
      const c = makeFakeChild();
      queueMicrotask(() => c.emit('close', 1));
      return c;
    });

    await expect(commandExists('trae')).resolves.toBe(false);
  });
});

describe('launchExternalTerminal', () => {
  it('Windows：wt 可用时优先 wt 打开工作区目录', async () => {
    setPlatform('win32');
    spawnMock.mockImplementation((command: string) => {
      const c = makeFakeChild();
      // info where 检测命令返回 0（存在），其余视为启动成功
      queueMicrotask(() => c.emit(command === 'where' ? 'close' : 'spawn', command === 'where' ? 0 : undefined));
      return c;
    });

    await expect(launchExternalTerminal('D:\\ws')).resolves.toBe(true);
    const { command, args } = lastSpawnCall();
    expect(command).toBe('wt');
    expect(args).toEqual(['-d', 'D:\\ws']);
  });

  it('Windows：wt 不可用时回退 PowerShell 且不返回假成功', async () => {
    setPlatform('win32');
    spawnMock.mockImplementation((command: string) => {
      const c = makeFakeChild();
      if (command === 'where') {
        queueMicrotask(() => c.emit('close', 1));
      } else {
        queueMicrotask(() => c.emit('spawn'));
      }
      return c;
    });

    await expect(launchExternalTerminal('D:\\ws')).resolves.toBe(true);
    expect(lastSpawnCall().command).toBe('powershell.exe');
  });

  it('Windows：wt 与 PowerShell 均启动失败时显式返回 false', async () => {
    setPlatform('win32');
    spawnMock.mockImplementation(() => {
      const c = makeFakeChild();
      queueMicrotask(() => c.emit('error', new Error('boom')));
      return c;
    });

    await expect(launchExternalTerminal('D:\\ws')).resolves.toBe(false);
  });
});

describe('EDITOR_CLI_CANDIDATES 契约', () => {
  it('Trae 走独立分支，候选表仅覆盖 VS Code 系 CLI', () => {
    expect(EDITOR_CLI_CANDIDATES.trae).toBeUndefined();
    expect(EDITOR_CLI_CANDIDATES.vscode).toEqual(['code']);
    expect(EDITOR_CLI_CANDIDATES.cursor).toEqual(['cursor']);
  });
});
