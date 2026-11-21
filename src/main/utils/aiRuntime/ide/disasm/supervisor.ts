import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';

import type { DisasmBackend } from './backend';
import { DisasmError, errorMessage } from './errors';
import type { FileLockHandle } from './fileLock';
import type { DatabaseInfo, DisasmWorkerRuntime, WorkerMethod } from './protocol';
import { databaseRef, type DatabaseLocation, type FatSelection } from './store';

/** worker 应答中断的宽限时间 */
const INTERRUPT_GRACE_MS = 5_000;
/** close 请求预算 */
const CLOSE_TIMEOUT_MS = 120_000;
/** 脏数据库空闲自动保存延迟 */
const AUTOSAVE_IDLE_MS = 10_000;
/** 关闭后等待 worker 退出时间 */
const EXIT_GRACE_MS = 10_000;
/** 连接建立超时 */
const CONNECT_TIMEOUT_MS = 30_000;
/** 连接重试间隔 */
const CONNECT_RETRY_MS = 100;
/** 日志尾部字节数 */
const LOG_TAIL_BYTES = 64 * 1024;
/** 日志尾部行数 */
const LOG_TAIL_LINES = 20;
/** worker 令牌环境变量 */
export const DISASM_WORKER_TOKEN_ENV = 'YUNA_DISASM_WORKER_TOKEN';

/** worker 监听地址与日志 */
export interface WorkerFiles {
  /** Windows/Node 统一使用的端口文件 */
  endpoint: string;
  /** 日志文件 */
  logPath: string;
}

/** 单次请求取消与截止时间 */
export interface WorkerRequestOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
}

/** worker open 结果 */
interface OpenResult extends DatabaseInfo {
  idb: string;
}

/** worker 协议响应 */
type WorkerResponse =
  | { id: number; ok: true; result: unknown; dirty?: boolean }
  | { id: number; ok: false; message: string };

/** 请求竞速结果 */
type RequestOutcome = { kind: 'response'; value: unknown } | { kind: 'interrupted' };

/** 可被序列化的 worker 状态，供 daemon 宿主共享 */
export interface WorkerState {
  pid: number;
  endpoint: string;
  token: string;
  logPath: string;
  idbPath: string;
  info: DatabaseInfo;
}

/** 延迟计时器，可取消且不阻止事件循环退出 */
function delay(ms: number): { promise: Promise<void>; cancel(): void } {
  let timer: NodeJS.Timeout | undefined;
  const promise = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
    timer.unref();
  });
  return {
    promise,
    cancel: () => {
      if (timer) {
        clearTimeout(timer);
      }
    },
  };
}

/** 解析 worker 响应帧 */
function parseWorkerResponse(frame: unknown, label: string): WorkerResponse | null {
  if (typeof frame !== 'object' || frame === null) {
    return null;
  }
  const record = frame as Record<string, unknown>;
  if (typeof record.id !== 'number' || typeof record.ok !== 'boolean') {
    return null;
  }
  if (record.ok) {
    const dirty = typeof record.dirty === 'boolean' ? record.dirty : undefined;
    return {
      id: record.id,
      ok: true,
      result: 'result' in record ? record.result : undefined,
      ...(dirty === undefined ? {} : { dirty }),
    };
  }
  const error = record.error;
  let message = `${label} worker request failed`;
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const raw = (error as Record<string, unknown>).message;
    if (typeof raw === 'string') {
      message = raw;
    }
  }
  return { id: record.id, ok: false, message };
}

/** 读取 worker 端口文件并建立 TCP 连接；未就绪返回 undefined */
async function dial(endpoint: string): Promise<net.Socket | undefined> {
  try {
    const text = await fs.promises.readFile(endpoint, 'utf8');
    const port = Number.parseInt(text, 10);
    if (!Number.isInteger(port)) {
      return undefined;
    }
    return await new Promise<net.Socket | undefined>((resolve) => {
      const socket = net.connect({ host: '127.0.0.1', port });
      const timer = setTimeout(() => {
        socket.destroy();
        resolve(undefined);
      }, CONNECT_RETRY_MS * 10);
      socket.once('connect', () => {
        clearTimeout(timer);
        socket.setNoDelay(true);
        resolve(socket);
      });
      socket.once('error', () => {
        clearTimeout(timer);
        socket.destroy();
        resolve(undefined);
      });
    });
  } catch {
    return undefined;
  }
}

