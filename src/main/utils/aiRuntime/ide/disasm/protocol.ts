import { DISASM_BACKEND_IDS, type DisasmBackendId } from './backend';
import { DisasmProtocolError } from './errors';
import type { DatabaseLocation } from './store';

/** daemon 单元类型与模块名 */
export const DISASM_UNIT_KIND = 'disasm';

/** 数据库单元 key：`<backend>:<id>` */
export function disasmUnitKey(backend: DisasmBackendId, id: string): string {
  return `${backend}:${id}`;
}

/** 按 LF 切分 UTF-8 字节流，空行跳过 */
export function lineReader(onLine: (line: string) => void): (chunk: Uint8Array) => void {
  const decoder = new TextDecoder();
  let buffered = '';
  return (chunk) => {
    buffered += decoder.decode(chunk, { stream: true });
    let newline = buffered.indexOf('\n');
    while (newline !== -1) {
      const line = buffered.slice(0, newline).trim();
      buffered = buffered.slice(newline + 1);
      if (line) {
        onLine(line);
      }
      newline = buffered.indexOf('\n');
    }
  };
}

/** 可跨进程传递的数据库引用 */
export interface DatabaseHandle {
  /** 后端 */
  backend: DisasmBackendId;
  /** 数据库注册 id */
  id: string;
  /** 数据库实例 UUID */
  instance: string;
}

/** 编码可移植数据库引用，不暴露隧道或引用令牌 */
export function formatDatabaseHandle(handle: DatabaseHandle): string {
  return new URL(`dsm://${handle.backend}/${handle.id}/${handle.instance}`).href;
}

/** UUID 正则 */
const UUID_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

/** ID 正则 */
const ID_RE = /^[A-Za-z0-9._-]+$/;

/** 解析可移植数据库引用；普通路径返回 undefined，格式错误抛错 */
export function parseDatabaseHandle(value: string): DatabaseHandle | undefined {
  if (!value.startsWith('dsm:')) {
    return undefined;
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new DisasmProtocolError('Invalid dsm handle; pass the string returned by db.handle().');
  }
  const parts = url.pathname.split('/');
  const backend = DISASM_BACKEND_IDS.find((id) => id === url.hostname);
  if (
    backend === undefined ||
    url.username ||
    url.password ||
    url.port ||
    url.hash ||
    url.search ||
    parts.length !== 3 ||
    !ID_RE.test(parts[1]) ||
    !UUID_RE.test(parts[2])
  ) {
    throw new DisasmProtocolError('Invalid dsm handle; pass the string returned by db.handle().');
  }
  return { backend, id: parts[1], instance: parts[2] };
}

/** 可经 `call` 转发给 worker 的方法 */
export const HOST_CALL_METHODS = [
  'view',
  'exec',
  'rename',
  'comment',
  'set_type',
  'make_function',
  'save',
] as const;

/** 转发方法类型 */
export type HostCallMethod = (typeof HOST_CALL_METHODS)[number];

/** 合法 worker 方法集合，含 open/status/close */
export type WorkerMethod =
  | 'open'
  | 'status'
  | 'view'
  | 'exec'
  | 'rename'
  | 'comment'
  | 'set_type'
  | 'make_function'
  | 'save'
  | 'close';

/** 一条经单元隧道发送的请求 */
export type HostRequest =
  | { id: number; op: 'open' | 'status' | 'flush' }
  | {
      id: number;
      op: 'call';
      method: HostCallMethod;
      params: Record<string, unknown>;
      timeoutMs?: number;
    }
  | { id: number; op: 'retain'; handle: string }
  | { id: number; op: 'release'; lease: string; save: boolean }
  | { id: number; op: 'cancel'; target: number }
  | { id: number; op: 'close'; save: boolean };

/** 判断普通对象 */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 读取必填数字 */
function readNumber(source: Record<string, unknown>, key: string): number {
  const value = source[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new DisasmProtocolError(`Invalid request frame: ${key} must be a number`);
  }
  return value;
}

/** 读取必填字符串 */
function readString(source: Record<string, unknown>, key: string): string {
  const value = source[key];
  if (typeof value !== 'string') {
    throw new DisasmProtocolError(`Invalid request frame: ${key} must be a string`);
  }
  return value;
}

