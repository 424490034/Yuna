import { randomUUID } from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';

import {
  DISASM_BACKENDS,
  databaseOwner,
  type DisasmBackend,
  type DisasmBackendId,
} from './backend';
import { DisasmBinaryError, DisasmDatabaseError, DisasmUnavailableError } from './errors';
import { acquireFileLock } from './fileLock';
import {
  resolveActiveBackend,
  resolveDisasmAvailability,
  type DisasmAvailability,
} from './install';
import {
  formatDatabaseHandle,
  type DatabaseInfo,
  type DisasmWorkerRuntime,
  type HostCallMethod,
  type HostStatus,
  type RetainedReference,
  type WorkerMethod,
} from './protocol';
import { resolveDefaultStoreRoot, workerEndpointPath, workerLogPath } from './paths';
import { resolveWorkerRuntime, type WorkerRuntimeResolver } from './pythonRuntime';
import type { DisassemblerSettings } from './settings';
import {
  databaseRef,
  isExecutableFile,
  locateDatabase,
  prepareStoreDir,
  type DatabaseLocation,
  type FatSelection,
} from './store';
import { DisasmWorker, type WorkerFiles, type WorkerRequestOptions } from './supervisor';

/** 主机选项 */
export interface DisasmHostOptions {
  /** 反汇编设置 */
  settings: DisassemblerSettings;
  /** 数据根目录 */
  storeRoot?: string;
  /** 可用性覆盖 */
  availability?: DisasmAvailability;
  /** 运行时解析覆盖 */
  resolveRuntime?: WorkerRuntimeResolver;
  /** 当前时间函数 */
  now?: () => number;
}

/** 引用租约持有者 */
interface LeaseRecord {
  /** 后端 */
  backend: DisasmBackendId;
  /** 单元 key */
  key: string;
  /** 租约 */
  lease: string;
  /** 数据库引用 */
  handle: string;
}

/** 数据库描述 */
export interface DatabaseDescriptor {
  id: string;
  backend: DisasmBackendId;
  ref: string;
  path: string;
  info: DatabaseInfo;
  handle: string;
  references: number;
  state: 'opening' | 'open';
}

/** 打开结果 */
export interface OpenDatabaseResult {
  descriptor: DatabaseDescriptor;
  lease: string;
  handle: string;
}

/** 打开输入 */
export interface OpenDatabaseInput {
  /** 源路径 */
  sourcePath: string;
  /** universal 切片 */
  arch?: string;
}

/** 请求输入 */
export interface DatabaseRequestInput {
  /** 租约 */
  lease: string;
  /** 后端 */
  backend: DisasmBackendId;
  /** worker 方法 */
  method: HostCallMethod;
  /** 方法参数 */
  params: Record<string, unknown>;
  /** 取消信号 */
  signal?: AbortSignal;
  /** 超时 */
  timeoutMs?: number;
}

/** 一个打开的反汇编数据库单元 */
class DisasmUnit {
  /** 单元 key */
  readonly key: string;
  /** 后端静态定义 */
  readonly backend: DisasmBackend;
  /** 数据库位置 */
  readonly loc: DatabaseLocation;
  /** 实例 UUID */
  readonly instance = randomUUID();
  /** universal 切片 */
  readonly fat?: FatSelection;
  readonly #idleCloseMs: number;
  readonly #now: () => number;
  readonly #opening: Promise<DisasmWorker>;
  readonly #references = new Set<string>();
  #worker: DisasmWorker | undefined;
  #saveOnRelease = false;
  #closing: Promise<void> | undefined;
  #idleTimer: NodeJS.Timeout | undefined;

