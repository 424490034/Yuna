// info Hermes Dashboard 托管服务：spawn `hermes dashboard` + 幂等 start/stop + 状态轮询
// info 采用 DSH 托管架构：模块单例 + Mutex 串行化 + abort 取消 + taskkill 进程树终止

import { spawn, execFile } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { getHermesHome } from '../hermesHome';
import { broadcastManagedToolStatus } from '../../../nodeServer/utils/managedToolStatusBroadcast';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { Mutex } from 'async-mutex';
import { CodeCli } from '../../../../../shared/types/codeCli';
import type {
  CliConfigWriteFile,
  HermesDashboardStartFailureReason,
  HermesDashboardStartResult,
  HermesDashboardStatusResult,
} from '../../../../../shared/types/codeCli';
import { writeConfigFiles as writeConfigFilesTx } from '../configWriter';
import {
  getMiseShimsDir,
  getMiseBinDir,
  getBinaryExecutionEnv,
} from '../../../binary/binaryEnv';
import { probeSystemExecutable } from '../systemProbe';
import { redactSecretsInMessage } from '../redact';

const execFileAsync = promisify(execFile);

const START_TIMEOUT_MS = 30_000;
const GRACEFUL_STOP_TIMEOUT_MS = 3000;
const FORCE_STOP_TIMEOUT_MS = 1000;
const OUTPUT_CAPTURE_LIMIT = 32 * 1024;
const DIAGNOSTIC_LIMIT = 2000;
// info 健康检查轮询间隔
const HEALTH_POLL_MS = 250;
// info FastAPI/uvicorn 依赖缺失时 hermes 的 stderr 特征（归类专用失败原因）
const DEPENDENCY_MISSING_RE = /web ui requires\b.*\bfastapi\b.*\buvicorn\b/i;
// info /api/status 必须包含的 hermes 归属字段（防误探测到同端口其他服务）
const HERMES_HOME_FIELD = '"hermes_home"';

interface HermesRuntime {
  path: string;
}

// info 模块级单例状态（yuan 无生命周期容器，采用模块单例 + Mutex 串行化）
const operationMutex = new Mutex();
let currentStatus: HermesDashboardStatusResult['status'] = 'stopped';
let currentUrl: string | undefined;
let childProcess: ChildProcess | null = null;
let stoppingChild: ChildProcess | null = null;
const startupAbortControllers = new Set<AbortController>();

// info 应用退出兜底：托管进程不残留（同步尽力终止，异常静默）
process.once('exit', () => {
  const pid = childProcess?.pid;
  if (!pid) return;
  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    // 进程已退出，忽略
  }
});

/**
 * 查询 Hermes Dashboard 当前运行状态（渲染层 5s 轮询调用）
 */
export function getHermesDashboardStatus(): HermesDashboardStatusResult {
  return { status: currentStatus, ...(currentUrl ? { url: currentUrl } : {}) };
}

/**
 * 状态跃迁唯一入口：更新模块状态并广播到渲染层。
 * 相同状态不重复广播（避免无意义刷新）；URL 变化时始终广播（运行态地址需即时可见）。
 */
function setStatus(
  status: HermesDashboardStatusResult['status'],
  url?: string,
): void {
  const statusChanged = currentStatus !== status;
  const urlChanged = currentUrl !== url;
  currentStatus = status;
  currentUrl = url;
  if (!statusChanged && !urlChanged) return;
  broadcastManagedToolStatus('hermes-dashboard', {
    status,
    ...(url ? { url } : {}),
  });
}

/**
 * 停止托管 Hermes Dashboard（取消进行中的启动，串行等待停止完成）
 */
export async function stopHermesDashboard(): Promise<void> {
  for (const startup of startupAbortControllers) startup.abort();
  await operationMutex.runExclusive(async () => {
    await stopOwnedProcessLocked();
    setStatus('stopped', undefined);
  });
}

/**
 * 写入 Hermes 配置文件（config.yaml/.env）
 * 与 Dashboard 启停共用 operationMutex：配置写盘与启动读盘互斥，避免竞态
 */
