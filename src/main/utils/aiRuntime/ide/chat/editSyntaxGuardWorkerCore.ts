/**
 * editSyntaxGuardWorkerCore — 语法守卫下沉 worker 的宿主与安全回退。
 *
 * 口径：
 * - 首次请求懒启动独立 worker，串行执行 TS/JSON 语法检查，主线程不加载编译器模块；
 * - worker 错误、退出或超时即终止并按主线程算法回退（括号启发式），功能不因下沉失败而不可用；
 * - 空闲 30 秒自动回收；超长脚本（>2MB）直接走括号启发式不发送给 worker；
 * - 返回结果与主线程守卫同构（checked/ok/source/issues）。
 */

import { Worker } from 'node:worker_threads';
import { app } from 'electron';
import {
  guardBracketBalance,
  guardJsonSyntax,
  type EditSyntaxGuardResult,
} from './editSyntaxGuardCore';
import { filterSyntaxIssuesByRange, syntaxIssueKey } from './editSyntaxGuardFrameCore';
import { SYNTAX_GUARD_WORKER_MAX_CHARS, syntaxGuardWorkerSource } from './editSyntaxGuardWorkerSource';

/** 语法守卫支持的脚本扩展名（与主线程相同口径） */
const SUPPORTED_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);

/** 单次 worker 语法检查超时（毫秒） */
const WORKER_REQUEST_TIMEOUT_MS = 15 * 1000;

/** worker 空闲回收时间（毫秒） */
const WORKER_IDLE_TIMEOUT_MS = 30 * 1000;

/** worker 最小句柄形状（测试可注入替身） */
export interface SyntaxGuardWorkerHandle {
  postMessage(message: unknown): void;
  on(event: 'message', listener: (value: unknown) => void): void;
  on(event: 'error', listener: (error: Error) => void): void;
  on(event: 'exit', listener: (code: number) => void): void;
  terminate(): Promise<unknown> | void;
  unref?(): void;
}

/** 宿主依赖（测试可注入） */
export interface SyntaxGuardWorkerDeps {
  createWorker?: () => SyntaxGuardWorkerHandle;
  idleMs?: number;
  requestTimeoutMs?: number;
}

