import { spawn } from 'node:child_process';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';

import { stringifyJsonLine } from '../../../ai/utils/jsonLineCore';
import { EVAL_PRELUDE_BRIDGE_NAME } from './evalPreludeHostCore';
import { probeCandidates, runBoundedProbe } from './evalProbeCore';
import type { ProbeSpawn } from './evalProbeCore';
import type { EnvPassthrough } from './pythonEnvPassthroughCore';
import { buildEvalTouchEnv } from './evalTouchHookEnv';
import type { EvalTouchKernelOptions } from './evalTouchHookEnv';
import {
  buildPythonEnv,
  forgetInterpreterAvailability,
  hasInterpreterAvailability,
  markInterpreterAvailability,
} from './pythonWorkerEnvCore';
import { resolveDefaultInterpreterCandidates } from './pythonInterpreterDiscoveryCore';
import { killProcessTree } from './processTreeKillCore';
import type { ProcessTreeKillDeps, ProcessTreeTarget } from './processTreeKillCore';
import type { PythonCellFrame } from './pythonResultCore';
import { createPythonPreludeFrameHandler, createPythonToolFrameHandler } from './pythonToolBridgeCore';
import type {
  PythonPreludeHandler,
  PythonToolFrame,
  PythonToolHandler,
} from './pythonToolBridgeCore';
import { PYTHON_WORKER_SOURCE } from './pythonWorkerSource';
import type { EvalKernelOptions } from './evalTypes';

// 复用工具桥类型
export type { PythonToolCall, PythonToolHandler } from './pythonToolBridgeCore';

// Python 内核启动选项
export interface PythonKernelOptions extends EvalKernelOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  // 额外允许继承的环境变量白名单
  envPassthrough?: EnvPassthrough;
  // 写入追踪钩子（可选；缺失时不追踪）
  evalTouch?: EvalTouchKernelOptions;
  pythonPath?: string;
  interpreterCandidates?: string[];
  // 解释器探针单次上限
  probeTimeoutMs?: number;
  // 全部候选共享的探针总预算
  probeDeadlineMs?: number;
  // 真实工作进程首个就绪帧超时
  readyTimeoutMs?: number;
  // 注入探针启动实现
  probeSpawn?: ProbeSpawn;
  // 注入工作进程启动实现
  spawnProcess?: PythonSpawn;
  // 注入进程树终止依赖
  killDeps?: ProcessTreeKillDeps;
  // 启动取消信号
  signal?: AbortSignal;
  // 宿主工具处理函数
  toolHandler?: PythonToolHandler;
  // 宿主 prelude 处理函数
  preludeHandler?: PythonPreludeHandler;
}

// 工作进程启动函数
export type PythonSpawn = (
  command: string,
  args: readonly string[],
  options: {
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    shell: false;
    windowsHide: boolean;
    detached: boolean;
    stdio: ['pipe', 'pipe', 'pipe'];
  },
) => PythonChild;

// 工作进程发送结果
export type PythonWorkerReply =
  | { kind: 'frame'; frame: PythonCellFrame }
  | { kind: 'failed'; error: Error };

// 工作进程连接控制面
export interface PythonWorkerConnection {
  send: (cellId: string, code: string) => Promise<PythonWorkerReply>;
  terminate: () => void;
  isAlive: () => boolean;
}

// 默认解释器候选顺序
const DEFAULT_INTERPRETER_CANDIDATES = ['python3', 'python'];

// 解释器可用性探针参数
const PYTHON_PROBE_ARGS = ['-c', 'import sys; sys.exit(0)'];

// 单次探针默认上限
const DEFAULT_PROBE_TIMEOUT_MS = 5000;

// 全部候选默认探针总预算
const DEFAULT_PROBE_DEADLINE_MS = 10000;

// 工作进程默认就绪超时
const DEFAULT_READY_TIMEOUT_MS = 10000;

// 默认工作进程启动实现
const defaultPythonSpawn: PythonSpawn = (command, args, options) =>
  spawn(command, [...args], options) as unknown as PythonChild;

// 子进程对象类型
type PythonChild = ChildProcessWithoutNullStreams;

// 等待中的请求回调
interface PendingRequest {
  id: string;
  resolve: (reply: PythonWorkerReply) => void;
}