export function writeHermesConfigFiles(
  files: CliConfigWriteFile[],
): ReturnType<typeof writeConfigFilesTx> {
  return operationMutex.runExclusive(() =>
    writeConfigFilesTx(CodeCli.HERMES, files),
  );
}

/**
 * 启动托管 Hermes Dashboard（幂等：已 running 直接返回现有 URL）
 * 使用 ~/.hermes 默认配置，无需入参；依赖 mise pipx 安装的 hermes-agent[web]
 */
export async function startHermesDashboard(): Promise<HermesDashboardStartResult> {
  const startupAbortController = new AbortController();
  startupAbortControllers.add(startupAbortController);
  try {
    return await operationMutex.runExclusive(
      async (): Promise<HermesDashboardStartResult> => {
        if (startupAbortController.signal.aborted) return cancelledResult();
        // info 幂等分支：已 running 直接复用现有 URL
        if (childProcess && currentStatus === 'running' && currentUrl) {
          return { success: true, url: currentUrl };
        }
        // info 状态不匹配（error/starting 残留）：先停止既有进程再重新启动
        if (childProcess) await stopOwnedProcessLocked();
        if (startupAbortController.signal.aborted) return cancelledResult();

        try {
          setStatus('starting', undefined);
          const runtime = await resolveRuntime();
          if (startupAbortController.signal.aborted) return cancelledResult();
          const port = await findAvailablePort();
          const readyUrl = await spawnAndWaitForReady(
            runtime,
            port,
            startupAbortController.signal,
          );
          if (
            !childProcess ||
            childProcess.exitCode !== null ||
            childProcess.signalCode !== null
          ) {
            throw new Error('Hermes Dashboard 就绪后立即退出');
          }
          setStatus('running', readyUrl);
          return { success: true, url: readyUrl };
        } catch (error) {
          await stopOwnedProcessLocked().catch(() => undefined);
          setStatus('error', undefined);
          const message =
            error instanceof Error ? error.message : 'Hermes Dashboard 启动失败';
          return {
            success: false,
            reason: classifyFailure(message),
            message: sanitizeDiagnostic(message),
          };
        }
      },
    );
  } finally {
    startupAbortControllers.delete(startupAbortController);
  }
}

// info 取消结果构造（统一 reason 归类）
function cancelledResult(): HermesDashboardStartResult {
  return {
    success: false,
    reason: 'cancelled',
    message: 'Hermes Dashboard 启动已取消',
  };
}

// info 失败原因分类（stderr 独立标识 fastapi/uvicorn 缺失场景）
function classifyFailure(message: string): HermesDashboardStartFailureReason {
  if (message.includes('Hermes 未安装')) return 'not_installed';
  if (DEPENDENCY_MISSING_RE.test(message)) return 'dashboard_dependencies_missing';
  if (message.includes('启动已取消')) return 'cancelled';
  return 'startup_failed';
}

// info 定位 hermes 二进制：mise shim 优先，其次系统 PATH 安装
async function resolveRuntime(): Promise<HermesRuntime> {
  const shimName = process.platform === 'win32' ? 'hermes.exe' : 'hermes';
  const shimPath = join(getMiseShimsDir(), shimName);
  if (existsSync(shimPath)) return { path: shimPath };
  const systemPath = await probeSystemExecutable('hermes');
  if (systemPath) return { path: systemPath };
  throw new Error('Hermes 未安装');
}

// info 申请本机可用端口（内核分配避免硬编码冲突）
async function findAvailablePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() =>
        port > 0 ? resolve(port) : reject(new Error('无可用端口')),
      );
    });
  });
}