/** 读取日志尾部 */
async function logTail(logPath: string): Promise<string> {
  try {
    const handle = await fs.promises.open(logPath, 'r');
    try {
      const stat = await handle.stat();
      const start = Math.max(0, stat.size - LOG_TAIL_BYTES);
      const length = stat.size - start;
      const buffer = Buffer.alloc(length);
      await handle.read(buffer, 0, length, start);
      return buffer
        .toString('utf8')
        .trimEnd()
        .split('\n')
        .slice(-LOG_TAIL_LINES)
        .join('\n');
    } finally {
      await handle.close();
    }
  } catch {
    return '';
  }
}

/** 一个打开的数据库，由专用 Python worker 进程驱动 */
export class DisasmWorker {
  /** 数据库注册 id */
  readonly id: string;
  /** 后端 */
  readonly backend: DisasmBackend;
  /** 原始二进制或数据库路径 */
  readonly sourcePath: string;
  /** universal 二进制切片 */
  readonly fat?: FatSelection;
  /** worker 进程号 */
  readonly pid: number;
  readonly #endpoint: string;
  readonly #token: string;
  readonly #logPath: string;
  readonly #lock: FileLockHandle;
  readonly #exited: Promise<number | null>;
  #idbPath: string;
  #info: DatabaseInfo = { module: '', format: '', arch: '', bitness: 0 };
  #connection: Promise<net.Socket>;
  #connectionClosed: Promise<void> = Promise.resolve();
  #queue: Promise<void> = Promise.resolve();
  #pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  #nextId = Date.now() * 1000;
  #logTail = '';
  #gone = false;
  #exitCode: number | null = null;
  #opened = false;
  #closing: Promise<void> | null = null;
  #dirty = false;
  #execSinceSave = false;
  #active = 0;
  #current: { method: WorkerMethod; startedAt: number } | null = null;
  #lastUsed = Date.now();
  #autosaveTimer: NodeJS.Timeout | undefined;
  #onActivity: () => void = () => {};

