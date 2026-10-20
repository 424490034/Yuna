// info IDE worker 主进程侧客户端：spawn 捆绑 Bun 常驻 worker，JSONL RPC 调用 IDE 上游工具
// info 生命周期：懒启动 → ready 握手 → 请求路由（超时/中止/流式）→ 崩溃自愈（退出后下次调用自动重启）

import { spawn, type SpawnOptions } from 'node:child_process';
import { dirname } from 'node:path';
import { StringDecoder } from 'node:string_decoder';

import { resolveDshBunRuntime } from '../../../aiRuntime/runtimes/dsh/bunRuntime';
import {
  buildWorkerEnv,
  IdeToolRpcError,
  type IdeToolCallInput,
  type IdeToolSpawnImpl,
  type IdeToolWorkerClientOptions,
  type IdeToolWorkerProcess,
} from './clientTypes';
import {
  encodeOmpFrame,
  isWorkerToMainFrame,
  IdeToolJsonlParser,
  type IdeToolMainToWorkerFrame,
  type IdeToolName,
  type IdeToolWorkerToMainFrame,
} from './protocol';
import { resolveIdeToolWorkerEntry } from './workerPaths';

/** 进行中请求条目（定时器/中止监听随请求清理） */
interface PendingRequest {
  /** 成功回包 */
  resolve: (result: unknown) => void;
  /** 失败回包 */
  reject: (error: IdeToolRpcError) => void;
  /** 流式增量回调 */
  onUpdate?: (partial: unknown) => void;
  /** 超时定时器 */
  timer: NodeJS.Timeout;
  /** 外部中止信号 */
  signal?: AbortSignal;
  /** 中止监听（settle 时移除） */
  onAbort: () => void;
}

/** ready 握手默认超时 */
const DEFAULT_READY_TIMEOUT_MS = 30_000;
/** 请求默认超时 */
const DEFAULT_CALL_TIMEOUT_MS = 60_000;
/** 主进程侧会话 LRU 默认上限 */
const DEFAULT_SESSION_LIMIT = 32;
/** stderr 环形缓冲保留字符数（崩溃信息附带尾部） */
const STDERR_TAIL_CHARS = 8 * 1024;

/** 默认 spawn 实现（node child_process，结构适配 IdeToolWorkerProcess 最小面） */
const defaultSpawnImpl: IdeToolSpawnImpl = (command, args, options: SpawnOptions) =>
  // info ChildProcess 与最小行为面结构兼容（on 重载差异需单点断言）
  spawn(command, args, { ...options, stdio: ['pipe', 'pipe', 'pipe'] }) as unknown as IdeToolWorkerProcess;

export class IdeToolWorkerClient {
  /** 活跃子进程（退出/未启动为 null） */
  private child: IdeToolWorkerProcess | null = null;
  /** 启动 Promise（并发调用共享同一次启动） */
  private starting: Promise<void> | null = null;
  /** ready 握手完成标记 */
  private readyDone = false;
  /** ready 握手 resolve（start 期间挂起） */
  private readyResolve: (() => void) | null = null;
  /** ready 握手 reject（start 期间挂起） */
  private readyReject: ((error: IdeToolRpcError) => void) | null = null;
  /** 请求 id 自增器 */
  private nextId = 1;
  /** 进行中请求表（按 id 路由） */
  private readonly pending = new Map<number, PendingRequest>();
  /** 连续超时次数（达到阈值即回收可能挂死的 worker） */
  private timeoutStreak = 0;
  /** 会话 LRU（插入序即使用序） */
  private readonly sessions = new Map<string, true>();
  /** stderr 尾部环形缓冲 */
  private stderrTail = '';
  /** UTF-8 流式解码器（每次启动重建，避免跨会话残片） */
  private decoder = new StringDecoder('utf-8');
  /** JSONL 解析器（损坏帧按协议异常记录） */
  private readonly parser = new IdeToolJsonlParser<IdeToolWorkerToMainFrame>((reason) => {
    this.log('warn', `IDE worker 协议异常（损坏帧）: ${reason}`);
  });
  /** 构造选项 */
  private readonly options: IdeToolWorkerClientOptions;

  constructor(options: IdeToolWorkerClientOptions = {}) {
    this.options = options;
  }

  /** 确保 worker 已启动并完成握手（已就绪直接返回） */
  async ensureReady(): Promise<void> {
    if (this.child && this.readyDone) return;
    if (!this.starting) {
      this.starting = this.start().finally(() => {
        this.starting = null;
      });
    }
    await this.starting;
  }

  /** 调用 IDE 工具（update 流式透传；超时/中止即时收口并通知 worker 取消） */
  async call(input: IdeToolCallInput): Promise<unknown> {
    await this.ensureReady();
    if (input.signal?.aborted) {
      throw new IdeToolRpcError('CANCELLED', '调用已中止', false);
    }
    this.touchSession(input.sessionKey);
    return this.sendRequest(
      (id) => ({
        op: 'call',
        id,
        sessionKey: input.sessionKey,
        cwd: input.cwd,
        model: input.model,
        tool: input.tool,
        params: input.params,
      }),
      input.timeoutMs ?? this.options.defaultCallTimeoutMs ?? DEFAULT_CALL_TIMEOUT_MS,
      input.signal,
      input.onUpdate,
    );
  }

