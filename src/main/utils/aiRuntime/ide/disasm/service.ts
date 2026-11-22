import path from 'node:path';

import { isDisasmBackendId, type DisasmBackendId } from './backend';
import {
  DisasmDatabaseError,
  DisasmInvalidRequestError,
  DisasmUnavailableError,
} from './errors';
import {
  DisasmHost,
  type DatabaseDescriptor,
  type DisasmHostOptions,
  type OpenDatabaseResult,
} from './host';
import type { DisasmAvailability } from './install';
import {
  formatDatabaseHandle,
  parseDatabaseHandle,
  type DatabaseInfo,
} from './protocol';
import { DSM_JAVASCRIPT_PRELUDE, DSM_PYTHON_PRELUDE } from './prelude';
import { readBinary, parseBinaryView, resolveBinaryViewTarget } from './readBinary';
import type { DisassemblerSettings } from './settings';
import { splitSliceRef } from './store';

/** 默认请求超时 */
const DEFAULT_TIMEOUT_MS = 120_000;
/** 最大请求超时 */
const MAX_TIMEOUT_MS = 600_000;

/** dsm 数据库描述，携带租约时可直接操作 */
export interface DsmDescriptor extends DatabaseDescriptor {
  /** 租约 */
  lease?: string;
}

/** exec 返回结构 */
export interface DsmExecResult {
  output: string;
  value: string | null;
  error: string | null;
}

/** 服务选项 */
export interface DsmServiceOptions extends DisasmHostOptions {
  /** 默认工作目录 */
  cwd?: string;
}

/** 判断普通对象 */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 读取必填字符串 */
function readRequiredString(source: Record<string, unknown>, key: string): string {
  const value = source[key];
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new DisasmInvalidRequestError(`${key} is required`);
  }
  return value;
}

/** 读取可选字符串 */
function readOptionalString(source: Record<string, unknown>, key: string): string | undefined {
  const value = source[key];
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw new DisasmInvalidRequestError(`${key} must be a string`);
  }
  return value;
}

/** 读取可选布尔 */
function readOptionalBoolean(source: Record<string, unknown>, key: string): boolean | undefined {
  const value = source[key];
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'boolean') {
    throw new DisasmInvalidRequestError(`${key} must be a boolean`);
  }
  return value;
}