/** 待处理请求 */
interface PendingGuardRequest {
  resolve: (result: EditSyntaxGuardResult) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/** 判断未知值是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** 解析应用根目录（worker 内据此解析 typescript） */
function resolveAppPath(): string {
  try {
    return app.getAppPath();
  } catch {
    return process.cwd();
  }
}

/** worker 不可用/失败时的主线程降级：括号启发式（与 worker 内口径一致） */
function fallbackResult(content: string): EditSyntaxGuardResult {
  const result = guardBracketBalance(content);
  return { ...result, source: 'heuristic' };
}

/** 校验并收敛 worker 返回的语法检查结果；非法形状返回 null */
function reviveGuardResult(value: unknown): EditSyntaxGuardResult | null {
  if (!isRecord(value) || typeof value.ok !== 'boolean' || !Array.isArray(value.issues)) {
    return null;
  }
  const issues: EditSyntaxGuardResult['issues'] = [];
  for (const rawIssue of value.issues) {
    if (!isRecord(rawIssue) || typeof rawIssue.line !== 'number' || typeof rawIssue.message !== 'string') {
      continue;
    }
    issues.push({ line: rawIssue.line, message: rawIssue.message });
  }
  return {
    checked: value.checked !== false,
    ok: value.ok,
    source: value.source === 'exact' || value.source === 'compiler' ? value.source : 'heuristic',
    issues,
  };
}

/** 主线程上下文兜底：worker 失败且为 JSON 时直接在主线程精确检查（JSON 通常较小） */
function fallbackResultFor(relPath: string, content: string): EditSyntaxGuardResult {
  if (relPath.toLowerCase().endsWith('.json')) {
    return guardJsonSyntax(content);
  }
  return fallbackResult(content);
}

/**
 * 创建语法守卫 worker 宿主。
 * 返回 guard 函数：调用方仅 await 一次，内部串行排队并由宿主管理 worker 生命周期。
 */
export function createSyntaxGuardWorker(deps: SyntaxGuardWorkerDeps = {}): {
  guard: (input: SyntaxGuardWorkerInput) => Promise<EditSyntaxGuardResult>;
  dispose: () => void;
} {
  const idleMs = deps.idleMs ?? WORKER_IDLE_TIMEOUT_MS;
  const requestTimeoutMs = deps.requestTimeoutMs ?? WORKER_REQUEST_TIMEOUT_MS;
  let worker: SyntaxGuardWorkerHandle | null = null;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  const pending = new Map<string, PendingGuardRequest>();
  let seq = 0;

  const clearIdle = (): void => {
    if (idleTimer !== null) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  };

  const resetWorker = (): void => {
    clearIdle();
    const current = worker;
    worker = null;
    if (current) {
      try {
        void current.terminate();
      } catch {
        /* worker 已退出 */
      }
    }
  };

  const failAll = (error: Error): void => {
    for (const request of pending.values()) {
      clearTimeout(request.timer);
      request.reject(error);
    }
    pending.clear();
  };

  const handleMessage = (value: unknown): void => {
    if (!isRecord(value) || typeof value.id !== 'string') {
      return;
    }
    const request = pending.get(value.id);
    if (!request) {
      return;
    }
    pending.delete(value.id);
    clearTimeout(request.timer);
    if (value.ok === true) {
      const revived = reviveGuardResult(value.result);
      if (revived) {
        request.resolve(revived);
      } else {
        request.reject(new Error('syntax guard worker 返回非法结果'));
      }
      return;
    }
    request.reject(new Error(typeof value.error === 'string' ? value.error : 'syntax guard worker 执行失败'));
  };

  const handleFailure = (error: Error): void => {
    resetWorker();
    failAll(error);
  };

  const createDefaultWorker = (): SyntaxGuardWorkerHandle =>
    new Worker(syntaxGuardWorkerSource, {
      eval: true,
      workerData: { appPath: resolveAppPath() },
    }) as unknown as SyntaxGuardWorkerHandle;

  const ensureWorker = (): SyntaxGuardWorkerHandle => {
    if (worker) {
      return worker;
    }
    const created = (deps.createWorker ?? createDefaultWorker)();
    created.on('message', handleMessage);
    created.on('error', (error) => handleFailure(error instanceof Error ? error : new Error(String(error))));
    created.on('exit', (code) => {
      if (worker !== created) {
        return;
      }
      handleFailure(new Error(`syntax guard worker 退出（code=${code}）`));
    });
    created.unref?.();
    worker = created;
    return created;
  };

  const scheduleIdle = (): void => {
    clearIdle();
    if (!worker || pending.size > 0) {
      return;
    }
    idleTimer = setTimeout(() => {
      idleTimer = null;
      if (pending.size > 0) {
        return;
      }
      resetWorker();
    }, idleMs);
    (idleTimer as { unref?: () => void }).unref?.();
  };

  /** 向 worker 发一次检查请求 */
  const runOnWorker = (input: SyntaxGuardWorkerTextInput): Promise<EditSyntaxGuardResult> => {
    let current: SyntaxGuardWorkerHandle;
    try {
      current = ensureWorker();
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
    const id = String(++seq);
    return new Promise<EditSyntaxGuardResult>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        resetWorker();
        reject(new Error('syntax guard worker 请求超时'));
      }, requestTimeoutMs);
      (timer as { unref?: () => void }).unref?.();
      pending.set(id, { resolve, reject, timer });
      try {
        current.postMessage({
          id,
          ext: input.ext,
          content: input.content,
          ...(input.ranges ? { ranges: input.ranges } : {}),
          ...(input.baselineContent !== undefined ? { baselineContent: input.baselineContent } : {}),
        });
      } catch (error) {
        pending.delete(id);
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  };

  /** 串行队列：同一时刻只向 worker 发送一个请求，避免大文本多份并发占用内存 */
  let queue: Promise<void> = Promise.resolve();

  const guard = (input: SyntaxGuardWorkerInput): Promise<EditSyntaxGuardResult> => {
    const task = async (): Promise<EditSyntaxGuardResult> => {
      if (input.ext === '.json') {
        return guardJsonSyntax(input.content);
      }
      if (!SUPPORTED_EXTENSIONS.has(input.ext)) {
        return { checked: false, ok: true, source: 'heuristic', issues: [] };
      }
      if (input.content.length > SYNTAX_GUARD_WORKER_MAX_CHARS) {
        return fallbackResult(input.content);
      }
      try {
        return await runOnWorker(input);
      } catch {
        // worker 失败/超时/退出：按主线程算法降级，保持写/改文件功能可用
        return fallbackResultFor(input.relPath ?? `source${input.ext}`, input.content);
      } finally {
        scheduleIdle();
      }
    };
    const run = queue.then(task, task);
    queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };

  const dispose = (): void => {
    clearIdle();
    resetWorker();
    failAll(new Error('syntax guard worker disposed'));
  };

  return { guard, dispose };
}

/** worker 文本检查输入（主线程→worker 最小载荷） */
export interface SyntaxGuardWorkerTextInput {
  /** 文件扩展名（.ts/.tsx/.js/...） */
  ext: string;
  /** 新内容 */
  content: string;
  /** 可选编辑区间（1-based 闭区间） */
  ranges?: ReadonlyArray<{ startLine: number; endLine: number }>;
  /** 可选编辑前基线内容 */
  baselineContent?: string;
  /** 原始相对路径（仅用于主线程 fallback 判断） */
  relPath?: string;
}

/** 守卫输入（相对路径 + 内容 + 可编辑区间/基线） */
export interface SyntaxGuardWorkerInput extends SyntaxGuardWorkerTextInput {
  relPath: string;
}

/** 宿主单例：主线程写/改文件共用（首次调用懒启动） */
const singleton = createSyntaxGuardWorker();

/**
 * 主线程写/改文件后的语法检查入口（与主线程 guardFileSyntax 兼容的同构返回）：
 * - 仅支持扩展名会发往 worker；JSON 在主线程走轻量 JSON.parse（小文件）；
 * - worker 异常/超时按括号启发式降级，调用方仍可拿到提示（不阻断写盘）。
 */
export function guardFileSyntaxOffMain(input: {
  relPath: string;
  content: string;
  ranges?: ReadonlyArray<{ startLine: number; endLine: number }>;
  baselineContent?: string;
}): Promise<EditSyntaxGuardResult> {
  const ext = input.relPath.slice(input.relPath.lastIndexOf('.')).toLowerCase();
  if (ext === '.json') {
    return singleton.guard({ relPath: input.relPath, content: input.content, ext });
  }
  return singleton.guard({
    relPath: input.relPath,
    content: input.content,
    ext,
    ...(input.ranges ? { ranges: input.ranges } : {}),
    ...(input.baselineContent !== undefined ? { baselineContent: input.baselineContent } : {}),
  });
}

/** 供测试清理宿主（终止 worker 并拒绝在途请求） */
export function disposeSyntaxGuardWorkerForTest(): void {
  singleton.dispose();
}

/** 供测试验证的纯函数：区间过滤与差集键（与 worker 同口径） */
export { filterSyntaxIssuesByRange, syntaxIssueKey };