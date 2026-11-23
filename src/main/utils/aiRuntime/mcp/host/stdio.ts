// info MCP host 的 stdio 上游：在子进程 stdin/stdout 上传输 newline-delimited JSON-RPC
// info 命令按 spec 的 cwd / spawnEnv 解析，不读取宿主自身环境（Windows 含 PATHEXT 查找）
// info 请求本身不设 deadline，由调用方 signal 限定；中止时向 server 发送 notifications/cancelled

import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  encodeJsonLine,
  isRecord,
  isRequestId,
  JsonLineDecoder,
  MCP_STDERR_TAIL_BYTES,
  type JsonRpcError,
  type McpStdioSpec,
  type McpUpstreamExit,
} from './contract';
import { abortReason, createMCPJsonRpcError, MCPTransportError } from './errors';
import type { McpChild } from './peer';

// info Windows 默认可执行后缀
const DEFAULT_WINDOWS_PATHEXT = ['.COM', '.EXE', '.BAT', '.CMD'];

// info 关闭各阶段等待时长
const SHUTDOWN_STEP_MS = 1000;

// info 请求选项
export interface StdioRequestOptions {
  signal?: AbortSignal;
  onProgress?: (progress: Record<string, unknown>) => void;
  // info 请求写出后回调分配到的 id（订阅通知靠它路由）
  onRequestId?: (id: string | number) => void;
}

// info 待响应请求
interface PendingRequest {
  resolve(value: Record<string, unknown>): void;
  reject(error: Error): void;
  onProgress?: (progress: Record<string, unknown>) => void;
}

// info 大小写不敏感的 env 读取
function getEnv(env: Record<string, string>, name: string): string | undefined {
  if (env[name] !== undefined) return env[name];
  const lower = name.toLowerCase();
  for (const key in env) {
    if (key.toLowerCase() === lower) return env[key];
  }
  return undefined;
}

// info 读取 PATHEXT
function windowsPathExt(env: Record<string, string>): string[] {
  const raw = getEnv(env, 'PATHEXT');
  if (!raw) return DEFAULT_WINDOWS_PATHEXT;
  const parts = raw
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .map((part) => (part.startsWith('.') ? part : `.${part}`));
  return parts.length > 0 ? parts : DEFAULT_WINDOWS_PATHEXT;
}

// info 文件是否存在
async function exists(file: string): Promise<boolean> {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}

// info 命令是否带路径段
function hasPathSegment(command: string): boolean {
  return command.includes('/') || command.includes('\\') || path.isAbsolute(command);
}

// info 是否已是可执行后缀
function hasExecutableExt(command: string, extensions: string[]): boolean {
  const ext = path.extname(command).toLowerCase();
  return ext.length > 0 && extensions.some((candidate) => candidate.toLowerCase() === ext);
}

// info 在 Windows 上按 cmd.exe 顺序查找命令
async function resolveWindowsCommand(
  command: string,
  cwd: string,
  env: Record<string, string>,
): Promise<string> {
  const extensions = windowsPathExt(env);
  const candidates = hasExecutableExt(command, extensions)
    ? [command]
    : extensions.map((ext) => `${command}${ext}`);
  if (hasPathSegment(command)) {
    for (const candidate of candidates) {
      const resolved = path.isAbsolute(candidate) ? candidate : path.resolve(cwd, candidate);
      if (await exists(resolved)) return resolved;
    }
    return command;
  }
  const dirs = [cwd];
  const pathValue = getEnv(env, 'PATH');
  if (pathValue) {
    for (const dir of pathValue.split(';')) if (dir) dirs.push(dir);
  }
  for (const dir of dirs) {
    for (const candidate of candidates) {
      const resolved = path.join(dir, candidate);
      if (await exists(resolved)) return resolved;
    }
  }
  return command;
}