// info 拉起 hermes dashboard 子进程（环境注入 + 就绪健康检查）
async function spawnAndWaitForReady(
  runtime: HermesRuntime,
  port: number,
  signal: AbortSignal,
): Promise<string> {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    // info 注入隔离 mise 环境：hermes 经 mise shim 启动，缺 MISE_* 时 shim 无法解析
    ...getBinaryExecutionEnv(),
    // info 禁止 uv 运行期自动下载解释器（解释器由安装链路保证）
    UV_PYTHON_DOWNLOADS: 'never',
  };
  // info PATH 前置 mise shims + mise bin：shim 解析真实二进制与 python runtime 依赖这些目录
  const shimsDir = getMiseShimsDir();
  const miseBinDir = getMiseBinDir();
  env.PATH = [shimsDir, miseBinDir, process.env.PATH ?? '']
    .filter(Boolean)
    .join(process.platform === 'win32' ? ';' : ':');
  // info HERMES_HOME 与配置写盘保持一致：Dashboard 必须读同一份配置，否则改了配置却看不到效果
  const hermesHome = await getHermesHome();
  env.HERMES_HOME = hermesHome;
  // info home 目录可能尚未创建（首次使用且未写过配置）：spawn 的 cwd 不存在会直接 ENOENT 失败
  try {
    await mkdir(hermesHome, { recursive: true });
  } catch {
    // info 目录创建失败不阻断启动：交由 spawn 报错，错误信息更贴近真实原因
  }

  const spawned = spawn(
    runtime.path,
    ['dashboard', '--host', '127.0.0.1', '--port', String(port), '--no-open'],
    {
      cwd: hermesHome,
      env,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    },
  );
  childProcess = spawned;
  const handleTermination = () => handleChildTermination(spawned);
  spawned.once('exit', handleTermination);
  spawned.once('close', handleTermination);
  spawned.on('error', () => {
    if (childProcess === spawned && currentStatus === 'running')
      setStatus('error', undefined);
    // 启动失败细节经 waitForReady 的 error 监听捕获，此处不重复上报
  });

  return waitForReady(spawned, `http://127.0.0.1:${port}`, signal).catch(
    (error) => {
      throw error instanceof Error
        ? error
        : new Error('Hermes Dashboard 启动失败');
    },
  );
}

// info 子进程终止回调：running 期间意外退出标记 error，主动停止标记 stopped
function handleChildTermination(terminated: ChildProcess): void {
  if (childProcess !== terminated) return;
  childProcess = null;
  if (stoppingChild === terminated) {
    stoppingChild = null;
    setStatus('stopped', undefined);
    return;
  }
  if (currentStatus === 'starting' || currentStatus === 'running') {
    setStatus('error', undefined);
  }
}

// info 串行停止既有进程：优雅 SIGTERM/taskkill /T → 超时后强制 SIGKILL/taskkill /T /F
async function stopOwnedProcessLocked(): Promise<void> {
  const owned = childProcess;
  if (!owned) return;
  stoppingChild = owned;
  await terminateOwnedProcess(owned, false);
  if (await waitForTermination(owned, GRACEFUL_STOP_TIMEOUT_MS)) return;

  await terminateOwnedProcess(owned, true);
  if (!(await waitForTermination(owned, FORCE_STOP_TIMEOUT_MS))) {
    throw new Error('Hermes Dashboard 强制终止后仍未退出');
  }
}

// info 终止进程树：POSIX 负 pid 信号，Windows taskkill /T（含 /F 强制）
async function terminateOwnedProcess(
  owned: ChildProcess,
  force: boolean,
): Promise<void> {
  if (!owned.pid) return;
  if (process.platform === 'win32') {
    const args = ['/PID', String(owned.pid), '/T', ...(force ? ['/F'] : [])];
    await execFileAsync('taskkill', args, { windowsHide: true }).catch(
      (error) => {
        if (owned.exitCode !== null || owned.signalCode !== null) return;
        if (force) throw error;
        // 优雅停止失败由上层转强制停止
      },
    );
    return;
  }
  try {
    process.kill(-owned.pid, force ? 'SIGKILL' : 'SIGTERM');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
  }
}

