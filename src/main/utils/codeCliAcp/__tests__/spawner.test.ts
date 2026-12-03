// info CliSpawner 测试：Windows 进程树强杀 / 非 Windows 进程组杀 / 退出等待

import { EventEmitter } from 'node:events';
import { join } from 'node:path';
import type { CliSpawnSpec } from '../../../../shared/types/codeCliAcp';

// info spawn/exec mock 置于工厂内（实现以命名导入绑定，工厂返回值直接替换模块导出）
const spawnMock = jest.fn();
const execMock = jest.fn();
jest.mock('node:child_process', () => ({
  ...jest.requireActual('node:child_process'),
  spawn: (...args: unknown[]) => spawnMock(...args),
  exec: (...args: unknown[]) => execMock(...args),
}));

// info 延迟导入被测模块（确保 mock 生效后再绑定）
import { spawnAcpProcess } from '../spawner';

// info 构造 spawn 规格
function makeSpec(): CliSpawnSpec {
  return { command: 'claude-agent-acp', args: [], env: {}, cwd: 'D:\\ws' };
}

// info 构造可控制退出事件的伪子进程
class FakeChild extends EventEmitter {
  pid = 4321;
  stdout = new EventEmitter();
  stderr = new EventEmitter();
}

describe('spawnAcpProcess', () => {
  let fakeChild: FakeChild;
  let processKillSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    fakeChild = new FakeChild();
    spawnMock.mockImplementation(() => fakeChild);
    processKillSpy = jest.spyOn(process, 'kill').mockImplementation(() => true);
    // info exec 默认实现：立即回调成功（签名兼容 cmd+cb 与 cmd+options+cb 两种形态）
    execMock.mockImplementation((cmd: unknown, cbOrOpts: unknown, maybeCb?: unknown) => {
      const cb = typeof cbOrOpts === 'function' ? cbOrOpts : maybeCb;
      (cb as (e: unknown) => void)(null);
      return {} as never;
    });
  });

  afterEach(() => {
    processKillSpy.mockRestore();
  });

  // info spawn 透传规格：windowsHide + stdio pipe + env 合并；Windows 无 detached（防 DETACHED_PROCESS 盖掉 CREATE_NO_WINDOW 致 shim console 孙进程弹窗）
  it('win32 以 windowsHide/pipe 方式 spawn（无 detached）并合并 env', () => {
    spawnAcpProcess({ ...makeSpec(), env: { ANTHROPIC_MODEL: 'claude-x' } }, 'win32');
    const opts = spawnMock.mock.calls[0]?.[2] as Record<string, unknown>;
    expect(opts).toMatchObject({
      cwd: 'D:\\ws',
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: expect.objectContaining({ ANTHROPIC_MODEL: 'claude-x' }),
    });
    expect(opts.detached).toBeUndefined();
  });

  // info 非 Windows：detached 进程组保留（组杀语义依赖）
  it('非 win32 以 detached/windowsHide 方式 spawn', () => {
    spawnAcpProcess(makeSpec(), 'linux');
    expect(spawnMock).toHaveBeenCalledWith(
      'claude-agent-acp',
      [],
      expect.objectContaining({
        cwd: 'D:\\ws',
        detached: true,
        windowsHide: true,
      }),
    );
  });

  // info Windows：taskkill /PID /T /F 强杀整棵树（windowsHide 防控制台闪窗）
  it('win32 kill 使用 taskkill /PID x /T /F（windowsHide）', async () => {
    const { kill } = spawnAcpProcess(makeSpec(), 'win32');
    const done = kill();
    fakeChild.emit('exit', 0);
    await done;
    expect(execMock).toHaveBeenCalledWith(
      'taskkill /PID 4321 /T /F',
      expect.objectContaining({ windowsHide: true }),
      expect.any(Function),
    );
  });

  // info 非 Windows：kill(-pid) 进程组
  it('非 win32 kill 使用 process.kill(-pid, SIGTERM)', async () => {
    const { kill } = spawnAcpProcess(makeSpec(), 'linux');
    const done = kill();
    fakeChild.emit('exit', 0);
    await done;
    expect(processKillSpy).toHaveBeenCalledWith(-4321, 'SIGTERM');
  });

  // info exit 已发生时 kill 直接完成不重复杀
  it('进程已退出时 kill 不再执行强杀', async () => {
    const { kill } = spawnAcpProcess(makeSpec(), 'win32');
    fakeChild.emit('exit', 0);
    await kill();
    expect(execMock).not.toHaveBeenCalled();
    expect(processKillSpy).not.toHaveBeenCalled();
  });

  // info Windows 批处理 shim（npm 全局 .cmd）：必须经 cmd.exe 包装并启用 verbatimArguments，
  // info 否则 Node 二次加引号会产出畸形命令行（含空格路径 ENOENT / 带引号参数被破坏）
  it('win32 .cmd shim 经 cmd.exe 包装并启用 verbatimArguments', () => {
    spawnAcpProcess(
      { command: 'C:\\Program Files\\nodejs\\opencode.cmd', args: ['acp'], env: {}, cwd: 'D:\\ws' },
      'win32',
    );
    const [command, args, opts] = spawnMock.mock.calls[0] as [string, string[], Record<string, unknown>];
    expect(command.toLowerCase()).toContain('cmd.exe');
    expect(args.slice(0, 3)).toEqual(['/d', '/s', '/c']);
    expect(String(args[3])).toContain('opencode.cmd');
    expect(opts.windowsVerbatimArguments).toBe(true);
  });

  // info 非批处理（.exe / 裸名）不包装：保持直接 spawn，不启用 verbatimArguments
  it('win32 非批处理命令不包装', () => {
    spawnAcpProcess({ ...makeSpec(), command: 'C:\\bin\\claude-agent-acp.exe' }, 'win32');
    const [command, , opts] = spawnMock.mock.calls[0] as [string, string[], Record<string, unknown>];
    expect(command).toBe('C:\\bin\\claude-agent-acp.exe');
    expect(opts.windowsVerbatimArguments).toBeUndefined();
  });

  // info 以下为最终 env 组装用例（ambient 基底剔除 + spec.env 注入层生效）
  describe('最终 env 组装', () => {
    // info 环境快照保存/恢复（防跨用例污染）
    let savedEnv: Record<string, string | undefined>;

    beforeEach(() => {
      savedEnv = {
        PATH: process.env.PATH,
        MISE_DATA_DIR: process.env.MISE_DATA_DIR,
        MISE_URL_REPLACEMENTS: process.env.MISE_URL_REPLACEMENTS,
      };
    });

    afterEach(() => {
      for (const [key, value] of Object.entries(savedEnv)) {
        if (value === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = value;
        }
      }
    });

    // info ambient PATH 剔除：spec.env.PATH 为合成 PATH（已含 ambient 段），避免 Windows 大小写双键
    it('剔除 ambient PATH 与小写 Path 残留，spec.env.PATH 生效', () => {
      process.env.PATH = join('C:', 'ambient');
      spawnAcpProcess(
        { ...makeSpec(), env: { PATH: join('C:', 'shims') + ';' + join('C:', 'ambient') } },
        'win32',
      );
      const env = spawnMock.mock.calls[0][2].env as Record<string, string | undefined>;
      expect(env.PATH).toBe(join('C:', 'shims') + ';' + join('C:', 'ambient'));
      expect(env.Path).toBeUndefined();
    });

    // info spec.env 未携带 PATH 时回退 ambient PATH（防御：子进程始终有 PATH）
    it('spec.env 无 PATH 时回退 ambient PATH', () => {
      process.env.PATH = join('C:', 'ambient');
      spawnAcpProcess({ ...makeSpec(), env: { FOO: '1' } }, 'win32');
      const env = spawnMock.mock.calls[0][2].env as Record<string, string | undefined>;
      expect(env.PATH).toBe(join('C:', 'ambient'));
      expect(env.FOO).toBe('1');
    });

    // info ambient MISE_* 剔除：用户系统 mise 变量不得干扰平台隔离目录
    it('剔除 ambient MISE_*，spec.env 隔离 MISE_* 保留', () => {
      process.env.MISE_DATA_DIR = join('C:', 'user-mise');
      spawnAcpProcess({ ...makeSpec(), env: { MISE_DATA_DIR: join('C:', 'iso-mise') } }, 'win32');
      const env = spawnMock.mock.calls[0][2].env as Record<string, string | undefined>;
      expect(env.MISE_DATA_DIR).toBe(join('C:', 'iso-mise'));
    });

    // info ambient MISE_URL_REPLACEMENTS 剔除：JSON 值运行期对 mise shim 纯有害（panic exit 101）
    it('剔除 ambient MISE_URL_REPLACEMENTS', () => {
      process.env.MISE_URL_REPLACEMENTS = '{"github.com":"mirror"}';
      spawnAcpProcess(makeSpec(), 'win32');
      const env = spawnMock.mock.calls[0][2].env as Record<string, string | undefined>;
      expect(env.MISE_URL_REPLACEMENTS).toBeUndefined();
    });

    // info envMode=system（系统安装）：保留 ambient MISE_*（用户系统 mise 语义），MISE_URL_REPLACEMENTS 仍剔除
    it('envMode=system 保留 ambient MISE_* 且剔除 MISE_URL_REPLACEMENTS', () => {
      process.env.MISE_DATA_DIR = join('C:', 'user-mise');
      process.env.MISE_URL_REPLACEMENTS = '{"github.com":"mirror"}';
      spawnAcpProcess({ ...makeSpec(), envMode: 'system' }, 'win32');
      const env = spawnMock.mock.calls[0][2].env as Record<string, string | undefined>;
      expect(env.MISE_DATA_DIR).toBe(join('C:', 'user-mise'));
      expect(env.MISE_URL_REPLACEMENTS).toBeUndefined();
    });
  });
});
