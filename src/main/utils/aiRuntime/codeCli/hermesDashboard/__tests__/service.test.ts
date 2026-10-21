// info Hermes Dashboard 托管服务单元测试
// info 采用 DSH 托管架构的模块单例 + Mutex 串行化 + abort 取消 + taskkill 进程树终止

import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';

// info 顶层 mock 工厂先于模块体执行，仅返回 jest.fn/实际实现，不引用外部变量（ts-jest 无 hoist）
jest.mock('node:child_process', () => ({
  spawn: jest.fn(),
  execFile: jest.fn(),
}));

// info 控制 hermes 二进制定位：mock node:fs 的 existsSync（mise shim 存在性判断）
jest.mock('node:fs', () => {
  const actual = jest.requireActual('node:fs');
  return { ...actual, existsSync: jest.fn() };
});

jest.mock('../../systemProbe', () => {
  const actual = jest.requireActual('../../systemProbe');
  return { ...actual, probeSystemExecutable: jest.fn() };
});

// info 固定 mise 目录（默认 shim 不存在，强制走 probeSystemExecutable 分支）
jest.mock('../../../../binary/binaryEnv', () => ({
  getMiseShimsDir: () => '/mock/mise/shims',
  getMiseBinDir: () => '/mock/mise/bin',
  getBinaryExecutionEnv: () => ({}),
}));

// info 配置写盘委托：service 层经 operationMutex 调用 configWriter.writeConfigFiles
jest.mock('../../configWriter', () => ({
  writeConfigFiles: jest.fn(),
}));

// info 登录 shell 环境：Hermes home 解析经此读取，测试内避免真实拉起 shell
jest.mock('../../../../shellEnv', () => ({
  getShellEnv: jest.fn(async () => ({})),
}));

// info 状态广播：依赖 electron 窗口集合，测试内隔离
jest.mock('../../../../nodeServer/utils/managedToolStatusBroadcast', () => ({
  broadcastManagedToolStatus: jest.fn(),
}));

// info 被替换依赖的句柄（与 service.ts 引用同一批实例）
import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { probeSystemExecutable } from '../../systemProbe';
import { writeConfigFiles } from '../../configWriter';
import { getShellEnv } from '../../../../shellEnv';
import { getHermesDefaultHome } from '../../hermesHome';
import {
  CodeCli,
  type CliConfigWriteFile,
} from '../../../../../../shared/types/codeCli';
import {
  getHermesDashboardStatus,
  startHermesDashboard,
  stopHermesDashboard,
  writeHermesConfigFiles,
} from '../service';

// info 将被 jest.mock 替换的函数转成 jest.MockedFunction，使 mock 方法具备类型签名
const mockSpawn = spawn as jest.MockedFunction<typeof spawn>;
const mockExecFile = execFile as jest.MockedFunction<typeof execFile>;
const mockExistsSync = existsSync as jest.MockedFunction<typeof existsSync>;
const mockProbeSystemExecutable =
  probeSystemExecutable as jest.MockedFunction<typeof probeSystemExecutable>;
const mockWriteConfigFiles =
  writeConfigFiles as jest.MockedFunction<typeof writeConfigFiles>;
const mockGetShellEnv = getShellEnv as jest.MockedFunction<typeof getShellEnv>;

// info 测试环境缺 AbortSignal.timeout（service.assertHermesReady 依赖），用真实定时器回退补全
if (typeof AbortSignal.timeout !== 'function') {
  AbortSignal.timeout = (ms: number): AbortSignal => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), ms);
    return controller.signal;
  };
}

// info 仿真的可读流（EventEmitter + off/resume，采用 node 子进程 stdout/stderr 行为）
function streamLike(): EventEmitter {
  return Object.assign(new EventEmitter(), { resume: (): void => undefined });
}

// info 仿真的 Hermes 子进程（EventEmitter + stdout/stderr 流 + pid/退出码）
class FakeChild extends EventEmitter {
  stdout = streamLike();
  stderr = streamLike();
  pid: number;
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;

  constructor(pid: number) {
    super();
    this.pid = pid;
  }

  close(code: number | null, signal: NodeJS.Signals | null): void {
    if (this.exitCode !== null || this.signalCode !== null) return;
    this.exitCode = code;
    this.signalCode = signal;
    this.emit('exit', code, signal);
    this.emit('close', code, signal);
  }
}

// info 就绪响应：/api/status 返回含 hermes_home 字段的 JSON
const READY_RESPONSE_TEXT = '{"hermes_home": "/mock/.hermes", "status": "ok"}';