  constructor(options: {
    backend: DisasmBackend;
    loc: DatabaseLocation;
    start: () => Promise<DisasmWorker>;
    idleCloseMs: number;
    now: () => number;
  }) {
    this.backend = options.backend;
    this.loc = options.loc;
    this.fat = options.loc.fat;
    this.key = `${options.backend.id}:${options.loc.id}`;
    this.#idleCloseMs = options.idleCloseMs;
    this.#now = options.now;
    this.#opening = options.start();
    this.#opening.then(
      (worker) => {
        this.#worker = worker;
        this.#scheduleIdle();
      },
      () => undefined,
    );
    this.#opening.catch(() => undefined);
  }

  /** 等待打开完成 */
  opened(): Promise<DisasmWorker> {
    return this.#opening;
  }

  /** 数据库句柄 */
  get handle(): string {
    return formatDatabaseHandle({ backend: this.backend.id, id: this.loc.id, instance: this.instance });
  }

  /** 数据库引用 */
  get ref(): string {
    return databaseRef(this.loc);
  }

  /** 后端报告路径 */
  get idbPath(): string {
    return this.#worker?.idbPath ?? this.loc.openPath;
  }

  /** 加载器信息 */
  get info(): DatabaseInfo {
    return this.#worker?.info ?? { module: '', format: '', arch: '', bitness: 0 };
  }

  /** 引用数量 */
  get references(): number {
    return this.#references.size;
  }

  /** 是否仍在打开 */
  get opening(): boolean {
    return this.#worker === undefined && this.#closing === undefined;
  }

  /** 是否正在关闭 */
  get closing(): boolean {
    return this.#closing !== undefined;
  }

  /** 等待关闭完成；未关闭时立即完成 */
  closed(): Promise<void> {
    return this.#closing ?? Promise.resolve();
  }

  /** 是否忙碌 */
  busy(): boolean {
    if (this.#closing) {
      return false;
    }
    const worker = this.#worker;
    return !worker?.opened || worker.busy || this.#references.size > 0;
  }

  /** 状态快照 */
  status(): HostStatus {
    const worker = this.#worker;
    const base = {
      id: this.loc.id,
      ref: this.ref,
      handle: this.handle,
      references: this.#references.size,
      ...(this.fat === undefined ? {} : { fat: this.fat }),
      idbPath: this.idbPath,
      info: this.info,
    };
    if (!worker?.opened) {
      return {
        ...base,
        state: 'opening',
        busy: true,
        lastUsed: this.#now(),
        current: null,
        dirty: false,
      };
    }
    return {
      ...base,
      state: 'open',
      busy: worker.busy,
      lastUsed: worker.lastUsed,
      current: worker.current,
      dirty: worker.needsSave,
    };
  }

  /** 增加一个引用令牌 */
  retain(expected?: string): RetainedReference {
    if (this.#closing) {
      throw new DisasmDatabaseError('database-closed', `database ${this.loc.id} is closing`);
    }
    if (expected !== undefined && expected !== this.handle) {
      throw new DisasmDatabaseError(
        'database-closed',
        'dsm handle has expired; the original database is no longer open',
      );
    }
    const lease = randomUUID();
    this.#references.add(lease);
    this.#clearIdle();
    return { lease, handle: this.handle, references: this.#references.size };
  }

  /** 释放引用 */
  release(lease: string, save: boolean): void {
    if (!this.#references.delete(lease)) {
      throw new DisasmDatabaseError(
        'database-closed',
        'database reference is not owned by this caller or was already released',
      );
    }
    this.#saveOnRelease ||= save;
    if (this.#references.size === 0) {
      void this.#closeUnreferenced();
    }
  }

  /** 执行请求 */
  async call<T>(method: WorkerMethod, params: object, options: WorkerRequestOptions = {}): Promise<T> {
    const worker = await this.#opening;
    if (this.#closing) {
      throw new DisasmDatabaseError('database-closed', `database ${this.loc.id} is closing`);
    }
    return worker.request<T>(method, params, options);
  }

  /** 保存 */
  async save(): Promise<void> {
    await this.call('save', {});
  }

  /** 关闭无引用数据库 */
  async #closeUnreferenced(): Promise<void> {
    const worker = this.#worker;
    if (this.#references.size > 0 || !worker?.opened || this.#closing) {
      return;
    }
    this.#clearIdle();
    this.#closing = worker.close({ save: this.#saveOnRelease });
    await this.#closing;
  }

  /** 显式关闭 */
  async close(save: boolean): Promise<void> {
    if (this.#references.size > 0) {
      throw new DisasmDatabaseError(
        'database-busy',
        `Database has ${this.#references.size} active dsm references; each owner must close its own handle`,
      );
    }
    const worker = await this.#opening;
    this.#closing ??= worker.close({ save });
    await this.#closing;
  }

  /** 停止单元，忽略引用 */
  async stop(): Promise<void> {
    this.#clearIdle();
    const worker = this.#worker ?? (await this.#opening.catch(() => undefined));
    if (!worker) {
      return;
    }
    if (worker.opened) {
      this.#closing ??= worker.close({ save: true });
      await this.#closing;
    } else {
      await worker.kill();
    }
  }

  /** 安排空闲关闭 */
  #scheduleIdle(): void {
    this.#clearIdle();
    if (this.#idleCloseMs <= 0 || this.#references.size > 0 || !this.#worker?.opened) {
      return;
    }
    this.#idleTimer = setTimeout(() => {
      if (this.#references.size === 0 && !this.#worker?.busy) {
        void this.#closeUnreferenced().catch(() => undefined);
      }
    }, this.#idleCloseMs);
    this.#idleTimer.unref();
  }

  /** 清除空闲计时器 */
  #clearIdle(): void {
    if (this.#idleTimer) {
      clearTimeout(this.#idleTimer);
      this.#idleTimer = undefined;
    }
  }
}