// 启动单个解释器并等待 spawn 成功
function spawnInterpreter(
  command: string,
  options: PythonKernelOptions,
  spawnProcess: PythonSpawn,
): Promise<PythonChild> {
  return new Promise<PythonChild>((resolve, reject) => {
    // 基础环境（白名单继承 + 引擎标记）
    const baseEnv = buildPythonEnv(options);
    // info 配置了写入追踪时注入钩子环境（PYTHONPATH/NODE_OPTIONS/BUN_OPTIONS + 日志）
    const env = options.evalTouch
      ? buildEvalTouchEnv(options.evalTouch.hookDir, options.evalTouch.logFile, baseEnv)
      : baseEnv;
    // 以无 shell 的方式启动解释器，避免命令注入；环境补写引擎进程标记
    const child = spawnProcess(command, ['-u', '-c', PYTHON_WORKER_SOURCE], {
      cwd: options.cwd,
      env,
      shell: false,
      windowsHide: true,
      // POSIX 下新建进程组，便于整棵进程树终止
      detached: process.platform !== 'win32',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    // spawn 成功后移除错误监听并返回子进程
    const onSpawn = (): void => {
      child.removeListener('error', onError);
      resolve(child);
    };
    // 启动失败时返回错误
    const onError = (error: Error): void => {
      child.removeListener('spawn', onSpawn);
      reject(error);
    };
    child.once('spawn', onSpawn);
    child.once('error', onError);
  });
}

// 探测单个指定解释器是否可用
async function probeSingleInterpreter(
  command: string,
  options: PythonKernelOptions,
): Promise<void> {
  const outcome = await runBoundedProbe({
    command,
    args: PYTHON_PROBE_ARGS,
    timeoutMs: options.probeTimeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS,
    signal: options.signal,
    cwd: options.cwd,
    env: buildPythonEnv(options),
    spawn: options.probeSpawn,
    killDeps: options.killDeps,
  });
  if (outcome.status !== 'ok') {
    throw new Error(`Python 解释器探针失败：${command}（${outcome.status}）`);
  }
}

// 依次尝试候选解释器直到成功
async function spawnWorker(options: PythonKernelOptions): Promise<PythonChild> {
  const spawnProcess = options.spawnProcess ?? defaultPythonSpawn;
  if (options.pythonPath) {
    if (!hasInterpreterAvailability(options.pythonPath, options)) {
      await probeSingleInterpreter(options.pythonPath, options);
      markInterpreterAvailability(options.pythonPath, options);
    }
    try {
      return await spawnInterpreter(options.pythonPath, options, spawnProcess);
    } catch (error) {
      forgetInterpreterAvailability(options.pythonPath, options);
      throw error;
    }
  }
  // 未显式指定时按 PATH 发现解释器（Windows Store 别名后置），失败回落到字面量
  const candidates =
    options.interpreterCandidates ??
    resolveDefaultInterpreterCandidates(DEFAULT_INTERPRETER_CANDIDATES, {
      env: buildPythonEnv(options),
    });
  // 命中缓存的候选解释器，直接尝试启动以省去探针
  const cached = candidates.find((command) => hasInterpreterAvailability(command, options));
  if (cached) {
    try {
      return await spawnInterpreter(cached, options, spawnProcess);
    } catch {
      // 启动失败时清除失效缓存并回落到常规探测
      forgetInterpreterAvailability(cached, options);
    }
  }
  const spawnedList: PythonChild[] = [];
  const result = await probeCandidates({
    candidates: candidates.map((command) => ({ command, args: PYTHON_PROBE_ARGS })),
    timeoutMs: options.probeTimeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS,
    deadlineMs: options.probeDeadlineMs ?? DEFAULT_PROBE_DEADLINE_MS,
    signal: options.signal,
    cwd: options.cwd,
    env: buildPythonEnv(options),
    spawn: options.probeSpawn,
    killDeps: options.killDeps,
    confirm: async (candidate) => {
      spawnedList.push(await spawnInterpreter(candidate.command, options, spawnProcess));
      markInterpreterAvailability(candidate.command, options);
      return true;
    },
  });
  const spawned = spawnedList[0];
  if (!spawned) {
    throw new Error(`未找到可用的 Python 解释器（探针：${result.outcome.status}）`);
  }
  return spawned;
}

// 创建持久 Python 工作进程连接
export async function createPythonWorker(
  options: PythonKernelOptions,
): Promise<PythonWorkerConnection> {
  const child = await spawnWorker(options);
  let dead = false;
  let stderrTail = '';
  let pending: PendingRequest | null = null;
  let buffer = '';
  // 工具调用取消控制器
  const toolController = new AbortController();

  // 工作进程首个就绪帧
  let readySettled = false;
  let readyTimer: NodeJS.Timeout | null = null;
  let resolveReady: (() => void) | null = null;
  let rejectReady: ((error: Error) => void) | null = null;
  const readyPromise = new Promise<void>((resolve, reject) => {
    resolveReady = () => resolve();
    rejectReady = (error) => reject(error);
  });

  // 工作进程树终止目标
  const killTarget: ProcessTreeTarget = {
    pid: child.pid,
    isExited: () => child.exitCode !== null || child.signalCode !== null,
  };

  // 终止工作进程树
  const killChildTree = (): Promise<void> =>
    killProcessTree(killTarget, options.killDeps)
      .then(() => undefined)
      .catch(() => undefined);

  // 标记就绪并清理定时器
  const settleReady = (): void => {
    if (readySettled) {
      return;
    }
    readySettled = true;
    if (readyTimer) {
      clearTimeout(readyTimer);
      readyTimer = null;
    }
    resolveReady?.();
  };

  // 就绪失败并清理定时器
  const failReady = (error: Error): void => {
    if (readySettled) {
      return;
    }
    readySettled = true;
    if (readyTimer) {
      clearTimeout(readyTimer);
      readyTimer = null;
    }
    rejectReady?.(error);
  };

  // 首个就绪帧独立超时，超时终止进程树
  readyTimer = setTimeout(() => {
    const error = new Error(
      `Python 工作进程就绪超时（${options.readyTimeoutMs ?? DEFAULT_READY_TIMEOUT_MS}ms）`,
    );
    error.name = 'PythonReadyTimeoutError';
    void killChildTree().finally(() => failReady(error));
  }, options.readyTimeoutMs ?? DEFAULT_READY_TIMEOUT_MS);

  // 写入一行协议数据（转义行/段分隔符，Python 按行读取不切帧）
  const writeLine = (payload: unknown): void => {
    if (dead) {
      return;
    }
    child.stdin.write(`${stringifyJsonLine(payload)}\n`);
  };

  // 处理工具调用帧并回写结果
  const handleToolCall = createPythonToolFrameHandler({
    getHandler: () => options.toolHandler,
    write: writeLine,
    signal: toolController.signal,
  });
  // 处理 prelude 调用帧并回写结果
  const handlePreludeCall = createPythonPreludeFrameHandler({
    getHandler: () => options.preludeHandler,
    write: writeLine,
    signal: toolController.signal,
  });

  // 结束等待中的请求并返回错误
  const failPending = (error: Error): void => {
    if (!pending) {
      return;
    }
    const current = pending;
    pending = null;
    current.resolve({ kind: 'failed', error });
  };

  // 构造进程退出错误并唤醒等待方
  const handleExit = (code: number | null): void => {
    dead = true;
    toolController.abort();
    const tail = stderrTail.length > 0 ? `: ${stderrTail}` : '';
    const error = new Error(`Python 进程已退出 (code=${code ?? 'null'})${tail}`);
    error.name = 'PythonProcessError';
    failReady(error);
    failPending(error);
  };

  // 解析标准输出中的 JSONL 帧
  const handleStdout = (chunk: string): void => {
    buffer += chunk;
    let index = buffer.indexOf('\n');
    while (index >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      index = buffer.indexOf('\n');
      if (line.length === 0) {
        continue;
      }
      let frame: PythonCellFrame & PythonToolFrame;
      try {
        frame = JSON.parse(line) as PythonCellFrame & PythonToolFrame;
      } catch {
        continue;
      }
      if (frame.type === 'ready') {
        settleReady();
        continue;
      }
      if (frame.type === 'tool-call') {
        if (frame.name === EVAL_PRELUDE_BRIDGE_NAME) {
          handlePreludeCall(frame);
        } else {
          handleToolCall(frame);
        }
        continue;
      }
      if (pending && frame.type === 'result' && frame.id === pending.id) {
        const current = pending;
        pending = null;
        current.resolve({ kind: 'frame', frame });
      }
    }
  };

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', handleStdout);
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk: string) => {
    stderrTail = (stderrTail + chunk).slice(-4000);
  });
  child.stdin.on('error', () => {
    // 进程退出后标准输入可能已关闭，忽略写入错误
  });
  child.on('error', (error: Error) => {
    dead = true;
    toolController.abort();
    failReady(error);
    failPending(error);
  });
  child.on('exit', handleExit);

  // 发送一个单元格并等待结果
  const send = (cellId: string, code: string): Promise<PythonWorkerReply> => {
    if (dead) {
      return Promise.resolve({
        kind: 'failed',
        error: new Error('Python 进程不可用'),
      });
    }
    return new Promise<PythonWorkerReply>((resolve) => {
      pending = { id: cellId, resolve };
      const line = `${stringifyJsonLine({ id: cellId, code })}\n`;
      child.stdin.write(line, (error) => {
        if (error) {
          failPending(error);
        }
      });
    });
  };

  // 终止子进程并释放标准输入
  const terminate = (): void => {
    if (dead) {
      return;
    }
    dead = true;
    toolController.abort();
    child.stdin.end();
    void killChildTree();
    failPending(new Error('Python 进程已终止'));
  };

  // 报告连接是否可用
  const isAlive = (): boolean => !dead;

  // 等待首个就绪帧，超时或退出时抛错
  await readyPromise;

  return { send, terminate, isAlive };
}
