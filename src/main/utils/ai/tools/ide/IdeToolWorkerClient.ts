// info IDE worker 主进程侧客户端：spawn 捆绑 Bun 常驻 worker，JSONL RPC 调用 IDE 上游工具
// info 生命周期：懒启动 → ready 握手 → 请求路由（超时/中止/流式）→ 崩溃自愈（退出后下次调用自动重启）

import { spawn, type SpawnOptions } from 'node:child_process';
import { dirname } from 'node:path';
import { StringDecoder } from 'node:string_decoder';

import { app } from 'electron';

import { resolveDshBunRuntime } from '../../../aiRuntime/runtimes/dsh/bunRuntime';
import { resolveYunaLspSettings } from '../../../aiRuntime/ide/settings/lspSettings';
import { writeKernelLspConfigFile } from '../../../aiRuntime/ide/chat/kernelLspConfigBridge';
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
  isKnownWorkerToMainFrameType,
  isWorkerToMainFrame,
  IdeToolJsonlParser,
  readFrameType,
  type IdeAsyncResultFrame,
  type IdeLspEventFrame,
  type IdeLspManageOp,
  type IdeSnapcompactFrame,
  type IdeSnapcompactResult,
  type IdeToolMainToWorkerFrame,
  type IdeToolName,
  type IdeToolResolveAction,
  type IdeToolWorkerToMainFrame,
  type IdeCapabilityHostInvokeFrame,
} from './protocol';
import { resolveIdeToolWorkerEntry } from './workerPaths';
import type { BrowserRelayEnsureResult } from './worker/browserRelayHost';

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
  /** 最近一次 ready 帧携带的引擎版本 */
  private engineVersion = '';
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
  /** 内核 LSP 事件监听器（lsp-event 帧广播；返回退订函数） */
  private readonly lspEventListeners = new Set<(frame: IdeLspEventFrame) => void>();
  /** 后台作业结果监听器（async-result 帧广播；返回退订函数） */
  private readonly asyncResultListeners = new Set<(frame: IdeAsyncResultFrame) => void>();
  /** 反向主机动作处理器（host-invoke 帧单播；未注册时直接回失败） */
  private hostInvokeHandler:
    | ((request: IdeCapabilityHostInvokeFrame) => Promise<unknown>)
    | null = null;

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
        browserMode: input.browserMode,
        browserPreferences: input.browserPreferences,
        forceBuiltinBrowser: input.forceBuiltinBrowser,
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

  /** 注册能力工具反向主机动作处理器；处理器异常统一转为失败应答 */
  onHostInvoke(handler: (request: IdeCapabilityHostInvokeFrame) => Promise<unknown>): () => void {
    this.hostInvokeHandler = handler;
    return () => {
      if (this.hostInvokeHandler === handler) {
        this.hostInvokeHandler = null;
      }
    };
  }

  /** 处理 worker 发起的反向主机调用：执行并按 invokeId 回包（不进入 RPC 超时表） */
  private async handleHostInvoke(frame: IdeCapabilityHostInvokeFrame): Promise<void> {
    if (!this.hostInvokeHandler) {
      this.writeFrame({
        type: 'host-invoke-result',
        invokeId: frame.invokeId,
        ok: false,
        error: '主机处理器未注册',
      });
      return;
    }
    try {
      const result = await this.hostInvokeHandler(frame);
      this.writeFrame({
        type: 'host-invoke-result',
        invokeId: frame.invokeId,
        ok: true,
        ...(result === undefined ? {} : { result }),
      });
    } catch (error) {
      this.writeFrame({
        type: 'host-invoke-result',
        invokeId: frame.invokeId,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /** 释放 worker 端会话（EditStore/快照清理） */
  /** 运行一次本地位图帧归档压缩（无 LLM、无网络，仅原生渲染） */
  async snapcompact(
    input: Omit<IdeSnapcompactFrame, 'op' | 'id'>,
  ): Promise<IdeSnapcompactResult> {
    await this.ensureReady();
    const result = await this.sendRequest(
      (id) => ({ op: 'snapcompact', id, ...input }),
      this.options.defaultCallTimeoutMs ?? DEFAULT_CALL_TIMEOUT_MS,
    );
    return result as IdeSnapcompactResult;
  }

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

  /** 确保 Yuna Browser Relay 已启动并返回连接状态 */
  async ensureBrowserRelay(): Promise<BrowserRelayEnsureResult> {
    await this.ensureReady();
    const result = await this.sendRequest(
      (id) => ({ op: 'browser-relay-ensure', id }),
      this.options.defaultCallTimeoutMs ?? DEFAULT_CALL_TIMEOUT_MS,
    );
    return result as BrowserRelayEnsureResult;
  }

  /** 取 IDE worker 引擎版本（扩展版本戳依赖） */
  async getEngineVersion(): Promise<string> {
    await this.ensureReady();
    return this.engineVersion;
  }

  /** 应用/丢弃暂存预览（ast_edit 等工具的 xd://resolve / xd://reject 决议） */
  async resolvePending(input: {
    sessionKey: string;
    cwd: string;
    action: IdeToolResolveAction;
    reason: string;
  }): Promise<unknown> {
    await this.ensureReady();
    this.touchSession(input.sessionKey);
    return this.sendRequest(
      (id) => ({
        op: 'resolve-pending',
        id,
        sessionKey: input.sessionKey,
        cwd: input.cwd,
        action: input.action,
        reason: input.reason,
      }),
      this.options.defaultCallTimeoutMs ?? DEFAULT_CALL_TIMEOUT_MS,
    );
  }

  /** 内核 LSP 管理操作（warmup/status/reload/shutdown）；worker 未就绪时按 NOT_READY 降级语义上抛 */
  async lspManage(manageOp: IdeLspManageOp, cwd?: string): Promise<unknown> {
    await this.ensureReady();
    return this.sendRequest(
      (id) => (cwd ? { op: 'lsp-manage', id, manageOp, cwd } : { op: 'lsp-manage', id, manageOp }),
      this.options.defaultCallTimeoutMs ?? DEFAULT_CALL_TIMEOUT_MS,
    );
  }

  /** 落盘后 LSP 直写同步（flush=false 时仅直写不采集；诊断由轮末 flush 调用采集） */
  async lspSync(
    cwd: string,
    absPath: string,
    content: string,
    sessionKey: string,
    kind: 'write' | 'edit',
    flush: boolean,
  ): Promise<unknown> {
    await this.ensureReady();
    return this.sendRequest(
      (id) => ({ op: 'lsp-sync', id, cwd, absPath, content, sessionKey, kind, flush }),
      this.options.defaultCallTimeoutMs ?? DEFAULT_CALL_TIMEOUT_MS,
    );
  }

  /** 格式化重写后的保存通知（didSave 扇出） */
  async lspSave(cwd: string, absPath: string): Promise<void> {
    await this.ensureReady();
    await this.sendRequest(
      (id) => ({ op: 'lsp-save', id, cwd, absPath }),
      this.options.defaultCallTimeoutMs ?? DEFAULT_CALL_TIMEOUT_MS,
    );
  }

  /** 订阅内核 LSP 事件（deferred-diagnostics/startup）；返回退订函数 */
  onLspEvent(listener: (frame: IdeLspEventFrame) => void): () => void {
    this.lspEventListeners.add(listener);
    return () => {
      this.lspEventListeners.delete(listener);
    };
  }

  /** 订阅后台作业结果（async-result 帧广播）；返回退订函数 */
  onAsyncResult(listener: (frame: IdeAsyncResultFrame) => void): () => void {
    this.asyncResultListeners.add(listener);
    return () => {
      this.asyncResultListeners.delete(listener);
    };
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
      // info 内核 LSP 会话设置随启动注入（overrides JSON；缺省不注入保持上游默认值）
      env: buildWorkerEnv(this.options.lspOverrides, this.options.userDataDir),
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
      const frameType = readFrameType(frame);
      if (frameType && !isKnownWorkerToMainFrameType(frameType)) {
        // info 未知事件类型：忽略且仅留 debug 观测，不中断 RPC 循环
        this.log('debug', `忽略未知 IDE worker 帧类型: ${frameType}`);
      } else {
        this.log('warn', `IDE worker 下行帧不合法 (type=${frameType ?? 'unknown'})`);
      }
      return;
    }
    switch (frame.type) {
      case 'ready':
        this.readyDone = true;
        this.engineVersion = frame.ideToolVersion;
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
      case 'lsp-manage-result':
        // info 管理应答复用 pending 表按 id 收口；失败转为通用错误
        if (frame.ok) {
          this.settle(frame.id, undefined, frame.result);
        } else {
          this.settle(frame.id, new IdeToolRpcError('TOOL_ERROR', frame.error ?? 'LSP 管理操作失败', false));
        }
        break;
      case 'lsp-event':
        // info 事件帧不关联请求，广播给全部监听器（监听器异常不阻断分发）
        for (const listener of [...this.lspEventListeners]) {
          try {
            listener(frame);
          } catch (error) {
            this.log('warn', `LSP 事件监听器异常: ${String(error)}`);
          }
        }
        break;
      case 'async-result':
        // info 后台作业结果帧不关联请求，广播给全部监听器（监听器异常不阻断分发）
        for (const listener of [...this.asyncResultListeners]) {
          try {
            listener(frame);
          } catch (error) {
            this.log('warn', `后台作业结果监听器异常: ${String(error)}`);
          }
        }
        break;
      case 'host-invoke':
        // info 反向主机请求独立收口，异常由 handleHostInvoke 转为失败应答
        void this.handleHostInvoke(frame);
        break;
      default:
        // info 未来帧类型防御：忽略并留 debug 观测，不让分发循环崩溃
        this.log('debug', `忽略未处理 IDE worker 帧: ${readFrameType(frame) ?? 'unknown'}`);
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

/** 获取进程级 IDE worker 客户端单例（懒创建；内核 LSP overrides 随启动注入 worker env） */
export function getIdeToolWorkerClient(): IdeToolWorkerClient {
  if (!singleton) {
    // info 设置读取失败时保持上游默认值（内核轨开关缺省开启）
    let lspOverrides: Record<string, unknown> | undefined;
    try {
      // info servers 落内核原生用户配置文件（异步尽力而为；不阻塞单例创建）
      const settings = resolveYunaLspSettings();
      if (Object.keys(settings.servers).length > 0) {
        void writeKernelLspConfigFile(settings.servers).catch(() => undefined);
      }
      lspOverrides = resolveWorkerLspOverrides();
    } catch {
      lspOverrides = undefined;
    }
    // info 用户数据目录读取失败时不注入，worker 侧回落临时目录
    let userDataDir: string | undefined;
    try {
      userDataDir = app.getPath('userData');
    } catch {
      userDataDir = undefined;
    }
    singleton = new IdeToolWorkerClient({ lspOverrides, userDataDir });
  }
  return singleton;
}

/** 读取 yuna lsp 设置为 worker 下发的扁平 overrides 形状（enabled/lazy/... 8 项；worker 侧按扁平字段读取） */
export function resolveWorkerLspOverrides(): Record<string, unknown> {
  const settings = resolveYunaLspSettings();
  return {
    enabled: settings.enabled,
    lazy: settings.lazy,
    shared: settings.shared,
    formatOnWrite: settings.formatOnWrite,
    diagnosticsOnWrite: settings.diagnosticsOnWrite,
    diagnosticsOnEdit: settings.diagnosticsOnEdit,
    diagnosticsDeduplicate: settings.diagnosticsDeduplicate,
    requestTimeout: settings.requestTimeout,
  };
}

/** 重置单例（仅测试使用；进行中请求随旧实例退出收口） */
export function resetIdeToolWorkerClientForTests(): void {
  singleton?.shutdown();
  singleton = null;
}
