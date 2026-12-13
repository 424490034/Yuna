// info MCP host 契约：会话与宿主之间、宿主与 P8-04 daemon 单位之间的公共协议
// info 会话只与 host 说 MCP 2026-07-28；host 按 server era 分流 modern / legacy
// info 本文件不依赖 Electron / Bun，可被主进程、worker 与测试直接复用

import crypto from 'node:crypto';

import { stringifyJsonLine } from '../../../ai/utils/jsonLineCore';

// info daemon 单位种类与模块版本（与 P8-04 契约保持同名）
export const MCP_MODULE_KIND = 'mcp';
// info mcp 模块协议版本：P8-04 daemon 接入时以该值协商
export const MCP_MODULE_VERSION = 1;

// info `call("mcp", "resolve", spec)`：返回 server era
export const MCP_RESOLVE_METHOD = 'resolve';

// info server 原生协议代际
export type McpEra = 'modern' | 'legacy';

// info 上游期望的 JSON-RPC id 类型（默认整数）
export type McpRequestIdFormat = 'number' | 'string';

// info 所有 spec 共有的超时与 id 格式
interface McpSpecBase {
  // info host 侧 start / probe / handshake 步骤的上限；0 表示不额外限制
  timeoutMs: number;
  // info 上游期望的 JSON-RPC id 类型
  requestIdFormat?: McpRequestIdFormat;
}

// info stdio 子进程 server：命令、参数、cwd、环境全部已解析
export interface McpStdioSpec extends McpSpecBase {
  transport: 'stdio';
  command: string;
  args: string[];
  // info 绝对工作目录
  cwd: string;
  // info server 配置声明的环境变量（已解析值）
  env: Record<string, string>;
  // info 子进程完整环境：会话自身环境 + env
  spawnEnv: Record<string, string>;
}

// info 远程 server：请求头与凭据已解析
export interface McpRemoteSpec extends McpSpecBase {
  transport: 'http' | 'sse';
  url: string;
  headers: Record<string, string>;
  headerPolicy?: 'origin-locked';
}

// info host 访问一个 server 所需的全部信息
export type McpServerSpec = McpStdioSpec | McpRemoteSpec;

// info `open` 一个 mcp unit 的参数
export interface McpUnitParams {
  spec: McpServerSpec;
  era: McpEra;
  // info 配置中的 server 名称，仅用于状态展示
  name: string;
  // info 未被租用的 modern 上游保留多久（毫秒）；0 表示不因空闲停止
  idleMs: number;
}

// info resolve 的结果
export interface McpResolveResult {
  era: McpEra;
}

// info 通过 daemon 调用时 resolve 的返回：失败也是值而不是 reject
export type McpResolveReply = McpResolveResult | { error: JsonRpcError };

// info JSON-RPC 错误结构
export interface JsonRpcError {
  code: number;
  message: string;
  data?: unknown;
}

// info 会话打开一个 server 的请求
export interface McpAttachRequest {
  spec: McpServerSpec;
  era: McpEra;
  name: string;
  // info legacy 单位归属：一个 MCP manager 一个 id，重连保持不变
  instance: string;
  // info 未被租用的 modern 单位保留时长
  idleMs: number;
}

// info 字节流：一个会话与一个 unit 之间的隧道
// info 由 daemon tunnel 与 in-process pipe 共同实现
export interface McpTunnel {
  // info 超过 1 MiB 未写时返回 false；此时应等待 drained()
  send(data: string | Uint8Array): boolean;
  drained(): Promise<void>;
  // info 只调用一次；此前收到的数据会先缓冲
  start(onData: (chunk: Uint8Array) => void, onClose: (reason: string | null) => void): void;
  close(): void;
}

// info 一个会话对 unit 的持有
export interface McpAttachment {
  tunnel: McpTunnel;
  // info 释放租约；unit 在无人持有后停止。幂等
  release(): void;
}

// info unit 的存放位置：一个实现面向 daemon，另一个在本进程内运行
export interface McpHostAccess {
  // info true 表示 unit 与其他进程共享（daemon 模式）
  readonly shared: boolean;
  // info 返回 server era；store 无记录时探测一次
  resolve(spec: McpServerSpec, signal?: AbortSignal): Promise<McpResolveResult>;
  // info 查找或启动 unit 并 attach，同时取得租约
  attach(request: McpAttachRequest, signal?: AbortSignal): Promise<McpAttachment>;
  // info host 被替换（daemon 重启）时调用，所有 attachment 失效需重新 attach
  onReconnect(sink: () => void): () => void;
}