/** 读取必填布尔 */
function readBoolean(source: Record<string, unknown>, key: string): boolean {
  const value = source[key];
  if (typeof value !== 'boolean') {
    throw new DisasmProtocolError(`Invalid request frame: ${key} must be a boolean`);
  }
  return value;
}

/** 解码一条请求帧；非法帧抛错 */
export function parseHostRequest(line: string): HostRequest {
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    throw new DisasmProtocolError('Invalid request frame: not JSON');
  }
  if (!isPlainRecord(raw)) {
    throw new DisasmProtocolError('Invalid request frame: not an object');
  }
  const id = readNumber(raw, 'id');
  const op = raw.op;
  switch (op) {
    case 'open':
    case 'status':
    case 'flush':
      return { id, op };
    case 'call': {
      const method = raw.method;
      if (
        typeof method !== 'string' ||
        !(HOST_CALL_METHODS as readonly string[]).includes(method)
      ) {
        throw new DisasmProtocolError(`Invalid request frame: unknown call method ${String(method)}`);
      }
      if (!isPlainRecord(raw.params)) {
        throw new DisasmProtocolError('Invalid request frame: params must be an object');
      }
      const timeoutMs = raw.timeoutMs;
      if (timeoutMs !== undefined && (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs))) {
        throw new DisasmProtocolError('Invalid request frame: timeoutMs must be a number');
      }
      return {
        id,
        op,
        method: method as HostCallMethod,
        params: raw.params,
        ...(timeoutMs === undefined ? {} : { timeoutMs }),
      };
    }
    case 'retain':
      return { id, op, handle: readString(raw, 'handle') };
    case 'release':
      return { id, op, lease: readString(raw, 'lease'), save: readBoolean(raw, 'save') };
    case 'cancel':
      return { id, op, target: readNumber(raw, 'target') };
    case 'close':
      return { id, op, save: readBoolean(raw, 'save') };
    default:
      throw new DisasmProtocolError(`Invalid request frame: unknown op ${String(op)}`);
  }
}

/** 一条响应帧；`gone` 标记正在关闭的单元 */
export type HostResponse =
  | { id: number; ok: true; result?: unknown }
  | { id: number; ok: false; error: string; gone?: boolean };

/** 解码响应帧；非法帧抛错 */
export function parseHostResponse(line: string): HostResponse {
  let raw: unknown;
  try {
    raw = JSON.parse(line);
  } catch {
    throw new DisasmProtocolError('Invalid response frame: not JSON');
  }
  if (!isPlainRecord(raw)) {
    throw new DisasmProtocolError('Invalid response frame: not an object');
  }
  const id = readNumber(raw, 'id');
  if (raw.ok === true) {
    return 'result' in raw ? { id, ok: true, result: raw.result } : { id, ok: true };
  }
  if (raw.ok === false) {
    const gone = raw.gone === true ? true : undefined;
    return {
      id,
      ok: false,
      error: readString(raw, 'error'),
      ...(gone === undefined ? {} : { gone }),
    };
  }
  throw new DisasmProtocolError('Invalid response frame: ok must be boolean');
}

/** universal Mach-O 切片 */
export interface DatabaseSlice {
  arch: string;
  cpuType: number;
  offset: number;
  size: number;
}

/** universal Mach-O 选中切片及兄弟切片 */
export interface DatabaseFat {
  slice: DatabaseSlice;
  slices: DatabaseSlice[];
}

/** 打开数据库时后端报告的加载器信息 */
export interface DatabaseInfo {
  module: string;
  format: string;
  arch: string;
  bitness: number;
}

/** worker 当前执行的请求 */
export interface RunningRequest {
  method: string;
  startedAt: number;
}

/** 单元数据库状态 */
export interface HostStatus {
  id: string;
  ref: string;
  handle: string;
  references: number;
  fat?: DatabaseFat;
  idbPath: string;
  info: DatabaseInfo;
  state: 'opening' | 'open';
  busy: boolean;
  lastUsed: number;
  current: RunningRequest | null;
  dirty: boolean;
}

/** 解析切片 */
function parseSlice(value: unknown): DatabaseSlice {
  if (!isPlainRecord(value)) {
    throw new DisasmProtocolError('Invalid status: slice must be an object');
  }
  return {
    arch: readString(value, 'arch'),
    cpuType: readNumber(value, 'cpuType'),
    offset: readNumber(value, 'offset'),
    size: readNumber(value, 'size'),
  };
}

