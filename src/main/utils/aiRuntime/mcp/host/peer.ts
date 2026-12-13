// info host 内部 seam：endpoint（服务会话）与 peers（访问上游）之间的接口
// info 一个 McpPeer 是一个活的上游，统一用 MCP 2026-07-28 语义回答
// info modern 直接转发；legacy 由适配器持有 initialize 会话

import type { McpEra, McpServerSpec, McpUpstreamExit } from './contract';
import type { McpSubscriptionFilter } from './protocol';
import type { MCPTransportError } from './errors';

// info 会话暴露给 legacy server 的根
export interface McpRoot {
  uri: string;
  name?: string;
}

// info 启动 stdio 子进程的函数；daemon 模式注入 daemon 的 spawn，进程内模式注入 node spawn
export interface McpSpawnRequest {
  command: string;
  args: string[];
  cwd: string;
  env: Record<string, string>;
}

// info peer 运行环境
export interface McpPeerDeps {
  // info 启动子进程上游
  spawn(request: McpSpawnRequest): McpChild;
  // info 调用时读取 roots（legacy `roots/list`）
  roots(): McpRoot[];
}

// info 子进程抽象：daemon re-exec 后可替换实现
export interface McpChild {
  readonly pid: number | undefined;
  readonly exited: Promise<{ code?: number; signal?: number }>;
  // info 子进程已成功 spawn；spawn 失败时 reject
  readonly ready?: Promise<void>;
  write(data: string): void;
  closeInput(): void;
  kill(signal?: NodeJS.Signals | number): void;
  onStdout(listener: (chunk: Uint8Array) => void): void;
  onStderr(listener: (chunk: Uint8Array) => void): void;
  onError(listener: (error: Error) => void): void;
}

// info 单次请求选项
export interface McpPeerRequestOptions {
  signal?: AbortSignal;
  // info 接收每次 `notifications/progress` 的 params（去掉 token）
  onProgress?: (progress: Record<string, unknown>) => void;
  // info 请求写出后回调分配到的 id（订阅通知靠它路由）
  onRequestId?: (id: string | number) => void;
}

// info host 可直接驱动的上游：stdio 子进程、Streamable HTTP、旧版 HTTP+SSE
// info 统一用 MCP JSON-RPC 语义回答；连接建立方式由各自实现承担
export interface McpUpstream {
  // info stdio 子进程 pid；远程上游为空
  readonly pid: number | undefined;
  // info 最近一次连接心跳时刻（SSE keep-alive 注释；非远程或未收到为 undefined）
  readonly lastPingAt?: number | undefined;
  // info 是否可用
  readonly connected: boolean;
  // info 上游消失时 resolve，不 reject
  readonly exited: Promise<McpUpstreamExit>;
  // info legacy server 请求（ping / roots/list）
  onRequest?: (method: string, params: unknown) => Promise<unknown>;
  // info 非 progress 通知
  onNotification?: (method: string, params: unknown) => void;
  // info legacy 协商出的协议版本；远程 Streamable HTTP 需要回显
  setProtocolVersion?(version: string): void;
  // info 发送请求
  request(
    method: string,
    params?: Record<string, unknown>,
    options?: McpPeerRequestOptions,
  ): Promise<Record<string, unknown>>;
  // info 发送通知
  notify(method: string, params?: Record<string, unknown>): void | Promise<void>;
  // info 关闭上游
  close(): Promise<void>;
}

// info 一个打开的订阅
export interface McpPeerSubscription {
  // info 上游确认的过滤器子集
  readonly acknowledged: McpSubscriptionFilter;
  // info 流结束时 resolve，不 reject
  readonly ended: Promise<void>;
  close(): void;
}

// info 一个活的上游
export interface McpPeer {
  readonly era: McpEra;
  // info stdio 上游主进程 pid
  readonly pid: number | undefined;
  // info 最近一次连接心跳时刻（SSE keep-alive 注释）
  readonly lastPingAt?: number | undefined;
  // info 上游消失时 resolve，不 reject
  readonly closed: Promise<McpUpstreamExit>;

  // info 发送一个请求并返回结果对象；params 原样发出（调用方负责清理 `omp/*`）
  request(
    method: string,
    params: Record<string, unknown>,
    options?: McpPeerRequestOptions,
  ): Promise<Record<string, unknown>>;

  // info 打开订阅；上游确认后 resolve
  listen(
    filter: McpSubscriptionFilter,
    meta: Record<string, unknown>,
    sink: (method: string, params: Record<string, unknown>) => void,
    signal?: AbortSignal,
  ): Promise<McpPeerSubscription>;

  // info 关闭上游
  close(reason: string): Promise<void>;
}

// info 探测结果
export interface McpProbeResult {
  era: McpEra;
  // info 用于预热 store 的 `server/discover` 结果
  discover?: Record<string, unknown>;
}

// info peers 暴露给 endpoint 的入口
export interface McpUpstreams {
  // info 用一次性上游判定 era；无论如何都会关闭探测上游
  probe(spec: McpServerSpec, deps: McpPeerDeps, signal?: AbortSignal): Promise<McpProbeResult>;
  // info 启动上游并完成 legacy 握手
  start(spec: McpServerSpec, era: McpEra, deps: McpPeerDeps, signal?: AbortSignal): Promise<McpPeer>;
}

// info 判断错误是否为传输错误
export function isTransportError(error: unknown): error is MCPTransportError {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { name?: unknown }).name === 'MCPTransportError'
  );
}