// info 为 cmd.exe 包装一个参数
function quoteWindowsArg(arg: string): string {
  if (arg.length > 0 && !/[\s"&<>|^()]/.test(arg)) return arg;
  return `"${arg.replace(/"/g, '\\"')}"`;
}

// info 解析实际启动命令：Windows 下补齐后缀，批处理交给 cmd.exe
export async function resolveStdioSpawnCommand(
  command: string,
  args: readonly string[],
  options: { cwd: string; env: Record<string, string>; platform?: NodeJS.Platform },
): Promise<{ command: string; args: string[] }> {
  if ((options.platform ?? process.platform) !== 'win32') {
    return { command, args: [...args] };
  }
  const resolved = await resolveWindowsCommand(command, options.cwd, options.env);
  const ext = path.extname(resolved).toLowerCase();
  if (ext === '.cmd' || ext === '.bat') {
    const comspec = getEnv(options.env, 'COMSPEC') ?? 'cmd.exe';
    const line = [resolved, ...args].map(quoteWindowsArg).join(' ');
    return { command: comspec, args: ['/d', '/s', '/c', line] };
  }
  return { command: resolved, args: [...args] };
}

// info JSON-RPC 错误响应解析
function jsonRpcErrorOf(value: unknown): JsonRpcError | undefined {
  if (!isRecord(value)) return undefined;
  if (typeof value.code !== 'number' || typeof value.message !== 'string') return undefined;
  return { code: value.code, message: value.message, data: value.data };
}

// info node 子进程包装
class NodeMcpChild implements McpChild {
  readonly pid: number | undefined;
  readonly exited: Promise<{ code?: number; signal?: number }>;
  readonly ready: Promise<void>;
  readonly #child: ReturnType<typeof spawn>;

  constructor(child: ReturnType<typeof spawn>) {
    this.#child = child;
    this.pid = child.pid;
    this.exited = new Promise((resolve) => {
      child.once('exit', (code, signal) => {
        resolve({
          code: code ?? undefined,
          signal: typeof signal === 'string' ? signalNumber(signal) : (signal ?? undefined),
        });
      });
    });
    this.ready = new Promise((resolve, reject) => {
      child.once('spawn', () => resolve());
      child.once('error', (error) => reject(error));
    });
    // info 已消费的 spawn 错误不再产生 unhandled rejection
    void this.ready.catch(() => {});
  }

  write(data: string): void {
    this.#child.stdin?.write(data);
  }

  closeInput(): void {
    this.#child.stdin?.end();
  }

  kill(signal?: NodeJS.Signals | number): void {
    this.#child.kill(signal as NodeJS.Signals | undefined);
  }

  onStdout(listener: (chunk: Uint8Array) => void): void {
    this.#child.stdout?.on('data', (chunk: Buffer) => listener(chunk));
  }

  onStderr(listener: (chunk: Uint8Array) => void): void {
    this.#child.stderr?.on('data', (chunk: Buffer) => listener(chunk));
  }

  onError(listener: (error: Error) => void): void {
    this.#child.once('error', listener);
  }
}

// info signal 名称转数字（JSON 输出更稳定）
function signalNumber(signal: NodeJS.Signals): number | undefined {
  const table: Record<string, number> = { SIGHUP: 1, SIGINT: 2, SIGKILL: 9, SIGTERM: 15 };
  return table[signal];
}

// info 用 node 启动子进程
export function spawnNodeChild(request: {
  command: string;
  args: string[];
  cwd: string;
  env: Record<string, string>;
}): McpChild {
  const child = spawn(request.command, request.args, {
    cwd: request.cwd,
    env: request.env,
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
  return new NodeMcpChild(child);
}

// info 未连接错误
function notConnected(): MCPTransportError {
  return new MCPTransportError({
    transport: 'stdio',
    stage: 'connect',
    failure: 'closed',
    message: 'Transport not connected',
    retryable: true,
  });
}

// info 一个 MCP stdio 上游（modern/legacy 共用）
export class StdioUpstream {
  readonly #spec: McpStdioSpec;
  readonly #pending = new Map<string | number, PendingRequest>();
  #resolveExit!: (exit: McpUpstreamExit) => void;
  readonly #exitPromise: Promise<McpUpstreamExit>;
  #child: McpChild | undefined;
  #decoder = new JsonLineDecoder();
  #lastId = 0;
  #stderr: Buffer = Buffer.alloc(0);
  #connected = false;
  #exited = false;
  #closing: Promise<void> | undefined;

  // info legacy server 请求（ping / roots/list）
  onRequest?: (method: string, params: unknown) => Promise<unknown>;
  // info 非 progress 通知
  onNotification?: (method: string, params: unknown) => void;

  constructor(spec: McpStdioSpec) {
    this.#spec = spec;
    this.#exitPromise = new Promise((resolve) => {
      this.#resolveExit = resolve;
    });
  }

  // info 是否已连接
  get connected(): boolean {
    return this.#connected;
  }

  // info 子进程 pid
  get pid(): number | undefined {
    return this.#child?.pid;
  }

  // info 退出结果
  get exited(): Promise<McpUpstreamExit> {
    return this.#exitPromise;
  }

  // info stderr 尾部
  stderrTail(): string {
    return this.#stderr.toString('utf8');
  }

  // info 启动子进程
  async connect(
    spawnChild: (request: { command: string; args: string[]; cwd: string; env: Record<string, string> }) => McpChild,
    signal?: AbortSignal,
  ): Promise<void> {
    signal?.throwIfAborted();
    if (this.#child) return;
    let argv: { command: string; args: string[] };
    try {
      argv = await resolveStdioSpawnCommand(this.#spec.command, this.#spec.args, {
        cwd: this.#spec.cwd,
        env: this.#spec.spawnEnv,
      });
      signal?.throwIfAborted();
    } catch (error) {
      throw new MCPTransportError({
        transport: 'stdio',
        stage: 'connect',
        failure: 'connect',
        message: `MCP server command could not be resolved: ${String(error)}`,
        retryable: true,
        cause: error,
      });
    }
    const child = spawnChild({ ...argv, cwd: this.#spec.cwd, env: this.#spec.spawnEnv });
    this.#attach(child);
    if (child.ready) {
      try {
        await child.ready;
      } catch (error) {
        this.#failAll(
          new MCPTransportError({
            transport: 'stdio',
            stage: 'connect',
            failure: 'connect',
            message: `MCP subprocess failed to start: ${error instanceof Error ? error.message : String(error)}`,
            retryable: true,
            cause: error,
          }),
        );
        throw new MCPTransportError({
          transport: 'stdio',
          stage: 'connect',
          failure: 'connect',
          message: `MCP subprocess failed to start: ${error instanceof Error ? error.message : String(error)}`,
          retryable: true,
          cause: error,
        });
      }
    }
  }

  // info 绑定子进程事件
  #attach(child: McpChild): void {
    this.#child = child;
    this.#connected = true;
    void child.exited.then((exit) => this.#onExit(exit));
    child.onError((error) => {
      this.#failAll(
        new MCPTransportError({
          transport: 'stdio',
          stage: 'connect',
          failure: 'connect',
          message: `MCP subprocess failed: ${error.message}`,
          retryable: true,
          cause: error,
        }),
      );
      // info spawn 失败可能不触发 exit，这里补一次退出结算
      this.#onExit({});
    });
    child.onStderr((chunk) => {
      const joined = Buffer.concat([this.#stderr, Buffer.from(chunk)]);
      this.#stderr = joined.subarray(Math.max(0, joined.length - MCP_STDERR_TAIL_BYTES));
    });
    child.onStdout((chunk) => {
      for (const line of this.#decoder.push(chunk)) this.#onLine(line);
    });
  }

  // info 处理一行输出
  #onLine(line: string): void {
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      // info server 可能在 stdout 打印 banner，非 JSON 行直接忽略
      return;
    }
    if (Array.isArray(message)) {
      for (const entry of message) this.#onMessage(entry);
      return;
    }
    this.#onMessage(message);
  }

  // info 分发一条 JSON-RPC 消息
  #onMessage(message: unknown): void {
    if (!isRecord(message)) return;
    const id = message.id;
    if (typeof message.method === 'string') {
      if (isRequestId(id)) {
        void this.#answer(id, message.method, message.params);
        return;
      }
      this.#onNotification(message.method, message.params);
      return;
    }
    if (!isRequestId(id)) return;
    const pending = this.#pending.get(id);
    if (!pending) return;
    this.#pending.delete(id);
    if (message.error === undefined) {
      const result = message.result;
      pending.resolve(isRecord(result) ? result : { value: result });
      return;
    }
    const error = jsonRpcErrorOf(message.error);
    pending.reject(
      error
        ? createMCPJsonRpcError('stdio', error)
        : new MCPTransportError({
            transport: 'stdio',
            stage: 'decode',
            failure: 'malformed_response',
            message: 'Malformed JSON-RPC error response',
            retryable: false,
          }),
    );
  }

  // info 非 progress 通知：progress 按 token 路由到请求
  #onNotification(method: string, params: unknown): void {
    if (method === 'notifications/progress' && isRecord(params)) {
      const token = params.progressToken;
      if (isRequestId(token)) {
        const pending = this.#pending.get(token);
        if (pending?.onProgress) {
          const { progressToken: _ignored, ...rest } = params;
          pending.onProgress(rest);
          return;
        }
      }
      return;
    }
    try {
      this.onNotification?.(method, params);
    } catch {
      // info 通知处理失败不影响传输
    }
  }

  // info 回应 server 请求（只有 legacy 会安装 onRequest）
  async #answer(id: string | number, method: string, params: unknown): Promise<void> {
    const onRequest = this.onRequest;
    if (!onRequest) return;
    let response: Record<string, unknown>;
    try {
      response = { jsonrpc: '2.0', id, result: (await onRequest(method, params)) ?? {} };
    } catch (error) {
      response = {
        jsonrpc: '2.0',
        id,
        error: {
          code: typeof error === 'object' && error !== null && 'code' in error ? error.code : -32601,
          message: error instanceof Error ? error.message : String(error),
        },
      };
    }
    if (!this.#connected) return;
    this.#child?.write(encodeJsonLine(response));
  }

  // info 子进程退出：所有 pending 失败，退出结果 resolve
  #onExit(exit: { code?: number; signal?: number }): void {
    if (this.#exited) return;
    this.#exited = true;
    this.#connected = false;
    const closed = this.#closing !== undefined;
    const error = new MCPTransportError({
      transport: 'stdio',
      stage: 'receive',
      failure: closed ? 'closed' : 'eof',
      message: closed
        ? 'Transport closed'
        : exit.code !== undefined
          ? `MCP subprocess exited with code ${exit.code} before responding`
          : exit.signal !== undefined
            ? `MCP subprocess was killed by signal ${exit.signal} before responding`
            : 'MCP subprocess closed stdout before responding',
      retryable: false,
      code: exit.code ?? exit.signal,
    });
    this.#failAll(error);
    this.#resolveExit({ code: exit.code, signal: exit.signal, stderr: this.stderrTail() });
  }

  // info 让所有 pending 失败
  #failAll(error: Error): void {
    for (const pending of this.#pending.values()) pending.reject(error);
    this.#pending.clear();
  }

  // info 分配请求 id
  #nextId(): string | number {
    this.#lastId++;
    return this.#spec.requestIdFormat === 'string' ? `${process.pid}-${this.#lastId}` : this.#lastId;
  }

  // info 发送请求
  request(
    method: string,
    params?: Record<string, unknown>,
    options?: StdioRequestOptions,
  ): Promise<Record<string, unknown>> {
    const child = this.#child;
    if (!this.#connected || !child || this.#closing) return Promise.reject(notConnected());
    const signal = options?.signal;
    if (signal?.aborted) return Promise.reject(abortReason(signal));

    const id = this.#nextId();
    options?.onRequestId?.(id);
    const promise = new Promise<Record<string, unknown>>((resolve, reject) => {
      const settle = (): void => {
        signal?.removeEventListener('abort', onAbort);
        this.#pending.delete(id);
      };
      const onAbort = (): void => {
        settle();
        reject(abortReason(signal as AbortSignal));
        // info initialize 是握手时代 server 唯一禁止取消的请求
        if (method === 'initialize' || !this.#connected) return;
        child.write(
          encodeJsonLine({
            jsonrpc: '2.0',
            method: 'notifications/cancelled',
            params: { requestId: id, reason: 'Request cancelled by the client' },
          }),
        );
      };
      this.#pending.set(id, {
        onProgress: options?.onProgress,
        resolve: (value) => {
          settle();
          resolve(value);
        },
        reject: (error) => {
          settle();
          reject(error);
        },
      });
      signal?.addEventListener('abort', onAbort, { once: true });
    });
    const payload: Record<string, unknown> =
      options?.onProgress !== undefined
        ? { ...(params ?? {}), _meta: { ...readMeta(params), progressToken: id } }
        : (params ?? {});
    child.write(encodeJsonLine({ jsonrpc: '2.0', id, method, params: payload }));
    return promise;
  }

  // info 发送通知
  notify(method: string, params?: Record<string, unknown>): void {
    if (!this.#connected || !this.#child || this.#closing) return;
    this.#child.write(encodeJsonLine({ jsonrpc: '2.0', method, params: params ?? {} }));
  }

  // info 按规范顺序关闭：关 stdin → 等退出 → SIGTERM → SIGKILL
  close(): Promise<void> {
    this.#closing ??= this.#terminate();
    return this.#closing;
  }

  // info 终止子进程
  async #terminate(): Promise<void> {
    const child = this.#child;
    if (!child) return;
    if (this.#connected) {
      this.#failAll(
        new MCPTransportError({
          transport: 'stdio',
          stage: 'receive',
          failure: 'closed',
          message: 'Transport closed',
          retryable: false,
        }),
      );
      child.closeInput();
    }
    const terminate = setTimeout(() => child.kill(), SHUTDOWN_STEP_MS);
    const escalate = setTimeout(() => child.kill('SIGKILL'), SHUTDOWN_STEP_MS * 2);
    try {
      await this.#exitPromise;
    } finally {
      clearTimeout(terminate);
      clearTimeout(escalate);
    }
  }
}

// info 读取 params._meta
function readMeta(params: Record<string, unknown> | undefined): Record<string, unknown> {
  return isRecord(params?._meta) ? params._meta : {};
}