// info 等待子进程退出（超时返回 false）
function waitForTermination(
  owned: ChildProcess,
  timeoutMs: number,
): Promise<boolean> {
  if (owned.exitCode !== null || owned.signalCode !== null)
    return Promise.resolve(true);
  return new Promise((resolve) => {
    const timeout = setTimeout(() => {
      owned.off('exit', onClosed);
      owned.off('close', onClosed);
      resolve(false);
    }, timeoutMs);
    const onClosed = () => {
      clearTimeout(timeout);
      owned.off('exit', onClosed);
      owned.off('close', onClosed);
      resolve(true);
    };
    owned.once('exit', onClosed);
    owned.once('close', onClosed);
  });
}

// info 截断输出缓冲（保留末尾，错误详情多在尾部输出）
function appendBounded(current: string, chunk: Buffer | string): string {
  return `${current}${chunk.toString()}`.slice(-OUTPUT_CAPTURE_LIMIT);
}

// info 脱敏诊断消息（模式脱敏 + 长度截断）
function sanitizeDiagnostic(value: string): string {
  return redactSecretsInMessage(value).slice(0, DIAGNOSTIC_LIMIT);
}

// info HTTP 健康检查：GET /api/status 返回含 hermes_home 字段的 JSON 视为就绪
async function assertHermesReady(baseUrl: string): Promise<void> {
  const response = await fetch(`${baseUrl}/api/status`, {
    redirect: 'manual',
    signal: AbortSignal.timeout(2000),
  });
  const text = await response.text();
  if (response.status !== 200 || !text.includes(HERMES_HOME_FIELD)) {
    throw new Error(`Hermes Dashboard 返回 HTTP ${response.status}`);
  }
}

// info 等待启动就绪：250ms 轮询健康检查，30s 超时 / abort 取消
function waitForReady(
  spawned: ChildProcess,
  baseUrl: string,
  signal: AbortSignal,
): Promise<string> {
  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    let checking = false;
    let settled = false;

    const cleanup = () => {
      clearTimeout(timeout);
      clearInterval(pollTimer);
      spawned.stdout?.off('data', onStdout);
      spawned.stderr?.off('data', onStderr);
      spawned.off('error', onError);
      spawned.off('exit', onClosed);
      spawned.off('close', onClosed);
      signal.removeEventListener('abort', onAbort);
      spawned.stdout?.resume();
      spawned.stderr?.resume();
    };
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      const diagnostic = sanitizeDiagnostic(
        [error.message, stderr, stdout].filter(Boolean).join('\n'),
      );
      reject(new Error(diagnostic || 'Hermes Dashboard 启动失败'));
    };
    // info 定时轮询健康端点直至服务就绪
    const poll = async (): Promise<void> => {
      if (settled || checking) return;
      checking = true;
      try {
        await assertHermesReady(baseUrl);
        if (settled) return;
        settled = true;
        cleanup();
        resolve(baseUrl);
      } catch {
        // 服务未就绪，下一轮继续
      } finally {
        checking = false;
      }
    };
    const onStdout = (chunk: Buffer) => {
      stdout = appendBounded(stdout, chunk);
    };
    const onStderr = (chunk: Buffer) => {
      stderr = appendBounded(stderr, chunk);
    };
    const onError = (error: Error) => fail(error);
    const onAbort = () => fail(new Error('Hermes Dashboard 启动已取消'));
    const onClosed = (code: number | null, signalCode: NodeJS.Signals | null) =>
      fail(
        new Error(
          `Hermes Dashboard 就绪前已退出（code ${String(code)}, signal ${String(signalCode)}）`,
        ),
      );
    const pollTimer = setInterval(() => void poll(), HEALTH_POLL_MS);
    void poll();
    const timeout = setTimeout(
      () => fail(new Error('Hermes Dashboard 启动超时')),
      START_TIMEOUT_MS,
    );

    spawned.stdout?.on('data', onStdout);
    spawned.stderr?.on('data', onStderr);
    spawned.once('error', onError);
    spawned.once('exit', onClosed);
    spawned.once('close', onClosed);
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) onAbort();
  });
}