  /** 取工具动态描述与参数 schema（edit 按活跃模型分档产出变体） */
  async describe(tool: IdeToolName, model?: string): Promise<{ description: string; parameters: unknown }> {
    await this.ensureReady();
    const result = await this.sendRequest(
      (id) => ({ op: 'describe', id, tool, model }),
      this.options.defaultCallTimeoutMs ?? DEFAULT_CALL_TIMEOUT_MS,
    );
    return result as { description: string; parameters: unknown };
  }

  /** 释放 worker 端会话（EditStore/快照清理） */
  async disposeSession(sessionKey: string): Promise<void> {
    await this.ensureReady();
    await this.sendRequest(
      (id) => ({ op: 'dispose', id, sessionKey }),
      this.options.defaultCallTimeoutMs ?? DEFAULT_CALL_TIMEOUT_MS,
    );
    this.sessions.delete(sessionKey);
  }

  /** 回合结束冻结（停止外部浏览器标签页的动画占用） */
  async freezeSession(sessionKey: string): Promise<void> {
    await this.ensureReady();
    await this.sendRequest(
      (id) => ({ op: 'freeze', id, sessionKey }),
      this.options.defaultCallTimeoutMs ?? DEFAULT_CALL_TIMEOUT_MS,
    );
  }

  /** 存活探测（冒烟/健康检查） */
  async ping(): Promise<{ pong: boolean; bunVersion: string }> {
    await this.ensureReady();
    const result = await this.sendRequest(
      (id) => ({ op: 'ping', id }),
      this.options.defaultCallTimeoutMs ?? DEFAULT_CALL_TIMEOUT_MS,
    );
    return result as { pong: boolean; bunVersion: string };
  }

  /** 停止 worker（进行中请求经 exit 收口拒绝） */
  shutdown(): void {
    this.child?.kill();
    this.child = null;
    this.readyDone = false;
  }

  /** 启动 worker：解析捆绑 Bun → spawn → 等待 ready 握手 */
  private async start(): Promise<void> {
    const bunPath = await (this.options.bunResolver ?? resolveDshBunRuntime)();
    const entry = this.options.workerEntry ?? resolveIdeToolWorkerEntry();
    const child = (this.options.spawnImpl ?? defaultSpawnImpl)(bunPath, ['--no-env-file', entry], {
      cwd: dirname(entry),
      env: buildWorkerEnv(),
      windowsHide: true,
    });
    this.child = child;
    this.stderrTail = '';
    this.decoder = new StringDecoder('utf-8');
    const handshake = new Promise<void>((resolve, reject) => {
      this.readyResolve = resolve;
      this.readyReject = reject;
    });
    const readyTimeoutMs = this.options.readyTimeoutMs ?? DEFAULT_READY_TIMEOUT_MS;
    const readyTimer = setTimeout(() => {
      this.readyReject?.(new IdeToolRpcError('NOT_READY', `IDE worker 握手超时 (${readyTimeoutMs}ms)`, true));
      this.readyReject = null;
      child.kill();
    }, readyTimeoutMs);
    child.stdout.on('data', (chunk) => {
      this.consumeStdout(this.decoder.write(chunk));
    });
    child.stderr.on('data', (chunk) => {
      const text = typeof chunk === 'string' ? chunk : chunk.toString('utf-8');
      this.stderrTail = (this.stderrTail + text).slice(-STDERR_TAIL_CHARS);
    });
    child.on('exit', (code, exitSignal) => this.handleExit(code, exitSignal, child));
    child.on('error', (error) => this.handleExit(null, String(error), child));
    try {
      await handshake;
    } finally {
      clearTimeout(readyTimer);
    }
  }

  /** 解析 stdout 文本并逐帧分发 */
  private consumeStdout(text: string): void {
    for (const frame of this.parser.push(text)) {
      this.handleFrame(frame);
    }
  }

  /** 下行帧分发：握手/应答/增量/日志 */
  private handleFrame(frame: IdeToolWorkerToMainFrame): void {
    if (!isWorkerToMainFrame(frame)) {
      this.log('warn', 'IDE worker 下行帧不合法');
      return;
    }
    switch (frame.type) {
      case 'ready':
        this.readyDone = true;
        this.log('info', `IDE worker 就绪 (IDE=${frame.ideToolVersion}, tools=${frame.tools.length})`);
        this.readyResolve?.();
        this.readyResolve = null;
        this.readyReject = null;
        break;
      case 'ok':
        this.settle(frame.id, undefined, frame.result);
        break;
      case 'error':
        this.settle(frame.id, new IdeToolRpcError(frame.code, frame.message, frame.recoverable));
        break;
      case 'update':
        this.pending.get(frame.id)?.onUpdate?.(frame.partial);
        break;
      case 'log':
        this.log(frame.level, frame.message);
        break;
      default:
        break;
    }
  }