// info 保存原始 fetch 以便每个用例结束还原（环境无 jest.stubGlobal）
const originalFetch = globalThis.fetch;

// info 带超时护栏的 stop：避免任何遗留状态导致 hook 永久挂起
function stopGuarded(): Promise<void> {
  return Promise.race([
    stopHermesDashboard(),
    new Promise<void>((resolve) => setTimeout(resolve, 500)),
  ]);
}

describe('Hermes Dashboard service', () => {
  const children: FakeChild[] = [];

  beforeEach(async () => {
    jest.useRealTimers();
    jest.resetAllMocks();
    children.length = 0;
    // info 默认 shim 不存在 → resolveRuntime 走 system 分支
    mockExistsSync.mockReturnValue(false);
    mockProbeSystemExecutable.mockResolvedValue('/usr/local/bin/hermes');
    // info 默认配置写盘成功
    mockWriteConfigFiles.mockResolvedValue({ ok: true });
    // info 登录 shell 环境（resetAllMocks 会清空 mock 实现，此处补回）
    mockGetShellEnv.mockResolvedValue({});
    mockExecFile.mockImplementation((_file, args, _opts, cb) => {
      // info 仅关闭真正仍在运行的子进程：exitCode/signalCode 任一已置位即为已退出
      const active = children.find(
        (child) => child.exitCode === null && child.signalCode === null,
      );
      if (active) {
        queueMicrotask(() =>
          active.close(
            null,
            Array.isArray(args) && args.includes('/F') ? 'SIGKILL' : 'SIGTERM',
          ),
        );
      }
      cb?.(null, '', '');
      return undefined as unknown as ChildProcess;
    });
    mockSpawn.mockImplementation(
      (_file, _args, _opts) => undefined as unknown as ChildProcess,
    );

    globalThis.fetch = (async () => ({
      status: 200,
      text: async () => READY_RESPONSE_TEXT,
    })) as unknown as typeof fetch;

    jest
      .spyOn(process, 'kill')
      .mockImplementation(((pid: number, signal?: NodeJS.Signals): boolean => {
        // info 将负 pid（进程组）终止落到对应仿真子进程，使其发出 close 让 waitForTermination 收敛
        const child = children.find((candidate) => -candidate.pid === pid);
        if (child) queueMicrotask(() => child.close(null, signal ?? 'SIGTERM'));
        return true;
      }) as typeof process.kill);
  });

  afterEach(async () => {
    jest.useRealTimers();
    await stopGuarded();
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  // info 生成一个健康检查就绪的子进程（fetch 返回含 hermes_home 字段）
  function readyChild(): FakeChild {
    const child = new FakeChild(43000 + children.length);
    children.push(child);
    mockSpawn.mockImplementationOnce(() => child as unknown as ChildProcess);
    return child;
  }

  it('system 兜底：shim 不存在时经 probeSystemExecutable 定位并注入 mise env', async () => {
    readyChild();
    const result = await startHermesDashboard();

    expect(result).toEqual({ success: true, url: expect.stringContaining('127.0.0.1') });
    expect(mockProbeSystemExecutable).toHaveBeenCalledWith('hermes');
    const [spawnPath, spawnArgs, spawnOpts] = mockSpawn.mock.calls[0];
    expect(spawnPath).toBe('/usr/local/bin/hermes');
    expect(spawnArgs).toEqual([
      'dashboard',
      '--host',
      '127.0.0.1',
      '--port',
      expect.any(String),
      '--no-open',
    ]);
    const opts = spawnOpts as { cwd: string; env: NodeJS.ProcessEnv };
    // info cwd 与 HERMES_HOME 均为解析后的 Hermes home（配置写盘的同一目录）
    expect(opts.cwd).toBe(getHermesDefaultHome());
    expect(opts.env.HERMES_HOME).toBe(getHermesDefaultHome());
    expect(opts.env).toHaveProperty('UV_PYTHON_DOWNLOADS', 'never');
    expect(opts.env.PATH).toContain('/mock/mise/shims');
    expect(opts.env.PATH).toContain('/mock/mise/bin');
    expect(getHermesDashboardStatus()).toEqual({
      status: 'running',
      url: expect.stringContaining('127.0.0.1'),
    });
  });

  it('shim 优先：mise shim 存在时直接使用 shim 路径，不再探测系统 PATH', async () => {
    mockExistsSync.mockReturnValue(true);
    readyChild();
    const result = await startHermesDashboard();

    expect(result.success).toBe(true);
    const shimName = process.platform === 'win32' ? 'hermes.exe' : 'hermes';
    expect(mockSpawn.mock.calls[0][0]).toBe(join('/mock/mise/shims', shimName));
    expect(mockProbeSystemExecutable).not.toHaveBeenCalled();
  });

  it('未安装：shim 与系统 PATH 均无 hermes 时归类 not_installed 且不拉起进程', async () => {
    mockProbeSystemExecutable.mockResolvedValue(null);
    const result = await startHermesDashboard();

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.reason).toBe('not_installed');
      expect(result.message).toContain('Hermes 未安装');
    }
    expect(mockSpawn).not.toHaveBeenCalled();
    expect(getHermesDashboardStatus().status).toBe('error');
  });

  it('依赖缺失：stderr 输出 fastapi/uvicorn 特征时归类 dashboard_dependencies_missing', async () => {
    const child = new FakeChild(43010);
    children.push(child);
    mockSpawn.mockImplementationOnce(() => {
      queueMicrotask(() =>
        child.stderr.emit(
          'data',
          Buffer.from(
            'Hermes web ui requires the following missing packages: fastapi, uvicorn\n',
          ),
        ),
      );
      queueMicrotask(() => child.close(1, null));
      return child as unknown as ChildProcess;
    });

    const result = await startHermesDashboard();

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.reason).toBe('dashboard_dependencies_missing');
    }
    expect(getHermesDashboardStatus().status).toBe('error');
  });

  it('就绪前退出：非依赖缺失的其他退出归类 startup_failed 并脱敏诊断', async () => {
    const child = new FakeChild(43011);
    children.push(child);
    mockSpawn.mockImplementationOnce(() => {
      queueMicrotask(() =>
        child.stderr.emit('data', Buffer.from('Authorization: Bearer sk-hermes-secret\n')),
      );
      queueMicrotask(() => child.close(1, null));
      return child as unknown as ChildProcess;
    });

    const result = await startHermesDashboard();

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.reason).toBe('startup_failed');
      expect(result.message).not.toContain('sk-hermes-secret');
    }
  });

  it('健康检查字段校验：/api/status 返回 200 但缺 hermes_home 字段判定未就绪', async () => {
    globalThis.fetch = (async () => ({
      status: 200,
      text: async () => '{"status": "ok"}',
    })) as unknown as typeof fetch;
    const child = new FakeChild(43012);
    children.push(child);
    mockSpawn.mockImplementationOnce(() => {
      // info 服务持续运行但健康响应缺归属字段 → 轮询不通过，直到子进程退出触发失败
      queueMicrotask(() => child.close(0, null));
      return child as unknown as ChildProcess;
    });

    const result = await startHermesDashboard();

    expect(result.success).toBe(false);
    if (!result.success) expect(result.reason).toBe('startup_failed');
  });

  it('running 幂等：已运行直接复用现有 URL，不重复 spawn', async () => {
    readyChild();
    const first = await startHermesDashboard();
    expect(first.success).toBe(true);

    mockSpawn.mockClear();
    const second = await startHermesDashboard();
    expect(second).toEqual(first);
    expect(mockSpawn).not.toHaveBeenCalled();
  });

  it('多个并发启动串行化为单个子进程', async () => {
    readyChild();
    const [first, second] = await Promise.all([
      startHermesDashboard(),
      startHermesDashboard(),
    ]);

    expect(first.success).toBe(true);
    expect(second).toEqual(first);
    expect(mockSpawn).toHaveBeenCalledTimes(1);
  });

  it('stop 优雅终止：taskkill /T 后子进程退出并置 stopped', async () => {
    readyChild();
    const started = await startHermesDashboard();
    expect(started.success).toBe(true);

    await stopHermesDashboard();

    expect(mockExecFile).toHaveBeenCalledWith(
      'taskkill',
      expect.arrayContaining(['/T']),
      expect.anything(),
      expect.anything(),
    );
    expect(getHermesDashboardStatus()).toEqual({ status: 'stopped' });
  });

  it('stop 强杀兜底：优雅停止超时后走 taskkill /T /F 强制终止', async () => {
    jest.useFakeTimers();
    // info 优雅阶段 taskkill 不触发 close，仅 /F 强制阶段触发
    mockExecFile.mockImplementation((_file, args, _opts, cb) => {
      if (Array.isArray(args) && args.includes('/F')) {
        const active = children.find(
          (child) => child.exitCode === null && child.signalCode === null,
        );
        if (active) {
          queueMicrotask(() => active.close(null, 'SIGKILL'));
        }
      }
      cb?.(null, '', '');
      return undefined as unknown as ChildProcess;
    });

    const child = new FakeChild(43020);
    children.push(child);
    mockSpawn.mockImplementationOnce(() => child as unknown as ChildProcess);
    const started = await startHermesDashboard();
    expect(started.success).toBe(true);

    const stopPromise = stopHermesDashboard();
    // info 越过优雅停止 3s 超时，触发强杀分支
    await jest.advanceTimersByTimeAsync(3000 + 50);
    await stopPromise;
    jest.useRealTimers();

    expect(mockExecFile).toHaveBeenCalledWith(
      'taskkill',
      expect.arrayContaining(['/F', '/T']),
      expect.anything(),
      expect.anything(),
    );
    expect(getHermesDashboardStatus()).toEqual({ status: 'stopped' });
  });

  it('启动中 abort：取消归类 cancelled 且不残留运行状态', async () => {
    const child = new FakeChild(43030);
    children.push(child);
    mockSpawn.mockImplementationOnce(() => child as unknown as ChildProcess);

    // info 发起启动但健康检查轮询期间不就绪（fetch 保持 200 无字段），随后触发 stop 取消
    globalThis.fetch = (async () => ({
      status: 200,
      text: async () => '{"status": "pending"}',
    })) as unknown as typeof fetch;

    const starting = startHermesDashboard();
    await new Promise((resolve) => setTimeout(resolve, 30));
    await stopHermesDashboard();
    const result = await starting;

    expect(result.success).toBe(false);
    if (!result.success) expect(result.reason).toBe('cancelled');
    expect(getHermesDashboardStatus()).toEqual({ status: 'stopped' });
  });

  // info ====== writeHermesConfigFiles：配置写入与 Dashboard 启停共用 operationMutex ======

  it('writeHermesConfigFiles 委托 configWriter 以 HERMES 目标写盘并透传成功结果', async () => {
    const files: CliConfigWriteFile[] = [
      { target: 'hermes-config', content: 'model:\n  provider: custom\n' },
      { target: 'hermes-env', content: 'YUAN_HERMES_API_KEY=sk-test\n' },
    ];
    mockWriteConfigFiles.mockResolvedValueOnce({ ok: true });

    const result = await writeHermesConfigFiles(files);

    expect(result).toEqual({ ok: true });
    expect(mockWriteConfigFiles).toHaveBeenCalledWith(CodeCli.HERMES, files);
  });

  it('writeHermesConfigFiles 透传底层写盘失败结果', async () => {
    mockWriteConfigFiles.mockResolvedValueOnce({ ok: false, message: '磁盘写入失败' });

    const result = await writeHermesConfigFiles([
      { target: 'hermes-env', content: 'A=1\n' },
    ]);

    expect(result).toEqual({ ok: false, message: '磁盘写入失败' });
  });

  it('互斥：writeHermesConfigFiles 持有锁期间 start 不拉起子进程，写盘完成后再启动', async () => {
    readyChild();
    let releaseWrite!: () => void;
    mockWriteConfigFiles.mockReturnValueOnce(
      new Promise((resolve) => {
        releaseWrite = () => resolve({ ok: true });
      }),
    );

    const writing = writeHermesConfigFiles([
      { target: 'hermes-config', content: 'x: 1\n' },
    ]);
    // info 等 write 先拿到互斥锁，随后 start 只能排队等待
    await new Promise((resolve) => setTimeout(resolve, 10));
    const starting = startHermesDashboard();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(mockSpawn).not.toHaveBeenCalled();

    releaseWrite();
    const [writeResult, startResult] = await Promise.all([writing, starting]);

    expect(writeResult).toEqual({ ok: true });
    expect(startResult.success).toBe(true);
    expect(mockSpawn).toHaveBeenCalledTimes(1);
    expect(getHermesDashboardStatus().status).toBe('running');
  });

  it('互斥：writeHermesConfigFiles 与 stop 串行，stop 等待写盘完成才终止进程', async () => {
    readyChild();
    const started = await startHermesDashboard();
    expect(started.success).toBe(true);

    let releaseWrite!: () => void;
    mockWriteConfigFiles.mockReturnValueOnce(
      new Promise((resolve) => {
        releaseWrite = () => resolve({ ok: true });
      }),
    );

    const writing = writeHermesConfigFiles([
      { target: 'hermes-env', content: 'A=1\n' },
    ]);
    await new Promise((resolve) => setTimeout(resolve, 10));
    const stopping = stopHermesDashboard();
    await new Promise((resolve) => setTimeout(resolve, 10));
    // info 写盘持有互斥锁，stop 排队未执行 taskkill
    expect(mockExecFile).not.toHaveBeenCalled();

    releaseWrite();
    await Promise.all([writing, stopping]);

    expect(getHermesDashboardStatus()).toEqual({ status: 'stopped' });
  });
});