/** 读取目标：符号名或地址 */
function readTarget(source: Record<string, unknown>): string | number {
  const value = source.target;
  if (typeof value === 'string' && value.trim().length > 0) {
    return value;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  throw new DisasmInvalidRequestError('target is required and must be a symbol or address');
}

/** 读取并钳制超时秒数 */
function readTimeoutSeconds(source: Record<string, unknown>): number {
  const value = source.timeout;
  if (value === undefined || value === null) {
    return DEFAULT_TIMEOUT_MS / 1000;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new DisasmInvalidRequestError('timeout must be a number');
  }
  return Math.min(MAX_TIMEOUT_MS / 1000, Math.max(1, Math.trunc(value)));
}

/** 反汇编高级服务，暴露 dsm 命名空间语义的完整 API */
export class DsmService {
  /** 进程内主机 */
  readonly host: DisasmHost;
  readonly #cwd: string;

  constructor(options: DsmServiceOptions) {
    this.host = new DisasmHost(options);
    this.#cwd = options.cwd ?? process.cwd();
  }

  /** 当前设置 */
  get settings(): DisassemblerSettings {
    return this.host.settings;
  }

  /** 当前可用性 */
  get availability(): DisasmAvailability {
    return this.host.availability;
  }

  /** 计算后端不可用时的明确原因 */
  #skipReason(): string {
    switch (this.settings.backend) {
      case 'none':
        return 'binary analysis is disabled (disassembler.backend=none)';
      case 'ida':
        return this.availability.ida
          ? 'IDA backend failed to start'
          : 'IDA with idalib is not installed';
      case 'ghidra':
        return this.availability.ghidraReadiness?.reason ?? 'Ghidra is not ready';
      case 'binja':
        return this.availability.binja
          ? 'Binary Ninja backend failed to start'
          : 'Binary Ninja is not installed';
      case 'auto':
        return (
          this.availability.ghidraReadiness?.reason ?? 'no disassembler backend is available'
        );
    }
  }

  /** 状态快照 */
  status(): Record<string, unknown> {
    const backend = this.host.backend;
    const units = this.host.list();
    return {
      backend: backend ?? null,
      choice: this.settings.backend,
      skipped: backend === undefined,
      skipReason: backend === undefined ? this.#skipReason() : undefined,
      settings: this.settings,
      availability: this.availability,
      openCount: units.length,
      units,
    };
  }

  /** 分发 dsm 动作 */
  async invoke(params: unknown): Promise<unknown> {
    if (!isPlainRecord(params)) {
      throw new DisasmInvalidRequestError('dsm parameters must be an object');
    }
    const action = params.action;
    if (typeof action !== 'string') {
      throw new DisasmInvalidRequestError('dsm action is required');
    }
    switch (action) {
      case 'open':
        return this.open(params);
      case 'list':
        return this.list();
      case 'get':
        return this.get(params);
      case 'view':
        return this.view(params);
      case 'exec':
        return this.exec(params);
      case 'rename':
        return this.rename(params);
      case 'comment':
        return this.comment(params);
      case 'setType':
        return this.setType(params);
      case 'makeFunction':
        return this.makeFunction(params);
      case 'save':
        return this.save(params);
      case 'close':
        return this.close(params);
      case 'handle':
        return this.handle(params);
      case 'read':
        return this.read(params);
      case 'prelude':
        return this.prelude();
      case 'status':
      case 'health':
        return this.status();
      default:
        throw new DisasmInvalidRequestError(`unknown dsm action: ${action}`);
    }
  }

  /** 打开二进制或数据库 */
  async open(params: Record<string, unknown>): Promise<DsmDescriptor> {
    const rawPath = readRequiredString(params, 'path');
    const portable = parseDatabaseHandle(rawPath);
    if (portable) {
      const opened = await this.host.get(portable.id);
      if (opened.descriptor.handle !== rawPath) {
        throw new DisasmDatabaseError(
          'database-closed',
          'dsm handle has expired; the original database is no longer open',
        );
      }
      return this.#withLease(opened);
    }
    const { path: sourcePath, arch } = splitSliceRef(rawPath);
    const absolutePath = path.resolve(this.#cwd, sourcePath);
    const opened = await this.host.open({
      sourcePath: absolutePath,
      ...(arch === undefined ? {} : { arch }),
    });
    return this.#withLease(opened);
  }

  /** 列出已打开数据库 */
  list(): DatabaseDescriptor[] {
    return this.host.list();
  }

  /** 获取数据库引用 */
  async get(params: Record<string, unknown>): Promise<DsmDescriptor> {
    const ref = readOptionalString(params, 'ref');
    const opened = await this.host.get(ref);
    return this.#withLease(opened);
  }

  /** 查看数据库视图 */
  async view(params: Record<string, unknown>): Promise<string> {
    const backend = this.#readBackend(params);
    const lease = readRequiredString(params, 'lease');
    const view = readOptionalString(params, 'view') ?? 'overview';
    return this.host.request<string>({
      lease,
      backend,
      method: 'view',
      params: { ...parseBinaryView(view) },
    });
  }

  /** 执行脚本 */
  async exec(params: Record<string, unknown>): Promise<DsmExecResult> {
    const backend = this.#readBackend(params);
    const lease = readRequiredString(params, 'lease');
    const code = readRequiredString(params, 'code');
    const timeoutMs = readTimeoutSeconds(params) * 1000;
    return this.host.request<DsmExecResult>({
      lease,
      backend,
      method: 'exec',
      params: { code },
      timeoutMs,
    });
  }

  /** 重命名符号 */
  async rename(params: Record<string, unknown>): Promise<unknown> {
    const backend = this.#readBackend(params);
    const lease = readRequiredString(params, 'lease');
    const target = readTarget(params);
    const name = readRequiredString(params, 'name');
    return this.host.request({ lease, backend, method: 'rename', params: { target, name } });
  }

  /** 添加注释 */
  async comment(params: Record<string, unknown>): Promise<unknown> {
    const backend = this.#readBackend(params);
    const lease = readRequiredString(params, 'lease');
    const target = readTarget(params);
    const text = readOptionalString(params, 'text') ?? '';
    const repeatable = readOptionalBoolean(params, 'repeatable') ?? false;
    return this.host.request({
      lease,
      backend,
      method: 'comment',
      params: { target, text, repeatable },
    });
  }

  /** 设置类型 */
  async setType(params: Record<string, unknown>): Promise<unknown> {
    const backend = this.#readBackend(params);
    const lease = readRequiredString(params, 'lease');
    const target = readTarget(params);
    const decl = readRequiredString(params, 'decl');
    return this.host.request({
      lease,
      backend,
      method: 'set_type',
      params: { target, decl },
    });
  }

  /** 创建函数 */
  async makeFunction(params: Record<string, unknown>): Promise<unknown> {
    const backend = this.#readBackend(params);
    const lease = readRequiredString(params, 'lease');
    const target = readTarget(params);
    return this.host.request({
      lease,
      backend,
      method: 'make_function',
      params: { target },
    });
  }

  /** 保存数据库 */
  async save(params: Record<string, unknown>): Promise<{ path: string }> {
    const backend = this.#readBackend(params);
    const lease = readRequiredString(params, 'lease');
    await this.host.save(lease, backend);
    return { path: this.host.describeLease(lease).path };
  }

  /** 关闭引用 */
  async close(params: Record<string, unknown>): Promise<null> {
    const backend = this.#readBackend(params);
    const lease = readRequiredString(params, 'lease');
    const save = readOptionalBoolean(params, 'save') ?? true;
    // 关闭前校验后端一致，避免误关其他后端引用
    this.host.describeLease(lease);
    if (this.host.backend !== undefined && backend !== this.host.backend) {
      throw new DisasmDatabaseError(
        'database-closed',
        'Disassembler backend changed; reopen with dsm.open(path or handle).',
      );
    }
    await this.host.release(lease, save);
    return null;
  }

  /** 返回可移植句柄 */
  handle(params: Record<string, unknown>): string {
    const lease = readRequiredString(params, 'lease');
    return this.host.handle(lease);
  }

  /** 裸二进制元数据或显式视图 */
  async read(params: Record<string, unknown>): Promise<{ text: string; metadata?: unknown }> {
    const readPath = readRequiredString(params, 'path');
    const view = readOptionalString(params, 'view');
    const arch = readOptionalString(params, 'arch');
    const cwd = readOptionalString(params, 'cwd') ?? this.#cwd;
    const targetPath = path.resolve(cwd, readPath);
    if (view !== undefined && view !== '') {
      const result = await readBinary({
        target: {
          absolutePath: targetPath,
          view,
          ...(arch === undefined ? {} : { arch }),
          ...(this.host.backend === undefined ? {} : { backend: this.host.backend }),
        },
        host: this.host,
      });
      return { text: result.text };
    }
    const explicit = await resolveBinaryViewTarget({
      readPath,
      cwd,
      backend: this.host.backend,
    });
    if (explicit) {
      const result = await readBinary({ target: explicit, host: this.host });
      return {
        text: result.text,
        ...(result.metadata === undefined ? {} : { metadata: result.metadata }),
      };
    }
    const result = await readBinary({
      target: {
        absolutePath: targetPath,
        view: '',
        ...(arch === undefined ? {} : { arch }),
        ...(this.host.backend === undefined ? {} : { backend: this.host.backend }),
      },
      host: this.host,
    });
    return {
      text: result.text,
      ...(result.metadata === undefined ? {} : { metadata: result.metadata }),
    };
  }

  /** 返回 dsm 命名空间源码 */
  prelude(): { javascript: string; python: string; bridge: string } {
    return {
      javascript: DSM_JAVASCRIPT_PRELUDE,
      python: DSM_PYTHON_PRELUDE,
      bridge: '__yuna_prelude__',
    };
  }

  /** 读取后端参数，缺省使用当前后端 */
  #readBackend(params: Record<string, unknown>): DisasmBackendId {
    const value = params.backend;
    if (value === undefined || value === null) {
      const active = this.host.backend;
      if (!active) {
        throw new DisasmUnavailableError('dsm is disabled in the current session');
      }
      return active;
    }
    if (!isDisasmBackendId(value)) {
      throw new DisasmInvalidRequestError(`unknown disassembler backend: ${String(value)}`);
    }
    return value;
  }

  /** 附加租约 */
  #withLease(opened: OpenDatabaseResult): DsmDescriptor {
    return { ...opened.descriptor, lease: opened.lease };
  }
}

/** 构造可移植句柄 */
export function describeHandle(descriptor: { backend: DisasmBackendId; id: string }, instance: string): string {
  return formatDatabaseHandle({ backend: descriptor.backend, id: descriptor.id, instance });
}

/** 空数据库信息 */
export const EMPTY_DATABASE_INFO: DatabaseInfo = {
  module: '',
  format: '',
  arch: '',
  bitness: 0,
};