  /** 退出收口：拒绝全部进行中请求（CRASHED 可恢复），清空握手与子进程状态（仅处理当前进程，旧进程残留退出事件直接忽略） */
  private handleExit(code: number | null, signal: string | null, source: IdeToolWorkerProcess): void {
    // info shutdown 后旧进程 exit 异步到达时新进程可能已在启动，此事件不得污染新进程状态
    if (this.child !== source) return;
    this.child = null;
    this.readyDone = false;
    this.parser.flush();
    const tail = this.stderrTail.trim();
    const crash = new IdeToolRpcError(
      'CRASHED',
      `IDE worker 已退出 (code=${code ?? signal ?? 'unknown'})${tail ? `: ${tail}` : ''}`,
      true,
    );
    this.readyReject?.(crash);
    this.readyResolve = null;
    this.readyReject = null;
    for (const [id, entry] of [...this.pending]) {
      this.pending.delete(id);
      clearTimeout(entry.timer);
      entry.signal?.removeEventListener('abort', entry.onAbort);
      entry.reject(crash);
    }
  }

  /** 发送请求帧并等待应答（id 路由 + 超时 + 中止收口） */
  private sendRequest(
    build: (id: number) => IdeToolMainToWorkerFrame,
    timeoutMs: number,
    signal?: AbortSignal,
    onUpdate?: (partial: unknown) => void,
  ): Promise<unknown> {
    const id = this.nextId++;
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        // info 超时收口：拒绝并通知 worker 取消，防止 worker 端继续执行
        this.writeFrame({ op: 'cancel', targetId: id });
        this.settle(id, new IdeToolRpcError('TIMEOUT', `IDE 请求超时 (${timeoutMs}ms)`, true));
        // info 连续超时熔断：worker 可能被死循环脚本挂死（取消帧无法投递），
        // info 连续两次超时即回收 worker，下一次调用以全新进程重建会话
        this.timeoutStreak += 1;
        if (this.timeoutStreak >= 2) {
          this.timeoutStreak = 0;
          this.shutdown();
        }
      }, timeoutMs);
      const onAbort = () => {
        this.writeFrame({ op: 'cancel', targetId: id });
        this.settle(id, new IdeToolRpcError('CANCELLED', '调用已中止', false));
      };
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
      this.pending.set(id, { resolve, reject, onUpdate, timer, signal, onAbort });
      this.writeFrame(build(id));
    });
  }

  /** 统一收口：清定时器/移除中止监听/移出请求表后回包 */
  private settle(id: number, error?: IdeToolRpcError, result?: unknown): void {
    const entry = this.pending.get(id);
    if (!entry) return;
    this.pending.delete(id);
    clearTimeout(entry.timer);
    entry.signal?.removeEventListener('abort', entry.onAbort);
    // info 成功应答即清零连续超时计数（单次慢调用不应触发熔断）
    if (!error) {
      this.timeoutStreak = 0;
    }
    if (error) entry.reject(error);
    else entry.resolve(result);
  }

  /** 写一帧到 worker stdin（worker 未启动/已退出时静默丢弃，后续调用会触发重启） */
  private writeFrame(frame: IdeToolMainToWorkerFrame): void {
    if (!this.child) return;
    try {
      this.child.stdin.write(encodeOmpFrame(frame));
    } catch (error) {
      this.log('warn', `IDE worker 写帧失败: ${String(error)}`);
    }
  }

  /** 触碰会话 LRU；超限淘汰最旧会话并通知 worker 释放 */
  private touchSession(sessionKey: string): void {
    this.sessions.delete(sessionKey);
    this.sessions.set(sessionKey, true);
    const limit = this.options.sessionLimit ?? DEFAULT_SESSION_LIMIT;
    while (this.sessions.size > limit) {
      const oldest = this.sessions.keys().next().value;
      if (oldest === undefined) break;
      this.sessions.delete(oldest);
      void this.disposeSession(oldest).catch(() => {});
    }
  }

  /** 诊断日志出口（默认吞掉，测试/上层可注入） */
  private log(level: 'debug' | 'info' | 'warn' | 'error', message: string): void {
    this.options.onLog?.(level, message);
  }
}

// info 进程级单例：IDE worker 全主进程共用一个 Bun 子进程
let singleton: IdeToolWorkerClient | null = null;

/** 获取进程级 IDE worker 客户端单例（懒创建） */
export function getIdeToolWorkerClient(): IdeToolWorkerClient {
  if (!singleton) singleton = new IdeToolWorkerClient();
  return singleton;
}

/** 重置单例（仅测试使用；进行中请求随旧实例退出收口） */
export function resetIdeToolWorkerClientForTests(): void {
  singleton?.shutdown();
  singleton = null;
}