  private constructor(
    backend: DisasmBackend,
    loc: DatabaseLocation,
    lock: FileLockHandle,
    child: ChildProcess,
    files: WorkerFiles & { token: string },
  ) {
    if (typeof child.pid !== 'number') {
      throw new DisasmError('worker-exited', 'worker process did not report a pid');
    }
    this.backend = backend;
    this.id = loc.id;
    this.sourcePath = loc.sourcePath;
    this.fat = loc.fat;
    this.pid = child.pid;
    this.#idbPath = loc.openPath;
    this.#lock = lock;
    this.#endpoint = files.endpoint;
    this.#token = files.token;
    this.#logPath = files.logPath;
    this.#exited = new Promise<number | null>((resolve) => {
      child.once('exit', (code) => resolve(code));
      child.once('error', () => resolve(null));
    });
    this.#connection = this.#connect();
    this.#connection.catch(() => undefined);
    void this.#exited.then((code) => this.#onExit(code));
  }

  /** 启动 detached worker 并连接；调用方需先持锁并准备好目录 */
  static async spawn(
    backend: DisasmBackend,
    loc: DatabaseLocation,
    runtime: DisasmWorkerRuntime,
    lock: FileLockHandle,
    files: WorkerFiles,
  ): Promise<DisasmWorker> {
    const token = randomUUID();
    await fs.promises.mkdir(path.dirname(files.logPath), { recursive: true });
    await fs.promises.mkdir(path.dirname(files.endpoint), { recursive: true });
    await fs.promises.rm(files.endpoint, { force: true });
    const log = fs.openSync(files.logPath, 'a');
    let child: ChildProcess;
    try {
      child = spawn(runtime.command, [...runtime.baseArgs, '--port-file', files.endpoint], {
        cwd: loc.dir,
        env: { ...runtime.env, [DISASM_WORKER_TOKEN_ENV]: token },
        stdio: ['ignore', log, log],
        detached: true,
        windowsHide: true,
      });
      child.unref();
    } catch (error) {
      throw new DisasmError('worker-exited', `failed to start ${backend.label} worker: ${errorMessage(error)}`);
    } finally {
      fs.closeSync(log);
    }
    return new DisasmWorker(backend, loc, lock, child, { ...files, token });
  }

  /** 打开或创建数据库 */
  async open(loc: DatabaseLocation): Promise<void> {
    try {
      const opened = await this.request<OpenResult>('open', {
        path: loc.openPath,
        new: loc.isNew,
        binary: loc.stagedPath,
        project: loc.dir,
      });
      if (this.#gone) {
        throw this.#exitError();
      }
      this.#markOpen(opened);
    } catch (error) {
      await this.kill();
      throw error;
    }
  }

  /** 记录打开状态 */
  #markOpen(opened: OpenResult): void {
    this.#idbPath = opened.idb;
    this.#info = {
      module: opened.module,
      format: opened.format,
      arch: opened.arch,
      bitness: opened.bitness,
    };
    this.#opened = true;
    this.#scheduleAutosave();
  }

  /** 可序列化状态 */
  state(): WorkerState {
    return {
      pid: this.pid,
      endpoint: this.#endpoint,
      token: this.#token,
      logPath: this.#logPath,
      idbPath: this.#idbPath,
      info: this.#info,
    };
  }

  /** 注册活动回调 */
  onActivity(listener: () => void): void {
    this.#onActivity = listener;
  }

  /** 数据库引用 */
  get ref(): string {
    return databaseRef(this);
  }

  /** 是否已完成打开 */
  get opened(): boolean {
    return this.#opened;
  }

  /** worker 是否仍在运行 */
  get running(): boolean {
    return !this.#gone;
  }

  /** 后端报告的数据库路径 */
  get idbPath(): string {
    return this.#idbPath;
  }

  /** 加载器信息 */
  get info(): DatabaseInfo {
    return this.#info;
  }

  /** close 是否需要保存 */
  get needsSave(): boolean {
    return this.#dirty || this.#execSinceSave;
  }

  /** 退出码 */
  get exited(): Promise<number | null> {
    return this.#exited;
  }

  /** 最近请求时间 */
  get lastUsed(): number {
    return this.#lastUsed;
  }

  /** 是否有排队或执行中的请求 */
  get busy(): boolean {
    return this.#active > 0;
  }

  /** 当前执行请求 */
  get current(): { method: WorkerMethod; startedAt: number } | null {
    return this.#current;
  }

  /** 执行一条请求，按到达顺序串行化 */
  async request<T>(method: WorkerMethod, params: object, options: WorkerRequestOptions = {}): Promise<T> {
    if (this.#gone) {
      throw this.#exitError();
    }
    const { signal, timeoutMs } = options;
    const deadline = timeoutMs === undefined ? undefined : Date.now() + timeoutMs;
    if (this.#active++ === 0) {
      this.#onActivity();
    }
    this.#lastUsed = Date.now();
    this.#clearAutosave();
    const previous = this.#queue;
    let releaseTurn: () => void = () => {};
    this.#queue = new Promise<void>((resolve) => {
      releaseTurn = resolve;
    });
    try {
      await this.#waitTurn(previous, signal, timeoutMs);
      const remaining = deadline === undefined ? undefined : Math.max(1, deadline - Date.now());
      const value = await this.#send(method, params, { signal, timeoutMs: remaining });
      if (method === 'exec') {
        this.#execSinceSave = true;
      } else if (method === 'save') {
        this.#execSinceSave = false;
      }
      return value as T;
    } finally {
      releaseTurn();
      if (--this.#active === 0) {
        this.#scheduleAutosave();
        this.#onActivity();
      }
    }
  }

  /** 等待队列轮次，受取消与超时约束 */
  async #waitTurn(
    previous: Promise<void>,
    signal: AbortSignal | undefined,
    timeoutMs: number | undefined,
  ): Promise<void> {
    if (signal?.aborted) {
      throw new DisasmError('timeout', `${this.backend.label} request aborted`);
    }
    if (timeoutMs === undefined) {
      await previous;
      return;
    }
    const wait = delay(timeoutMs);
    try {
      let aborted = false;
      const onAbort = (): void => {
        aborted = true;
      };
      signal?.addEventListener('abort', onAbort, { once: true });
      const ready = await Promise.race([
        previous.then(() => true),
        wait.promise.then(() => false),
      ]);
      signal?.removeEventListener('abort', onAbort);
      if (aborted) {
        throw new DisasmError('timeout', `${this.backend.label} request aborted`);
      }
      if (ready) {
        return;
      }
    } finally {
      wait.cancel();
    }
    const running = this.#current;
    throw new DisasmError(
      'timeout',
      running
        ? `${this.backend.label} ${this.id} busy: ${running.method} running for ${Math.round((Date.now() - running.startedAt) / 1000)}s; retry later or raise timeout`
        : `${this.backend.label} ${this.id} busy: queued requests did not finish within ${Math.round(timeoutMs / 1000)}s`,
    );
  }

  /** 安排脏库空闲自动保存 */
  #scheduleAutosave(): void {
    this.#clearAutosave();
    if (!this.#opened || this.#closing || this.#gone || !this.#dirty) {
      return;
    }
    this.#autosaveTimer = setTimeout(() => {
      if (this.#active > 0 || this.#closing) {
        return;
      }
      this.request('save', {}, { timeoutMs: CLOSE_TIMEOUT_MS }).catch(() => undefined);
    }, AUTOSAVE_IDLE_MS);
    this.#autosaveTimer.unref();
  }

  /** 清除自动保存计时器 */
  #clearAutosave(): void {
    if (this.#autosaveTimer) {
      clearTimeout(this.#autosaveTimer);
      this.#autosaveTimer = undefined;
    }
  }

  /** 关闭 worker；save 为 true 时先保存 */
  close(options: { save: boolean }): Promise<void> {
    this.#closing ??= this.#close(options.save);
    return this.#closing;
  }

  /** 关闭实现 */
  async #close(save: boolean): Promise<void> {
    try {
      await this.request('close', { save }, { timeoutMs: CLOSE_TIMEOUT_MS });
      const grace = delay(EXIT_GRACE_MS);
      const exited = await Promise.race([
        this.#exited.then(() => true),
        grace.promise.then(() => false),
      ]);
      grace.cancel();
      if (!exited) {
        await this.kill();
      }
    } catch (error) {
      await this.kill();
      throw error;
    }
  }

  /** 建立连接并认证 */
  async #connect(): Promise<net.Socket> {
    const deadline = Date.now() + CONNECT_TIMEOUT_MS;
    for (;;) {
      if (this.#gone) {
        throw this.#exitError();
      }
      const socket = await dial(this.#endpoint);
      if (socket) {
        if (this.#gone) {
          socket.destroy();
          throw this.#exitError();
        }
        this.#attach(socket);
        socket.write(`${JSON.stringify({ token: this.#token })}\n`);
        return socket;
      }
      if (Date.now() > deadline) {
        await this.kill();
        throw new DisasmError(
          'timeout',
          `${this.backend.label} worker for ${this.id} did not accept a connection within ${CONNECT_TIMEOUT_MS / 1000}s; see ${this.#logPath}`,
        );
      }
      await new Promise<void>((resolve) => {
        setTimeout(resolve, CONNECT_RETRY_MS);
      });
    }
  }

  /** 挂接 socket 事件 */
  #attach(socket: net.Socket): void {
    let closedResolve: () => void = () => {};
    this.#connectionClosed = new Promise<void>((resolve) => {
      closedResolve = resolve;
    });
    const decoder = new TextDecoder();
    let buffered = '';
    const onData = (chunk: Buffer): void => {
      buffered += decoder.decode(chunk, { stream: true });
      let newline = buffered.indexOf('\n');
      while (newline !== -1) {
        const line = buffered.slice(0, newline).trim();
        buffered = buffered.slice(newline + 1);
        if (line) {
          this.#onLine(line);
        }
        newline = buffered.indexOf('\n');
      }
    };
    const onClose = (): void => {
      closedResolve();
      if (this.#gone) {
        return;
      }
      const error = new DisasmError(
        'worker-exited',
        `${this.backend.label} worker connection for ${this.id} dropped`,
      );
      for (const entry of this.#pending.values()) {
        entry.reject(error);
      }
      this.#pending.clear();
      this.#connection = this.#connect();
      this.#connection.catch(() => undefined);
    };
    socket.on('data', onData);
    socket.once('close', onClose);
    socket.once('error', onClose);
  }

  /** 写入一帧 */
  async #writeFrame(frame: string): Promise<void> {
    const socket = await this.#connection;
    if (socket.destroyed) {
      throw new DisasmError('worker-exited', `${this.backend.label} worker for ${this.id} is gone`);
    }
    await new Promise<void>((resolve, reject) => {
      socket.write(`${frame}\n`, (error) => {
        if (error) {
          reject(error);
          return;
        }
        resolve();
      });
    });
  }

  /** 发送一条请求并处理超时/中断 */
  async #send(method: WorkerMethod, params: object, options: WorkerRequestOptions): Promise<unknown> {
    if (this.#gone) {
      throw this.#exitError();
    }
    const id = this.#nextId++;
    let resolveResponse: (value: unknown) => void = () => {};
    let rejectResponse: (error: Error) => void = () => {};
    const response = new Promise<unknown>((resolve, reject) => {
      resolveResponse = resolve;
      rejectResponse = reject;
    });
    this.#pending.set(id, { resolve: resolveResponse, reject: rejectResponse });
    this.#current = { method, startedAt: Date.now() };
    try {
      const frame = JSON.stringify({ id, method, params });
      try {
        await this.#writeFrame(frame);
      } catch (error) {
        if (this.#gone) {
          throw this.#exitError();
        }
        this.#pending.delete(id);
        throw new DisasmError(
          'protocol',
          `Failed to send ${method} to the ${this.backend.label} worker for ${this.id}: ${errorMessage(error)}`,
        );
      }

      const { signal, timeoutMs } = options;
      let interruptedResolve: () => void = () => {};
      const interrupted = new Promise<RequestOutcome>((resolve) => {
        interruptedResolve = () => resolve({ kind: 'interrupted' });
      });
      const deadline = timeoutMs === undefined ? undefined : delay(timeoutMs);
      void deadline?.promise.then(interruptedResolve);
      const onAbort = (): void => interruptedResolve();
      signal?.addEventListener('abort', onAbort, { once: true });
      if (signal?.aborted) {
        interruptedResolve();
      }
      try {
        const first = await Promise.race([
          response.then((value): RequestOutcome => ({ kind: 'response', value })),
          interrupted,
        ]);
        if (first.kind === 'response') {
          return first.value;
        }
      } finally {
        deadline?.cancel();
        signal?.removeEventListener('abort', onAbort);
      }

      try {
        if (process.platform === 'win32' || this.backend.interrupt === 'frame') {
          await this.#writeFrame(JSON.stringify({ interrupt: id }));
        } else {
          process.kill(this.pid, 'SIGINT');
        }
      } catch {
        // worker 已退出时由退出处理拒绝
      }
      const grace = delay(INTERRUPT_GRACE_MS);
      try {
        const late = await Promise.race([
          response.then((value): RequestOutcome => ({ kind: 'response', value })),
          grace.promise.then((): RequestOutcome => ({ kind: 'interrupted' })),
        ]);
        if (late.kind === 'response') {
          return late.value;
        }
      } finally {
        grace.cancel();
      }
      this.#pending.delete(id);
      await this.kill();
      throw new DisasmError(
        'timeout',
        `${this.backend.label} ${method} did not stop after interrupt; worker killed, changes since the last save are lost`,
      );
    } finally {
      this.#pending.delete(id);
      this.#current = null;
    }
  }

  /** 处理 worker 响应行 */
  #onLine(line: string): void {
    let frame: unknown;
    try {
      frame = JSON.parse(line);
    } catch {
      return;
    }
    const response = parseWorkerResponse(frame, this.backend.label);
    const entry = response ? this.#pending.get(response.id) : undefined;
    if (!response || !entry) {
      return;
    }
    this.#pending.delete(response.id);
    if (response.ok) {
      if (response.dirty !== undefined) {
        this.#dirty = response.dirty;
      }
      entry.resolve(response.result);
    } else {
      entry.reject(new DisasmError('protocol', response.message));
    }
  }

  /** worker 退出处理 */
  async #onExit(code: number | null): Promise<void> {
    this.#gone = true;
    this.#exitCode = code;
    this.#clearAutosave();
    this.#lock.release();
    await this.#connectionClosed;
    this.#logTail = await logTail(this.#logPath);
    const error = this.#exitError();
    for (const entry of this.#pending.values()) {
      entry.reject(error);
    }
    this.#pending.clear();
    void this.#connection.then(
      (socket) => socket.destroy(),
      () => undefined,
    );
    await fs.promises.rm(this.#endpoint, { force: true }).catch(() => undefined);
  }

  /** 构造退出错误 */
  #exitError(): DisasmError {
    const tail = this.#logTail;
    const code = this.#exitCode === null ? 'unknown code' : `code ${this.#exitCode}`;
    return new DisasmError(
      'worker-exited',
      `${this.backend.label} worker for ${this.id} exited (${code})${tail ? `: ${tail}` : ''}`,
    );
  }

  /** 强制终止 worker 并等待退出 */
  async kill(): Promise<void> {
    if (!this.#gone) {
      try {
        if (process.platform === 'win32') {
          process.kill(this.pid, 'SIGKILL');
        } else {
          process.kill(-this.pid, 'SIGKILL');
        }
      } catch {
        try {
          process.kill(this.pid, 'SIGKILL');
        } catch {
          // 已退出
        }
      }
    }
    await this.#exited;
  }
}