// info 上游消失的原因
export interface McpUpstreamExit {
  code?: number;
  signal?: number;
  // info 子进程 stderr 尾部；远程上游为空
  stderr: string;
}

// info unit 状态
export interface McpUpstreamStatus {
  era: McpEra;
  // info idle：未运行且无异常；failed：最近一次启动或运行失败
  state: 'idle' | 'starting' | 'running' | 'failed';
  // info 运行中的 stdio 子进程主进程 pid
  pid?: number;
  // info 当前 attach 的会话数（含自己）
  links: number;
  // info 最近一次 SSE keep-alive 注释（连接心跳）到达时刻（毫秒）
  lastPingAt?: number;
  exit?: McpUpstreamExit;
}

// info 子进程 stderr 保留字节数
export const MCP_STDERR_TAIL_BYTES = 4096;

// info 隧道上的私有扩展方法
export const MCP_STATUS_METHOD = 'omp/status';
export const MCP_RESTART_METHOD = 'omp/restart';
export const MCP_ROOTS_METHOD = 'omp/roots';

// info 缓存提示（放在 `_meta`）
export const OmpMeta = {
  cache: 'omp/cache',
  stale: 'omp/stale',
} as const;

// info 即使超过 TTL 也从 store 返回，再后台刷新
export const MCP_STALE_OK = 'stale-ok';
// info 直接问 server，不读写 store
export const MCP_NO_STORE = 'no-store';

// info host 自身错误码：落在 JSON-RPC/MCP 保留区间之外
export const MCP_HOST_ERROR_CODE = 1001;

// info host 错误 data 结构（字段与 MCPTransportError 一一对应）
export interface McpHostErrorData {
  transport: 'http' | 'stdio' | 'unknown';
  stage: 'connect' | 'send' | 'receive' | 'decode' | 'protocol';
  failure:
    | 'connect'
    | 'timeout'
    | 'eof'
    | 'reset'
    | 'malformed_response'
    | 'json_rpc'
    | 'http_status'
    | 'closed'
    | 'unknown';
  retryable: boolean;
  code?: string | number;
  data?: string;
  traceId?: string;
  exit?: McpUpstreamExit;
}

// info 判断对象是否为普通记录
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// info 判断字符串或数字 id
export function isRequestId(value: unknown): value is string | number {
  return typeof value === 'string' || typeof value === 'number';
}

// info 稳定序列化：对象键排序，保证身份与缓存键跨调用稳定
export function stableStringify(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

// info 递归排序对象键
function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (!isRecord(value)) return value;
  const result: Record<string, unknown> = {};
  for (const key of Object.keys(value).sort()) result[key] = sortValue(value[key]);
  return result;
}

// info 用 sha256 包装稳定序列化结果
function sha256(parts: unknown): string {
  return `sha256:${crypto.createHash('sha256').update(stableStringify(parts)).digest('hex')}`;
}

// info 凭据/账号类环境变量名：两个会话在这些变量上不同就不能共享进程
const CREDENTIAL_ENV =
  /TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|API_?KEY|ACCESS_?KEY|PRIVATE_?KEY|PROFILE|ACCOUNT|TENANT|CONFIG|CCNAME|AUTH/i;

// info header 名统一小写
function lowercaseKeys(headers: Record<string, string>): Record<string, string> {
  const result: Record<string, string> = {};
  for (const name in headers) result[name.toLowerCase()] = headers[name];
  return result;
}

// info 上游身份：身份相同的会话访问同一 server
// info stdio 由 command/args/cwd/声明 env + 继承的凭据变量决定；remote 由 URL + 全部请求头决定
// info 刷新 token 视为新身份，缓存不跨授权上下文
export function mcpIdentity(spec: McpServerSpec): string {
  if (spec.transport !== 'stdio') {
    return sha256([
      spec.transport,
      spec.url,
      lowercaseKeys(spec.headers),
      spec.headerPolicy ?? '',
      spec.requestIdFormat ?? '',
    ]);
  }
  const inherited: Record<string, string> = {};
  for (const name in spec.spawnEnv) {
    if (!Object.hasOwn(spec.env, name) && CREDENTIAL_ENV.test(name)) {
      inherited[name] = spec.spawnEnv[name];
    }
  }
  return sha256(['stdio', spec.command, spec.args, spec.cwd, spec.env, inherited, spec.requestIdFormat ?? '']);
}

