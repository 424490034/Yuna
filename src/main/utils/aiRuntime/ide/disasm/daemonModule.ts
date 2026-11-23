// info 守护进程 dsm 模块：把一个反汇编服务实例注册为可租用、可空闲停止的 daemon unit
// info 模块只做生命周期编排，数据库 worker 与租约语义由既有 DsmService 承担

import type {
  DaemonModule,
  ModuleClient,
  ModuleContext,
  ModuleExit,
  ModuleOpen,
  ModuleTunnel,
  ModuleUnit,
} from '../services/daemon/unified/module';
import type { ModuleLogger } from '../services/daemon/unified/moduleLogCore';
import type { UnitPolicy } from '../services/daemon/unified/protocol';
import { DsmService } from './service';
import {
  normalizeDisassemblerSettings,
  type DisassemblerSettings,
} from './settings';
import { resolveDefaultStoreRoot } from './paths';

// info dsm 模块身份
export const DISASM_MODULE_KIND = 'disasm';
// info 模块协议版本
export const DISASM_MODULE_VERSION = 1;
// info 默认空闲关闭时长（毫秒）
const DEFAULT_IDLE_CLOSE_MS = 900_000;
// info 默认同时打开上限
const DEFAULT_MAX_OPEN = 4;

// info unit 参数
interface DisasmUnitParams {
  settings: DisassemblerSettings;
  storeRoot: string;
  cwd: string;
  idleCloseMs: number;
  maxOpen: number;
}

// info 读取可选字符串
function readOptionalString(source: Record<string, unknown>, key: string): string | undefined {
  const value = source[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

// info 读取可选有限数字
function readOptionalNumber(source: Record<string, unknown>, key: string): number | undefined {
  const value = source[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

// info 校验 unit 参数
function readUnitParams(value: unknown): DisasmUnitParams {
  const source = typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
  const settingsSource = typeof source.settings === 'object' && source.settings !== null ? source.settings : source;
  const idleCloseMs = readOptionalNumber(source, 'idleCloseMs');
  const maxOpen = readOptionalNumber(source, 'maxOpen');
  return {
    settings: normalizeDisassemblerSettings(settingsSource),
    storeRoot: readOptionalString(source, 'storeRoot') ?? resolveDefaultStoreRoot(),
    cwd: readOptionalString(source, 'cwd') ?? process.cwd(),
    idleCloseMs: Math.max(0, idleCloseMs ?? DEFAULT_IDLE_CLOSE_MS),
    maxOpen: Math.max(1, maxOpen ?? DEFAULT_MAX_OPEN),
  };
}

// info 一个 dsm 服务实例的 daemon unit
class DisasmDaemonUnit implements ModuleUnit {
  // info 展示标签
  readonly label = 'dsm';
  // info 模型：打开即就绪，数据库按需打开
  readonly ready = Promise.resolve();
  // info 退出承诺
  readonly exited: Promise<ModuleExit>;
  // info 反汇编服务
  readonly service: DsmService;
  // info 参数快照，供换届重建
  readonly #state: DisasmUnitParams;
  // info 在途调用数
  #calls = 0;
  // info 退出结算器
  #settleExit: (exit: ModuleExit) => void = () => undefined;
  // info 是否已停止
  #stopped = false;
  // info 统一日志写入器
  #log: ModuleLogger | undefined;

  constructor(service: DsmService, state: DisasmUnitParams) {
    this.service = service;
    this.#state = state;
    this.exited = new Promise<ModuleExit>((resolve) => {
      this.#settleExit = resolve;
    });
  }

  // info 绑定统一日志
  bindLogger(logger: ModuleLogger): void {
    this.#log = logger;
  }

  // info dsm 的 worker 由服务内部管理，不对外暴露 pid
  pids(): number[] {
    return [];
  }

  // info 是否有在途 dsm 调用
  busy(): boolean {
    return this.#calls > 0;
  }

  // info 进入一次调用
  beginCall(): void {
    this.#calls += 1;
  }

  // info 结束一次调用
  endCall(): void {
    this.#calls = Math.max(0, this.#calls - 1);
  }

  // info 不支持字节隧道，直接关闭
  attach(tunnel: ModuleTunnel): void {
    tunnel.close();
  }

  // info 停止并释放全部数据库
  async stop(reason: string): Promise<void> {
    if (this.#stopped) return;
    this.#stopped = true;
    await this.service.host.dispose();
    this.#log?.info(`service disposed: ${reason}`);
    this.#settleExit({ exitCode: 0, reason });
  }

  // info 换届快照：保留配置，数据库由新实例按需重开
  snapshot(): unknown {
    return { ...this.#state, settings: { ...this.#state.settings } };
  }
}

// info 读取可调用参数
function readCallParams(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

// info 守护进程 dsm 模块
export const disasmDaemonModule: DaemonModule = {
  kind: DISASM_MODULE_KIND,
  version: DISASM_MODULE_VERSION,
  // info 有租约即存活；空闲后按 flush-stop 关闭数据库
  policy(params: unknown): UnitPolicy {
    const unit = readUnitParams(params);
    return {
      hold: unit.idleCloseMs > 0 ? 'leases' : 'persist',
      idleMs: unit.idleCloseMs,
      onIdle: 'flush-stop',
      cap: unit.maxOpen,
      restart: 'no',
      survive: 'none',
    };
  },
  // info 创建一个反汇编服务 unit
  open(context: ModuleContext, request: ModuleOpen): ModuleUnit {
    const params = readUnitParams(request.params);
    context.log?.info(`backend=${params.settings.backend} maxOpen=${params.maxOpen}`);
    const service = new DsmService({
      settings: params.settings,
      storeRoot: params.storeRoot,
      cwd: params.cwd,
    });
    return new DisasmDaemonUnit(service, params);
  },
  // info 分发 dsm 动作；method 可为 invoke 或直接的动作名
  async call(
    context: ModuleContext,
    method: string,
    params: unknown,
    _client: ModuleClient,
    unit: { unit: ModuleUnit } | undefined,
  ): Promise<unknown> {
    const target = unit?.unit;
    if (!(target instanceof DisasmDaemonUnit)) {
      throw new Error('dsm call requires a disasm unit');
    }
    const payload = readCallParams(params);
    const action = method === 'invoke' ? payload.action : method;
    if (typeof action !== 'string') throw new Error('dsm action is required');
    context.log?.info(`action ${action}`);
    target.beginCall();
    try {
      return await target.service.invoke({ ...payload, action });
    } finally {
      target.endCall();
    }
  },
  // info 换届后按快照重建服务
  async restore(
    _context: ModuleContext,
    _request: Omit<ModuleOpen, 'client' | 'params'>,
    state: unknown,
  ): Promise<ModuleUnit | undefined> {
    try {
      const params = readUnitParams(state);
      const service = new DsmService({
        settings: params.settings,
        storeRoot: params.storeRoot,
        cwd: params.cwd,
      });
      return new DisasmDaemonUnit(service, params);
    } catch {
      return undefined;
    }
  },
};
