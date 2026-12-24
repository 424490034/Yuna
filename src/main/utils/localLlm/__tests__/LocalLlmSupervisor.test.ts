/**
 * LocalLlmSupervisor 定向测试。
 *
 * 使用真实子进程运行测试专用假引擎，覆盖成功启动、握手超时、健康失败、能力校验失败、
 * 并发 singleflight、快速切换、切换失败回退、运行中崩溃、退出清理、活锁接管与死锁清理。
 *
 * @jest-environment node
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  LOCAL_LLM_ENV_DATA_DIR,
  LOCAL_LLM_ENV_TOKEN,
  LOCAL_LLM_UNAVAILABLE_MESSAGE,
  type LocalLlmSnapshot,
} from '../../../../shared/localLlm/contracts';
import { validateLocalLlmSnapshot } from '../../../../shared/localLlm/validation';
import { LocalLlmSupervisor } from '../LocalLlmSupervisor';
import type {
  LocalLlmSupervisorLogEntry,
  LocalLlmSupervisorModuleSource,
  LocalLlmSupervisorOperationResult,
  LocalLlmSupervisorOptions,
  LocalLlmSupervisorTimings,
} from '../LocalLlmSupervisor';
import { LocalLlmProcessTree } from '../LocalLlmProcessTree';
import type { LocalLlmProcessTreeStartInput } from '../LocalLlmProcessTree';
import { LOCAL_LLM_STARTUP_LOCK_FILE_NAME } from '../LocalLlmStartupLock';

jest.setTimeout(60000);

// 测试专用假引擎脚本路径
const fakeScriptPath = join(__dirname, 'helpers', 'localLlmFakeModule.cjs');

// 测试工作目录
let workDir = '';

// 假引擎 pid 日志路径
let pidLogPath = '';

// 假引擎请求日志路径
let requestLogPath = '';

// 启动锁文件路径
let lockFilePath = '';

// 每个用例创建并需要清理的监督器
const supervisors: LocalLlmSupervisor[] = [];

// 用例中直接启动、需要兜底清理的子进程
const extraChildren: ChildProcess[] = [];

// 每条 pid 日志记录
interface PidLogEntry {
  // 引擎自身 pid
  pid?: number;
  // 孙进程 pid
  grandchildPid?: number;
  // 引擎收到的 argv
  argv?: string[];
  // argv 中是否出现令牌
  tokenInArgv?: boolean;
}

// 等待指定毫秒
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// 轮询直到条件成立或超时
async function waitFor(
  predicate: () => boolean | Promise<boolean>,
  timeoutMs = 8000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) {
      return;
    }
    await sleep(20);
  }
  throw new Error('waitFor timed out');
}

// 读取假引擎写入的 pid 日志
async function readPidEntries(): Promise<PidLogEntry[]> {
  let raw = '';
  try {
    raw = await fs.readFile(pidLogPath, 'utf8');
  } catch {
    return [];
  }
  return raw
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as PidLogEntry);
}

// 读取所有已记录的引擎 pid
async function readEnginePids(): Promise<number[]> {
  return (await readPidEntries())
    .map((entry) => entry.pid)
    .filter((pid): pid is number => typeof pid === 'number');
}

// 读取所有已记录的孙进程 pid
async function readGrandchildPids(): Promise<number[]> {
  return (await readPidEntries())
    .map((entry) => entry.grandchildPid)
    .filter((pid): pid is number => typeof pid === 'number');
}

// 判断 pid 是否存活
function isAlive(pid: number | undefined): boolean {
  if (pid === undefined) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

// 读取启动锁文件原始文本
async function readLockText(): Promise<string | null> {
  try {
    return await fs.readFile(lockFilePath, 'utf8');
  } catch {
    return null;
  }
}

// 读取启动锁记录
async function readLockRecord(): Promise<Record<string, unknown> | null> {
  const text = await readLockText();
  if (text === null) {
    return null;
  }
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
}

// 构造测试模块描述
function buildModule(input: {
  moduleId?: string;
  moduleVersion?: string;
  sha?: string;
} = {}): LocalLlmSupervisorModuleSource {
  const moduleId = input.moduleId ?? 'test.local-llm';
  return {
    moduleRoot: workDir,
    entrypointPath: join(workDir, 'local-llm-engine.exe'),
    manifestSha256: input.sha ?? 'a'.repeat(64),
    manifest: {
      moduleId,
      moduleVersion: input.moduleVersion ?? '1.0.0',
      platform:
        process.platform === 'win32' ? 'win32' : process.platform === 'darwin' ? 'darwin' : 'linux',
      arch: process.arch === 'arm64' ? 'arm64' : 'x64',
      hostProtocol: { min: 1, max: 1 },
    },
  };
}

// 默认测试超时参数
const defaultTimings: LocalLlmSupervisorTimings = {
  handshakeTimeoutMs: 3000,
  healthTimeoutMs: 500,
  healthAttempts: 5,
  healthRetryDelayMs: 30,
  takeoverAttempts: 2,
  capabilitiesTimeoutMs: 1500,
  requestTimeoutMs: 1500,
  terminateTimeoutMs: 2000,
};

// 创建测试监督器并登记清理
function createSupervisor(input: {
  mode?: { value: string };
  logger?: LocalLlmSupervisorLogEntry[];
  spawnInputs?: LocalLlmProcessTreeStartInput[];
  spawnCount?: { value: number };
  timings?: LocalLlmSupervisorTimings;
  extra?: Partial<LocalLlmSupervisorOptions>;
} = {}): LocalLlmSupervisor {
  const mode = input.mode ?? { value: 'ok' };
  const supervisor = new LocalLlmSupervisor({
    userDataDir: workDir,
    timings: { ...defaultTimings, ...input.timings },
    buildLaunchPlan: () => ({
      command: process.execPath,
      args: [fakeScriptPath, mode.value],
    }),
    logger: (entry) => {
      input.logger?.push(entry);
    },
    createProcessTree: async (spawnInput) => {
      input.spawnInputs?.push(spawnInput);
      if (input.spawnCount) {
        input.spawnCount.value += 1;
      }
      return LocalLlmProcessTree.start(spawnInput, { terminateTimeoutMs: 2000 });
    },
    ...input.extra,
  });
  supervisors.push(supervisor);
  return supervisor;
}

// 等待监督器进入不可用状态
function waitForUnavailable(supervisor: LocalLlmSupervisor): Promise<void> {
  return new Promise<void>((resolve) => {
    const unsubscribe = supervisor.subscribe((snapshot) => {
      if (snapshot.managerState === 'unavailable') {
        unsubscribe();
        resolve();
      }
    });
    if (supervisor.getSnapshot().managerState === 'unavailable') {
      unsubscribe();
      resolve();
    }
  });
}

// 断言快照通过共享契约校验且不含令牌
function expectValidSnapshot(snapshot: LocalLlmSnapshot, token?: string): void {
  expect(validateLocalLlmSnapshot(snapshot).ok).toBe(true);
  if (token !== undefined) {
    expect(JSON.stringify(snapshot)).not.toContain(token);
  }
}

// 获取一个当前空闲的回环端口
async function getFreePort(): Promise<number> {
  const net = await import('node:net');
  return new Promise<number>((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

// 直接启动一个不受监督器管理的假引擎，用于构造活锁接管场景
async function startStandaloneEngine(input: {
  port: number;
  token: string;
  moduleId: string;
}): Promise<{ child: ChildProcess; port: number }> {
  const child = spawn(process.execPath, [fakeScriptPath, 'ok'], {
    env: {
      ...process.env,
      [LOCAL_LLM_ENV_TOKEN]: input.token,
      [LOCAL_LLM_ENV_DATA_DIR]: join(workDir, 'legacy-data'),
      FAKE_LOCAL_LLM_PID_LOG: pidLogPath,
      FAKE_LOCAL_LLM_REQUEST_LOG: requestLogPath,
      FAKE_LOCAL_LLM_FIXED_PORT: String(input.port),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    detached: process.platform !== 'win32',
  });
  extraChildren.push(child);
  const handshake = await new Promise<{ port: number }>((resolve, reject) => {
    let buffer = '';
    const timer = setTimeout(() => reject(new Error('standalone engine handshake timeout')), 8000);
    child.stdout?.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      const line = buffer.split('\n').find((item) => item.trim().length > 0);
      if (line !== undefined) {
        clearTimeout(timer);
        resolve(JSON.parse(line) as { port: number });
      }
    });
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
  return { child, port: handshake.port };
}

// 写入一个启动锁记录
async function writeLockRecord(record: Record<string, unknown>): Promise<void> {
  await fs.mkdir(join(workDir, 'local-llm'), { recursive: true });
  await fs.writeFile(lockFilePath, `${JSON.stringify(record)}\n`, 'utf8');
}

// 构造启动锁记录
function buildLockRecord(input: {
  pid: number;
  port: number;
  token: string;
  module: LocalLlmSupervisorModuleSource;
  startedAt?: string;
}): Record<string, unknown> {
  return {
    version: 1,
    pid: input.pid,
    port: input.port,
    token: input.token,
    moduleId: input.module.manifest.moduleId,
    moduleVersion: input.module.manifest.moduleVersion,
    moduleKey: input.module.manifestSha256,
    moduleRoot: input.module.moduleRoot,
    entrypointPath: input.module.entrypointPath,
    startedAt: input.startedAt ?? new Date().toISOString(),
  };
}

beforeEach(async () => {
  workDir = await fs.mkdtemp(join(tmpdir(), 'local-llm-supervisor-'));
  pidLogPath = join(workDir, 'pids.jsonl');
  requestLogPath = join(workDir, 'requests.jsonl');
  lockFilePath = join(workDir, 'local-llm', LOCAL_LLM_STARTUP_LOCK_FILE_NAME);
  process.env.FAKE_LOCAL_LLM_PID_LOG = pidLogPath;
  process.env.FAKE_LOCAL_LLM_REQUEST_LOG = requestLogPath;
  delete process.env.FAKE_LOCAL_LLM_GRANDCHILD;
});

afterEach(async () => {
  delete process.env.FAKE_LOCAL_LLM_PID_LOG;
  delete process.env.FAKE_LOCAL_LLM_REQUEST_LOG;
  for (const supervisor of supervisors.splice(0)) {
    await supervisor.stop().catch(() => undefined);
  }
  for (const child of extraChildren.splice(0)) {
    if (child.pid !== undefined && isAlive(child.pid)) {
      try {
        if (process.platform === 'win32') {
          spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
            stdio: 'ignore',
            windowsHide: true,
          });
        } else {
          child.kill('SIGKILL');
        }
      } catch {
        // 子进程已经退出
      }
    }
  }
  await sleep(50);
  await fs.rm(workDir, { recursive: true, force: true });
});

describe('LocalLlmSupervisor 启动与令牌隔离', () => {
  it('启动成功进入 ready，快照合法且令牌只出现在环境变量与权限收紧的锁文件', async () => {
    const logger: LocalLlmSupervisorLogEntry[] = [];
    const spawnInputs: LocalLlmProcessTreeStartInput[] = [];
    const spawnCount = { value: 0 };
    const supervisor = createSupervisor({
      logger,
      spawnInputs,
      spawnCount,
      mode: { value: 'ok' },
    });
    const moduleA = buildModule();
    const observedStates: string[] = [];
    const unsubscribe = supervisor.subscribe((snapshot) => {
      observedStates.push(snapshot.managerState);
    });
    const result = await supervisor.start(moduleA);
    unsubscribe();
    expect(result.fault).toBeNull();
    const snapshot = result.snapshot;
    expect(observedStates[0]).toBe('validating');
    expect(observedStates).toContain('starting');
    expect(observedStates[observedStates.length - 1]).toBe('ready');
    expect(snapshot.managerState).toBe('ready');
    expect(snapshot.configured).toBe(true);
    expect(snapshot.module).toEqual({
      moduleId: 'test.local-llm',
      moduleVersion: '1.0.0',
      platform: moduleA.manifest.platform,
      arch: moduleA.manifest.arch,
      hostProtocol: { min: 1, max: 1 },
    });
    expect(snapshot.capabilities?.moduleVersion).toBe('1.0.0');
    expect(snapshot.capabilities?.backends[0]?.kind).toBe('cpu');
    expect(snapshot.models).toHaveLength(1);
    expect(snapshot.models[0]?.id).toBe('fake-model');
    expect(snapshot.instances).toEqual([]);
    expect(snapshot.userMessage).toBeNull();
    expect(snapshot.canScanModels).toBe(true);
    expect(spawnCount.value).toBe(1);
    expect(spawnInputs).toHaveLength(1);

    // 令牌只能位于环境变量中，不能出现在命令行、日志或快照
    const spawnInput = spawnInputs[0];
    expect(spawnInput).toBeDefined();
    const token = spawnInput?.env[LOCAL_LLM_ENV_TOKEN];
    expect(typeof token).toBe('string');
    expect((token ?? '').length).toBeGreaterThan(20);
    expect(spawnInput?.env[LOCAL_LLM_ENV_DATA_DIR]).toBe(join(workDir, 'local-llm', 'data'));
    expect(spawnInput?.args.join(' ')).not.toContain(token ?? '');
    expect(JSON.stringify(spawnInput?.args)).not.toContain(token ?? '');
    expect(spawnInput?.command).not.toContain(token ?? '');
    expectValidSnapshot(snapshot, token);
    expect(JSON.stringify(supervisor.getSnapshot())).not.toContain(token ?? '');
    expect(JSON.stringify(logger)).not.toContain(token ?? '');
    await expect(fs.access(join(workDir, 'local-llm', 'data'))).resolves.toBeUndefined();

    // 假引擎侧验证 argv 不含令牌
    await waitFor(async () => (await readEnginePids()).length === 1);
    const pidEntries = await readPidEntries();
    const engineEntry = pidEntries.find((entry) => typeof entry.pid === 'number');
    expect(engineEntry?.tokenInArgv).toBe(false);
    expect(JSON.stringify(engineEntry?.argv ?? [])).not.toContain(token ?? '');

    // 请求日志记录了鉴权成功但不含令牌原文
    const requestLog = await fs.readFile(requestLogPath, 'utf8');
    expect(requestLog).toContain('"authorized":true');
    expect(requestLog).not.toContain(token ?? '');

    // 启动锁记录 pid、端口、模块身份与令牌
    const lock = await readLockRecord();
    expect(lock?.token).toBe(token);
    expect(lock?.moduleId).toBe('test.local-llm');
    expect(lock?.moduleVersion).toBe('1.0.0');
    expect(lock?.moduleKey).toBe('a'.repeat(64));
    expect(lock?.pid).toBe(engineEntry?.pid);
    expect(lock?.port).toBe(supervisor.getActiveEngineInfo()?.port);
    if (process.platform !== 'win32') {
      const stat = await fs.stat(lockFilePath);
      expect(stat.mode & 0o777).toBe(0o600);
    }
    expect(supervisor.getHttpClient()).not.toBeNull();
    expect(supervisor.getActiveEngineInfo()).not.toBeNull();
  });

  it('握手超时进入 unavailable，清理进程、孙进程与启动锁且不自动重启', async () => {
    const spawnCount = { value: 0 };
    const supervisor = createSupervisor({
      mode: { value: 'handshake-timeout' },
      spawnCount,
      timings: { handshakeTimeoutMs: 250 },
    });
    const pending = supervisor.start(buildModule());
    await waitFor(async () => (await readEnginePids()).length === 1);
    const result = await pending;
    expect(result.fault?.code).toBe('process_handshake_timeout');
    expect(result.snapshot.managerState).toBe('unavailable');
    expect(result.snapshot.capabilities).toBeNull();
    expect(result.snapshot.userMessage).toBe(LOCAL_LLM_UNAVAILABLE_MESSAGE);
    expectValidSnapshot(result.snapshot);
    expect(spawnCount.value).toBe(1);
    await waitFor(async () => {
      const pids = await readEnginePids();
      const grandchildren = await readGrandchildPids();
      return pids.every((pid) => !isAlive(pid)) && grandchildren.every((pid) => !isAlive(pid));
    });
    await waitFor(async () => (await readLockText()) === null);
    await sleep(400);
    expect(spawnCount.value).toBe(1);
    expect(supervisor.getSnapshot().managerState).toBe('unavailable');
  });

  it('健康检查持续失败进入 unavailable 并清理资源', async () => {
    const supervisor = createSupervisor({
      mode: { value: 'health-fail' },
      timings: { healthAttempts: 3, healthRetryDelayMs: 20, healthTimeoutMs: 300 },
    });
    const result = await supervisor.start(buildModule());
    expect(result.fault?.code).toBe('process_health_failed');
    expect(result.snapshot.managerState).toBe('unavailable');
    await waitFor(async () => (await readEnginePids()).length === 1);
    await waitFor(async () => {
      const pids = await readEnginePids();
      const grandchildren = await readGrandchildPids();
      return pids.every((pid) => !isAlive(pid)) && grandchildren.every((pid) => !isAlive(pid));
    });
    await waitFor(async () => (await readLockText()) === null);
  });

  it('能力校验失败进入 unavailable 并清理资源', async () => {
    const supervisor = createSupervisor({ mode: { value: 'capabilities-invalid' } });
    const result = await supervisor.start(buildModule());
    expect(result.fault?.code).toBe('engine_protocol_error');
    expect(result.snapshot.managerState).toBe('unavailable');
    expect(result.snapshot.capabilities).toBeNull();
    await waitFor(async () => {
      const pids = await readEnginePids();
      const grandchildren = await readGrandchildPids();
      return pids.every((pid) => !isAlive(pid)) && grandchildren.every((pid) => !isAlive(pid));
    });
    await waitFor(async () => (await readLockText()) === null);
  });

  it('并发启动复用同一个在途 Promise，只 spawn 一次', async () => {
    const spawnCount = { value: 0 };
    const supervisor = createSupervisor({ spawnCount, mode: { value: 'slow-handshake:120' } });
    const moduleA = buildModule();
    const first = supervisor.start(moduleA);
    const second = supervisor.start(moduleA);
    const third = supervisor.start(moduleA);
    expect(second).toBe(first);
    expect(third).toBe(first);
    const results = await Promise.all([first, second, third]);
    expect(spawnCount.value).toBe(1);
    for (const result of results) {
      expect(result.fault).toBeNull();
      expect(result.snapshot.managerState).toBe('ready');
    }
    expect((await readEnginePids()).length).toBe(1);
  });
});

describe('LocalLlmSupervisor 切换与崩溃', () => {
  it('快速切换：新模块就绪后才停止旧模块，最终仅保留新模块', async () => {
    const mode = { value: 'slow-handshake:100' };
    const spawnCount = { value: 0 };
    const supervisor = createSupervisor({ mode, spawnCount });
    const moduleA = buildModule({ moduleId: 'test.local-llm.a', sha: 'a'.repeat(64) });
    const moduleB = buildModule({
      moduleId: 'test.local-llm.b',
      moduleVersion: '1.0.0',
      sha: 'b'.repeat(64),
    });
    const startA = supervisor.start(moduleA);
    const switchB = supervisor.switchModule(moduleB);
    const [resultA, resultB] = await Promise.all([startA, switchB]);
    expect(resultA.fault).toBeNull();
    expect(resultB.fault).toBeNull();
    expect(resultB.snapshot.managerState).toBe('ready');
    expect(resultB.snapshot.module?.moduleId).toBe('test.local-llm.b');
    expect(spawnCount.value).toBe(2);
    await waitFor(async () => (await readEnginePids()).length === 2);
    const pids = (await readPidEntries()).flatMap((entry) =>
      entry.pid !== undefined ? [entry.pid] : entry.grandchildPid !== undefined ? [entry.grandchildPid] : [],
    );
    expect(pids.length).toBe(4);
    await waitFor(async () => !isAlive(pids[0]) && !isAlive(pids[1]));
    expect(isAlive(pids[0])).toBe(false);
    expect(isAlive(pids[1])).toBe(false);
    expect(isAlive(pids[2])).toBe(true);
    expect(isAlive(pids[3])).toBe(true);
    const lock = await readLockRecord();
    expect(lock?.moduleId).toBe('test.local-llm.b');
    expect(lock?.pid).toBe(pids[2]);
    expect(supervisor.getActiveEngineInfo()?.moduleId).toBe('test.local-llm.b');
  });

  it('新模块失败时保留旧模块、旧能力与旧锁', async () => {
    const mode = { value: 'ok' };
    const spawnCount = { value: 0 };
    const supervisor = createSupervisor({ mode, spawnCount });
    const moduleA = buildModule({ moduleId: 'test.local-llm.a', sha: 'a'.repeat(64) });
    const moduleB = buildModule({ moduleId: 'test.local-llm.b', sha: 'b'.repeat(64) });
    const first = await supervisor.start(moduleA);
    expect(first.fault).toBeNull();
    const firstPid = (await readEnginePids())[0];
    mode.value = 'capabilities-invalid';
    const switched = await supervisor.switchModule(moduleB);
    expect(switched.fault?.code).toBe('engine_protocol_error');
    expect(switched.snapshot.managerState).toBe('ready');
    expect(switched.snapshot.module?.moduleId).toBe('test.local-llm.a');
    expect(switched.snapshot.capabilities).toEqual(first.snapshot.capabilities);
    expect(switched.snapshot.models).toHaveLength(1);
    expect(isAlive(firstPid)).toBe(true);
    const lock = await readLockRecord();
    expect(lock?.moduleId).toBe('test.local-llm.a');
    expect(lock?.pid).toBe(firstPid);
    expect((await readEnginePids()).length).toBe(2);
    const secondPid = (await readEnginePids())[1];
    await waitFor(async () => !isAlive(secondPid));
    expect(supervisor.getActiveEngineInfo()?.pid).toBe(firstPid);
    expect(supervisor.getHttpClient()).not.toBeNull();
  });

  it('运行中崩溃后进入 unavailable，释放锁与句柄且不自动重启', async () => {
    const mode = { value: 'crash-later:400' };
    const spawnCount = { value: 0 };
    const logger: LocalLlmSupervisorLogEntry[] = [];
    const supervisor = createSupervisor({ mode, spawnCount, logger });
    const started = await supervisor.start(buildModule());
    expect(started.fault).toBeNull();
    expect(started.snapshot.managerState).toBe('ready');
    const enginePid = (await readEnginePids())[0];
    await waitForUnavailable(supervisor);
    const snapshot = supervisor.getSnapshot();
    expect(snapshot.managerState).toBe('unavailable');
    expect(snapshot.capabilities).toBeNull();
    expect(snapshot.models).toEqual([]);
    expect(snapshot.instances).toEqual([]);
    expect(snapshot.userMessage).toBe(LOCAL_LLM_UNAVAILABLE_MESSAGE);
    expect(snapshot.canScanModels).toBe(false);
    expect(supervisor.getLastFault()?.code).toBe('engine_exited');
    expect(supervisor.getHttpClient()).toBeNull();
    expectValidSnapshot(snapshot);
    await waitFor(async () => (await readLockText()) === null);
    await waitFor(async () => {
      const grandchildren = await readGrandchildPids();
      return !isAlive(enginePid) && grandchildren.every((pid) => !isAlive(pid));
    });
    await sleep(500);
    expect(spawnCount.value).toBe(1);
    expect(supervisor.getSnapshot().managerState).toBe('unavailable');
    expect(JSON.stringify(logger)).not.toContain('crash-later');
  });

  it('stop 终止整棵进程树、删除锁并释放句柄，重复调用安全', async () => {
    const supervisor = createSupervisor({ mode: { value: 'ok' } });
    const started = await supervisor.start(buildModule());
    expect(started.fault).toBeNull();
    await waitFor(async () => (await readEnginePids()).length === 1);
    const enginePid = (await readEnginePids())[0];
    const grandchildPid = (await readGrandchildPids())[0];
    expect(isAlive(enginePid)).toBe(true);
    expect(isAlive(grandchildPid)).toBe(true);
    await supervisor.stop();
    expect(isAlive(enginePid)).toBe(false);
    expect(isAlive(grandchildPid)).toBe(false);
    expect(await readLockText()).toBeNull();
    expect(supervisor.getSnapshot().managerState).toBe('unavailable');
    expect(supervisor.getActiveEngineInfo()).toBeNull();
    expect(supervisor.getHttpClient()).toBeNull();
    await expect(supervisor.stop()).resolves.toBeUndefined();
    expectValidSnapshot(supervisor.getSnapshot());
  });

  it('stop 取消在途握手探测，启动 Promise 以 engine_unavailable 结束并清理', async () => {
    const spawnCount = { value: 0 };
    const supervisor = createSupervisor({
      mode: { value: 'slow-handshake:4000' },
      spawnCount,
      timings: { handshakeTimeoutMs: 10000 },
    });
    const pending = supervisor.start(buildModule());
    await waitFor(async () => (await readEnginePids()).length === 1);
    const enginePid = (await readEnginePids())[0];
    await supervisor.stop();
    const result: LocalLlmSupervisorOperationResult = await pending;
    expect(result.fault?.code).toBe('engine_unavailable');
    expect(supervisor.getSnapshot().managerState).toBe('unavailable');
    expect(isAlive(enginePid)).toBe(false);
    expect(await readLockText()).toBeNull();
    expect(spawnCount.value).toBe(1);
  });
});

describe('LocalLlmSupervisor 启动锁接管与恢复', () => {
  it('活锁接管：探测健康成功后复用已有引擎，不重复 spawn，停止时终止被接管进程', async () => {
    const moduleA = buildModule({ moduleId: 'test.local-llm.adopt' });
    const legacyToken = 'legacy-token-1234567890';
    const freePort = await getFreePort();
    const standalone = await startStandaloneEngine({
      port: freePort,
      token: legacyToken,
      moduleId: moduleA.manifest.moduleId,
    });
    const enginePid = standalone.child.pid;
    expect(enginePid).toBeDefined();
    await writeLockRecord(
      buildLockRecord({
        pid: enginePid as number,
        port: standalone.port,
        token: legacyToken,
        module: moduleA,
      }),
    );
    const spawnCount = { value: 0 };
    const spawnInputs: LocalLlmProcessTreeStartInput[] = [];
    const supervisor = createSupervisor({
      mode: { value: 'capabilities-invalid' },
      spawnCount,
      spawnInputs,
    });
    const result = await supervisor.start(moduleA);
    expect(result.fault).toBeNull();
    expect(result.snapshot.managerState).toBe('ready');
    expect(result.snapshot.module?.moduleId).toBe('test.local-llm.adopt');
    expect(spawnCount.value).toBe(0);
    expect(spawnInputs).toHaveLength(0);
    expect(supervisor.getActiveEngineInfo()?.adopted).toBe(true);
    expect(supervisor.getActiveEngineInfo()?.pid).toBe(enginePid);
    expect(supervisor.getHttpClient()).not.toBeNull();
    expect(isAlive(enginePid)).toBe(true);
    const claimedLock = await readLockRecord();
    expect(claimedLock?.token).toBe(legacyToken);
    expect(claimedLock?.pid).toBe(enginePid);
    expect(JSON.stringify(result.snapshot)).not.toContain(legacyToken);

    await supervisor.stop();
    expect(isAlive(enginePid)).toBe(false);
    await waitFor(async () => (await readLockText()) === null);
    expectValidSnapshot(supervisor.getSnapshot());
  });

  it('死锁与损坏锁被清理后重新启动并重建状态', async () => {
    const moduleA = buildModule({ moduleId: 'test.local-llm.recover' });
    // 取一个确定已退出的 pid 构造死锁
    const dead = spawn(process.execPath, ['-e', 'process.exit(0)'], { stdio: 'ignore' });
    const deadPid = await new Promise<number>((resolve, reject) => {
      if (dead.pid === undefined) {
        reject(new Error('dead process pid missing'));
        return;
      }
      dead.once('exit', () => resolve(dead.pid as number));
    });
    expect(isAlive(deadPid)).toBe(false);
    await writeLockRecord(
      buildLockRecord({
        pid: deadPid,
        port: 0,
        token: 'old-dead-token',
        module: moduleA,
        startedAt: '2020-01-01T00:00:00.000Z',
      }),
    );
    const spawnCount = { value: 0 };
    const supervisor = createSupervisor({ spawnCount, mode: { value: 'ok' } });
    const first = await supervisor.start(moduleA);
    expect(first.fault).toBeNull();
    expect(first.snapshot.managerState).toBe('ready');
    expect(spawnCount.value).toBe(1);
    const rebuiltLock = await readLockRecord();
    expect(rebuiltLock?.token).not.toBe('old-dead-token');
    expect(rebuiltLock?.moduleId).toBe('test.local-llm.recover');
    expect(rebuiltLock?.pid).not.toBe(deadPid);
    await supervisor.stop();
    expect(await readLockText()).toBeNull();

    // 损坏锁同样被清理并重建
    await fs.mkdir(join(workDir, 'local-llm'), { recursive: true });
    await fs.writeFile(lockFilePath, '{not-json', 'utf8');
    const second = await supervisor.start(moduleA);
    expect(second.fault).toBeNull();
    expect(second.snapshot.managerState).toBe('ready');
    expect(spawnCount.value).toBe(2);
    const repairedLock = await readLockRecord();
    expect(repairedLock?.moduleId).toBe('test.local-llm.recover');
    expectValidSnapshot(second.snapshot);
  });

  it('遗留锁指向仍存活但健康探测失败的进程时终止旧引擎树并重建', async () => {
    const moduleA = buildModule({ moduleId: 'test.local-llm.stale' });
    const legacyToken = 'stale-token-abcdefghij';
    const freePort = await getFreePort();
    const standalone = await startStandaloneEngine({
      port: freePort,
      token: legacyToken,
      moduleId: moduleA.manifest.moduleId,
    });
    const oldPid = standalone.child.pid as number;
    // 把锁端口改成没有服务的端口，使接管健康探测失败
    const unusedPort = await getFreePort();
    await writeLockRecord(
      buildLockRecord({
        pid: oldPid,
        port: unusedPort,
        token: legacyToken,
        module: moduleA,
      }),
    );
    const spawnCount = { value: 0 };
    const supervisor = createSupervisor({ spawnCount, mode: { value: 'ok' } });
    const result = await supervisor.start(moduleA);
    expect(result.fault).toBeNull();
    expect(result.snapshot.managerState).toBe('ready');
    expect(spawnCount.value).toBe(1);
    await waitFor(() => !isAlive(oldPid));
    expect(isAlive(oldPid)).toBe(false);
    const lock = await readLockRecord();
    expect(lock?.token).not.toBe(legacyToken);
    expect(result.snapshot.managerState).toBe('ready');
    expectValidSnapshot(result.snapshot);
  });
});

describe('LocalLlmSupervisor 管理操作与缓存', () => {
  it('loadInstance / refreshInstances / scanModels / unloadInstance 更新快照并校验合法', async () => {
    const supervisor = createSupervisor({ mode: { value: 'ok' } });
    const started = await supervisor.start(buildModule());
    expect(started.fault).toBeNull();
    expect(started.snapshot.models[0]?.instanceId).toBeNull();
    expect(started.snapshot.models[0]?.instanceState).toBeNull();

    const loaded = await supervisor.loadInstance({ modelId: 'fake-model', preset: {} });
    expect(loaded.fault).toBeNull();
    expect(loaded.snapshot.instances).toHaveLength(1);
    expect(loaded.snapshot.instances[0]?.id).toBe('inst-1');
    expect(loaded.snapshot.instances[0]?.state).toBe('ready');
    expect(loaded.snapshot.instances[0]?.canUnload).toBe(true);
    expect(loaded.snapshot.models[0]?.instanceId).toBe('inst-1');
    expect(loaded.snapshot.models[0]?.instanceState).toBe('ready');
    expectValidSnapshot(loaded.snapshot);

    const refreshed = await supervisor.refreshInstances();
    expect(refreshed.fault).toBeNull();
    expect(refreshed.snapshot.instances).toHaveLength(1);

    const scanned = await supervisor.scanModels({ force: true });
    expect(scanned.fault).toBeNull();
    expect(scanned.snapshot.models).toHaveLength(1);
    expect(scanned.snapshot.models[0]?.resources.hasPrimary).toBe(true);
    expect(scanned.snapshot.models[0]?.resources.hasMmproj).toBe(false);

    const unloaded = await supervisor.unloadInstance({ instanceId: 'inst-1' });
    expect(unloaded.fault).toBeNull();
    expect(unloaded.snapshot.instances[0]?.state).toBe('unloaded');
    expect(unloaded.snapshot.models[0]?.instanceState).toBe('unloaded');
    expectValidSnapshot(unloaded.snapshot);

    const missing = await supervisor.unloadInstance({ instanceId: 'missing' });
    expect(missing.fault?.code).toBe('instance_not_found');
    expectValidSnapshot(supervisor.getSnapshot());
  });

  it('reset 清除模块配置并停止引擎', async () => {
    const supervisor = createSupervisor({ mode: { value: 'ok' } });
    const started = await supervisor.start(buildModule());
    expect(started.snapshot.configured).toBe(true);
    const enginePid = supervisor.getActiveEngineInfo()?.pid;
    expect(isAlive(enginePid)).toBe(true);
    const reset = await supervisor.reset();
    expect(reset.fault).toBeNull();
    expect(reset.snapshot.managerState).toBe('unconfigured');
    expect(reset.snapshot.configured).toBe(false);
    expect(reset.snapshot.module).toBeNull();
    expect(reset.snapshot.userMessage).toBeNull();
    expect(isAlive(enginePid)).toBe(false);
    expect(await readLockText()).toBeNull();
    expectValidSnapshot(reset.snapshot);
  });

  it('非法模块来源被拒绝且不 spawn', async () => {
    const spawnCount = { value: 0 };
    const supervisor = createSupervisor({ spawnCount, mode: { value: 'ok' } });
    const invalid: LocalLlmSupervisorModuleSource = {
      ...buildModule(),
      entrypointPath: 'relative/path',
    };
    const result = await supervisor.start(invalid);
    expect(result.fault?.code).toBe('module_selection_invalid');
    expect(result.snapshot.managerState).toBe('unavailable');
    expect(spawnCount.value).toBe(0);
    expect(await readLockText()).toBeNull();
  });
});