// info 不含凭据的身份：用于 public cacheScope 与 era 记录
// info stdio 的凭据就是环境，故等价于 mcpIdentity
export function mcpPublicIdentity(spec: McpServerSpec): string {
  return spec.transport === 'stdio' ? mcpIdentity(spec) : sha256([spec.transport, spec.url]);
}

// info unit key：modern 全部会话共享一个；legacy 每个 manager（instance）一个
export function mcpUnitKey(spec: McpServerSpec, era: McpEra, instance: string): string {
  const identity = mcpIdentity(spec);
  return era === 'modern' ? identity : `${identity}#${instance}`;
}

// info 编码一条 JSON-RPC 消息为隧道/stdio 行（转义行/段分隔符，外部按行读取不切帧）
export function encodeJsonLine(message: unknown): string {
  return `${stringifyJsonLine(message)}\n`;
}

// info 增量解析 newline-delimited JSON
// info `remainder` 用于流中断（例如 daemon re-exec）后继续
export class JsonLineDecoder {
  readonly #decoder = new TextDecoder();
  #tail: string;

  constructor(remainder = '') {
    this.#tail = remainder;
  }

  // info 返回 chunk 补齐的所有非空行
  push(chunk: Uint8Array): string[] {
    const text = this.#tail + this.#decoder.decode(chunk, { stream: true });
    const lines = text.split('\n');
    this.#tail = lines.pop() ?? '';
    return lines.filter((line) => line.trim().length > 0);
  }

  // info 最后一个换行后的残留文本
  remainder(): string {
    return this.#tail;
  }
}

// info host 错误编码为 JSON-RPC 错误：server 自身错误原样保留
export function encodeHostError(error: McpHostErrorLike, exit?: McpUpstreamExit): JsonRpcError {
  if (error.rpc) return error.rpc;
  const data: McpHostErrorData = {
    transport: error.transport,
    stage: error.stage,
    failure: error.failure,
    retryable: error.retryable,
    code: error.code,
    data: error.data,
    traceId: error.traceId,
    exit,
  };
  return { code: MCP_HOST_ERROR_CODE, message: error.message, data };
}

// info 从 JSON-RPC 错误恢复 host 错误 data；非 host 错误返回 undefined
export function decodeHostError(error: JsonRpcError): McpHostErrorData | undefined {
  if (error.code !== MCP_HOST_ERROR_CODE || !isRecord(error.data)) return undefined;
  const value = error.data;
  const transport = value.transport;
  const stage = value.stage;
  const failure = value.failure;
  if (transport !== 'http' && transport !== 'stdio' && transport !== 'unknown') return undefined;
  if (stage !== 'connect' && stage !== 'send' && stage !== 'receive' && stage !== 'decode' && stage !== 'protocol') {
    return undefined;
  }
  const failures = [
    'connect',
    'timeout',
    'eof',
    'reset',
    'malformed_response',
    'json_rpc',
    'http_status',
    'closed',
    'unknown',
  ];
  if (typeof failure !== 'string' || !failures.includes(failure)) return undefined;
  return {
    transport,
    stage,
    failure: failure as McpHostErrorData['failure'],
    retryable: value.retryable === true,
    code: typeof value.code === 'string' || typeof value.code === 'number' ? value.code : undefined,
    data: typeof value.data === 'string' ? value.data : undefined,
    traceId: typeof value.traceId === 'string' ? value.traceId : undefined,
    exit: isRecord(value.exit) ? (value.exit as unknown as McpUpstreamExit) : undefined,
  };
}

// info encodeHostError 接受的最小错误形状，避免 contract 依赖 errors.ts
export interface McpHostErrorLike {
  message: string;
  transport: 'http' | 'stdio' | 'unknown';
  stage: McpHostErrorData['stage'];
  failure: McpHostErrorData['failure'];
  retryable: boolean;
  code?: string | number;
  data?: string;
  traceId?: string;
  rpc?: JsonRpcError;
}