/** 进程内反汇编主机，保持 daemon 单元/租约语义 */
export class DisasmHost {
  readonly #settings: DisassemblerSettings;
  readonly #storeRoot: string;
  readonly #availability: DisasmAvailability;
  readonly #resolveRuntime: (backend: DisasmBackendId) => Promise<DisasmWorkerRuntime>;
  readonly #now: () => number;
  readonly #units = new Map<string, DisasmUnit>();
  readonly #leases = new Map<string, LeaseRecord>();

  constructor(options: DisasmHostOptions) {
    this.#settings = options.settings;
    this.#storeRoot = path.resolve(options.storeRoot ?? resolveDefaultStoreRoot());
    this.#availability =
      options.availability ??
      resolveDisasmAvailability({ settings: options.settings, storeRoot: this.#storeRoot });
    this.#resolveRuntime =
      options.resolveRuntime ??
      ((backend) =>
        resolveWorkerRuntime({
          backend,
          definition: DISASM_BACKENDS[backend],
          settings: this.#settings,
          availability: this.#availability,
        }));
    this.#now = options.now ?? Date.now;
  }

  /** 当前设置 */
  get settings(): DisassemblerSettings {
    return this.#settings;
  }

  /** 当前可用性 */
  get availability(): DisasmAvailability {
    return this.#availability;
  }

  /** 数据根目录 */
  get storeRoot(): string {
    return this.#storeRoot;
  }

  /** 实际服务后端 */
  get backend(): DisasmBackendId | undefined {
    return resolveActiveBackend(this.#settings.backend, this.#availability);
  }

  /** 打开数据库并获取引用 */
  async open(input: OpenDatabaseInput): Promise<OpenDatabaseResult> {
    const backend = this.backend;
    if (!backend) {
      const readiness = this.#availability.ghidraReadiness;
      const detail =
        readiness && this.#settings.backend !== 'none' && readiness.state !== 'ready'
          ? ` Ghidra: ${readiness.reason ?? readiness.state}.`
          : '';
      throw new DisasmUnavailableError(
        `Binary analysis is disabled or unavailable; set disassembler.backend to auto, ida, ghidra, or binja (current: ${this.#settings.backend}).${detail}`,
      );
    }
    const absolutePath = path.resolve(input.sourcePath);
    const stat = await fsp.stat(absolutePath).catch(() => null);
    if (!stat?.isFile()) {
      throw new DisasmBinaryError(`Not an executable or supported database: ${absolutePath}`);
    }
    const owner = databaseOwner(absolutePath);
    if (owner && owner.id !== backend) {
      throw new DisasmBinaryError(
        `${owner.label} database ${absolutePath} cannot be opened with the active ${DISASM_BACKENDS[backend].label} backend; set disassembler.backend to ${owner.id}.`,
      );
    }
    if (!owner && !(await isExecutableFile(absolutePath))) {
      throw new DisasmBinaryError(`Not an executable or supported database: ${absolutePath}`);
    }
    const definition = DISASM_BACKENDS[backend];
    const loc = await locateDatabase(definition, absolutePath, { arch: input.arch }, this.#storeRoot);
    const key = `${backend}:${loc.id}`;
    let unit = this.#units.get(key);
    if (unit?.closing) {
      await unit.closed();
      if (this.#units.get(key) === unit) {
        this.#units.delete(key);
      }
      unit = undefined;
    }
    if (!unit) {
      await this.#evictForCapacity();
      unit = new DisasmUnit({
        backend: definition,
        loc,
        start: () => this.#startWorker(definition, loc),
        idleCloseMs: this.#settings.idleCloseSec * 1000,
        now: this.#now,
      });
      this.#units.set(key, unit);
    }
    try {
      await unit.opened();
    } catch (error) {
      if (this.#units.get(key) === unit) {
        this.#units.delete(key);
      }
      throw error;
    }
    const reference = unit.retain();
    this.#leases.set(reference.lease, {
      backend,
      key,
      lease: reference.lease,
      handle: reference.handle,
    });
    return {
      descriptor: this.#describe(unit),
      lease: reference.lease,
      handle: reference.handle,
    };
  }

  /** 锁、准备目录、启动并打开 worker */
  async #startWorker(definition: DisasmBackend, loc: DatabaseLocation): Promise<DisasmWorker> {
    if (loc.kind === 'store') {
      await fsp.mkdir(loc.dir, { recursive: true });
    }
    const lock = await acquireFileLock(loc.lockTarget);
    let worker: DisasmWorker | undefined;
    try {
      await prepareStoreDir(definition, loc);
      const runtime = await this.#resolveRuntime(definition.id);
      const suffix = randomUUID().slice(0, 8);
      const files: WorkerFiles = {
        endpoint: workerEndpointPath(this.#storeRoot, `${definition.id}:${loc.id}`, suffix),
        logPath: workerLogPath(this.#storeRoot, `${definition.id}:${loc.id}`),
      };
      worker = await DisasmWorker.spawn(definition, loc, runtime, lock, files);
      await worker.open(loc);
      return worker;
    } catch (error) {
      if (worker) {
        await worker.kill().catch(() => undefined);
      } else {
        lock.release();
      }
      throw error;
    }
  }

  /** 描述单元 */
  #describe(unit: DisasmUnit): DatabaseDescriptor {
    const status = unit.status();
    return {
      id: status.id,
      backend: unit.backend.id,
      ref: status.ref,
      path: status.idbPath,
      info: status.info,
      handle: status.handle,
      references: status.references,
      state: status.state,
    };
  }

  /** 列出全部已打开数据库 */
  list(): DatabaseDescriptor[] {
    return [...this.#units.values()]
      .filter((unit) => !unit.opening && !unit.closing)
      .map((unit) => this.#describe(unit));
  }

  /** 按引用获取并保留数据库 */
  async get(ref?: string): Promise<OpenDatabaseResult> {
    let unit: DisasmUnit | undefined;
    if (ref === undefined) {
      const open = [...this.#units.values()].filter((entry) => !entry.opening);
      if (open.length === 0) {
        throw new DisasmDatabaseError(
          'database-closed',
          'Database reference is closed or expired; reopen with dsm.open(path or handle).',
        );
      }
      if (open.length > 1) {
        throw new DisasmDatabaseError(
          'database-busy',
          `Multiple databases open (${open.map((entry) => entry.loc.id).join(', ')}); pass dsm.get(ref).`,
        );
      }
      unit = open[0];
    } else {
      const lease = this.#leases.get(ref);
      if (lease) {
        unit = this.#units.get(lease.key);
      }
      if (!unit) {
        unit = [...this.#units.values()].find(
          (entry) =>
            entry.loc.id === ref ||
            entry.ref === ref ||
            entry.key === ref ||
            entry.handle === ref,
        );
      }
      if (!unit) {
        throw new DisasmDatabaseError(
          'database-closed',
          'Database reference is closed or expired; reopen with dsm.open(path or handle).',
        );
      }
    }
    const reference = unit.retain();
    this.#leases.set(reference.lease, {
      backend: unit.backend.id,
      key: unit.key,
      lease: reference.lease,
      handle: reference.handle,
    });
    return {
      descriptor: this.#describe(unit),
      lease: reference.lease,
      handle: reference.handle,
    };
  }

  /** 执行数据库请求 */
  async request<T>(input: DatabaseRequestInput): Promise<T> {
    const unit = this.#unitFor(input.lease, input.backend);
    return unit.call<T>(input.method, input.params, {
      ...(input.signal === undefined ? {} : { signal: input.signal }),
      ...(input.timeoutMs === undefined ? {} : { timeoutMs: input.timeoutMs }),
    });
  }

  /** 保存数据库 */
  async save(lease: string, backend: DisasmBackendId): Promise<void> {
    await this.#unitFor(lease, backend).save();
  }

  /** 释放引用 */
  async release(lease: string, save: boolean): Promise<void> {
    const record = this.#leases.get(lease);
    if (!record) {
      throw new DisasmDatabaseError('database-closed', 'Database reference is closed or expired');
    }
    const unit = this.#units.get(record.key);
    this.#leases.delete(lease);
    if (!unit) {
      throw new DisasmDatabaseError('database-closed', 'Database reference is closed or expired');
    }
    unit.release(lease, save);
    if (unit.references === 0) {
      const key = record.key;
      void (async () => {
        if (unit.opening) {
          await unit.opened().catch(() => undefined);
          if (unit.references === 0) {
            await unit.close(true).catch(() => undefined);
          }
        }
        await unit.closed();
        if (unit.references === 0 && this.#units.get(key) === unit) {
          this.#units.delete(key);
        }
      })();
    }
  }

  /** 数据库句柄 */
  handle(lease: string): string {
    const record = this.#leases.get(lease);
    if (!record) {
      throw new DisasmDatabaseError('database-closed', 'Database reference is closed or expired');
    }
    return record.handle;
  }

  /** 描述某个租约对应的数据库 */
  describeLease(lease: string): DatabaseDescriptor {
    const record = this.#leases.get(lease);
    if (!record) {
      throw new DisasmDatabaseError('database-closed', 'Database reference is closed or expired');
    }
    const unit = this.#units.get(record.key);
    if (!unit) {
      throw new DisasmDatabaseError('database-closed', 'Database reference is closed or expired');
    }
    return this.#describe(unit);
  }

  /** 查找租约对应单元 */
  #unitFor(lease: string, backend: DisasmBackendId): DisasmUnit {
    const record = this.#leases.get(lease);
    if (!record) {
      throw new DisasmDatabaseError(
        'database-closed',
        'Database reference is closed or expired; reopen with dsm.open(path or handle).',
      );
    }
    if (record.backend !== backend) {
      throw new DisasmDatabaseError(
        'database-closed',
        'Disassembler backend changed; reopen with dsm.open(path or handle).',
      );
    }
    const unit = this.#units.get(record.key);
    if (!unit) {
      throw new DisasmDatabaseError(
        'database-closed',
        'Database reference is closed or expired; reopen with dsm.open(path or handle).',
      );
    }
    return unit;
  }

  /** 按 maxOpen 淘汰最久未用空闲单元 */
  async #evictForCapacity(): Promise<void> {
    while (this.#units.size >= Math.max(1, this.#settings.maxOpen)) {
      const idle = [...this.#units.entries()]
        .filter(([, unit]) => !unit.busy() && unit.references === 0)
        .sort((left, right) => left[1].status().lastUsed - right[1].status().lastUsed);
      if (idle.length === 0) {
        return;
      }
      const [key, unit] = idle[0];
      this.#units.delete(key);
      await unit.stop().catch(() => undefined);
    }
  }

  /** 关闭全部单元 */
  async dispose(): Promise<void> {
    const units = [...this.#units.values()];
    this.#units.clear();
    this.#leases.clear();
    await Promise.all(units.map((unit) => unit.stop().catch(() => undefined)));
  }
}