/** 解析 universal 状态 */
function parseFat(value: unknown): DatabaseFat {
  if (!isPlainRecord(value) || !Array.isArray(value.slices)) {
    throw new DisasmProtocolError('Invalid status: fat must be an object');
  }
  return { slice: parseSlice(value.slice), slices: value.slices.map(parseSlice) };
}

/** 解析加载器信息 */
function parseInfo(value: unknown): DatabaseInfo {
  if (!isPlainRecord(value)) {
    throw new DisasmProtocolError('Invalid status: info must be an object');
  }
  return {
    module: readString(value, 'module'),
    format: readString(value, 'format'),
    arch: readString(value, 'arch'),
    bitness: readNumber(value, 'bitness'),
  };
}

/** 校验状态结果 */
export function parseHostStatus(value: unknown): HostStatus {
  if (!isPlainRecord(value)) {
    throw new DisasmProtocolError('Invalid status: not an object');
  }
  const state = value.state;
  if (state !== 'opening' && state !== 'open') {
    throw new DisasmProtocolError('Invalid status: state must be opening or open');
  }
  const current = value.current;
  let parsedCurrent: RunningRequest | null = null;
  if (current !== null && current !== undefined) {
    if (!isPlainRecord(current)) {
      throw new DisasmProtocolError('Invalid status: current must be an object or null');
    }
    parsedCurrent = {
      method: readString(current, 'method'),
      startedAt: readNumber(current, 'startedAt'),
    };
  }
  return {
    id: readString(value, 'id'),
    ref: readString(value, 'ref'),
    handle: readString(value, 'handle'),
    references: readNumber(value, 'references'),
    ...(value.fat === undefined ? {} : { fat: parseFat(value.fat) }),
    idbPath: readString(value, 'idbPath'),
    info: parseInfo(value.info),
    state,
    busy: readBoolean(value, 'busy'),
    lastUsed: readNumber(value, 'lastUsed'),
    current: parsedCurrent,
    dirty: readBoolean(value, 'dirty'),
  };
}

/** 隧道持有的引用令牌 */
export interface RetainedReference {
  lease: string;
  handle: string;
  references: number;
}

/** 校验 retain 结果 */
export function parseRetainedReference(value: unknown): RetainedReference {
  if (!isPlainRecord(value)) {
    throw new DisasmProtocolError('Invalid retain result: not an object');
  }
  return {
    lease: readString(value, 'lease'),
    handle: readString(value, 'handle'),
    references: readNumber(value, 'references'),
  };
}

/** worker 解释器与启动参数 */
export interface DisasmWorkerRuntime {
  command: string;
  baseArgs: string[];
  env: Record<string, string>;
}

/** `disasm` 单元参数 */
export interface DisasmUnitParams {
  backend: DisasmBackendId;
  loc: DatabaseLocation;
  runtime: DisasmWorkerRuntime;
  idleCloseMs: number;
  maxOpen: number;
}

/** 解析单元参数 */
export function parseDisasmUnitParams(value: unknown): DisasmUnitParams {
  if (!isPlainRecord(value)) {
    throw new DisasmProtocolError('Invalid unit params: not an object');
  }
  const backend = value.backend;
  if (typeof backend !== 'string' || !(DISASM_BACKEND_IDS as readonly string[]).includes(backend)) {
    throw new DisasmProtocolError('Invalid unit params: unknown backend');
  }
  if (!isPlainRecord(value.loc) || !isPlainRecord(value.runtime)) {
    throw new DisasmProtocolError('Invalid unit params: loc and runtime are required');
  }
  const runtime = value.runtime;
  if (typeof runtime.command !== 'string' || !Array.isArray(runtime.baseArgs)) {
    throw new DisasmProtocolError('Invalid unit params: runtime command/baseArgs invalid');
  }
  const env: Record<string, string> = {};
  if (isPlainRecord(runtime.env)) {
    for (const [key, entry] of Object.entries(runtime.env)) {
      if (typeof entry === 'string') {
        env[key] = entry;
      }
    }
  }
  return {
    backend: backend as DisasmBackendId,
    loc: value.loc as unknown as DatabaseLocation,
    runtime: {
      command: runtime.command,
      baseArgs: runtime.baseArgs.filter((item): item is string => typeof item === 'string'),
      env,
    },
    idleCloseMs: readNumber(value, 'idleCloseMs'),
    maxOpen: readNumber(value, 'maxOpen'),
  };
}
