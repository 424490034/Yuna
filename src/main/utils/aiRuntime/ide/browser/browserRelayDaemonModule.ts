// info 守护进程 browser 模块：把 Browser Relay 宿主注册为可租用、可空闲停止的 daemon unit
// info 模块只做生命周期编排，探活、单飞、失败冷却与重试由既有 relay 宿主承担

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
import { createYunaBrowserRelayHost } from '../../../ai/tools/ide/worker/browserRelayHostCore';
import type {
  BrowserRelayHost,
  BrowserRelayHostOptions,
} from '../../../ai/tools/ide/worker/browserRelayHostTypes';
import {
  probeYunaBrowserRelay,
  startYunaBrowserRelayServer,
} from '../../../ai/tools/ide/worker/browserRelayServer';

// info browser 模块身份
export const BROWSER_RELAY_MODULE_KIND = 'browser';
// info 模块协议版本
export const BROWSER_RELAY_MODULE_VERSION = 1;

// info unit 参数
interface BrowserRelayUnitParams {
  idleMs: number;
  options: BrowserRelayHostOptions;
}

// info 读取可选有限数字
function readOptionalNumber(source: Record<string, unknown>, key: string): number | undefined {
  const value = source[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

// info 读取宿主可调参数
function readHostOptions(source: Record<string, unknown>): BrowserRelayHostOptions {
  const options: BrowserRelayHostOptions = {};
  const maxAttempts = readOptionalNumber(source, 'maxAttempts');
  const connectWaitMs = readOptionalNumber(source, 'connectWaitMs');
  const pollIntervalMs = readOptionalNumber(source, 'pollIntervalMs');
  const failureCooldownMs = readOptionalNumber(source, 'failureCooldownMs');
  if (maxAttempts !== undefined) options.maxAttempts = maxAttempts;
  if (connectWaitMs !== undefined) options.connectWaitMs = connectWaitMs;
  if (pollIntervalMs !== undefined) options.pollIntervalMs = pollIntervalMs;
  if (failureCooldownMs !== undefined) options.failureCooldownMs = failureCooldownMs;
  return options;
}

// info 校验 unit 参数
function readUnitParams(value: unknown): BrowserRelayUnitParams {
  const source = typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
  return {
    idleMs: Math.max(0, readOptionalNumber(source, 'idleMs') ?? 0),
    options: readHostOptions(source),
  };
}

// info 一个 relay 宿主的 daemon unit
class BrowserRelayDaemonUnit implements ModuleUnit {
  // info 展示标签
  readonly label = 'browser relay';
  // info 模型：打开即就绪，ensure 时才启动 relay
  readonly ready = Promise.resolve();
  // info 退出承诺
  readonly exited: Promise<ModuleExit>;
  // info relay 宿主
  readonly host: BrowserRelayHost;
  // info 参数快照，供换届重建
  readonly #state: BrowserRelayUnitParams;
  // info 在途 ensure 数
  #calls = 0;
  // info 退出结算器
  #settleExit: (exit: ModuleExit) => void = () => undefined;
  // info 是否已停止
  #stopped = false;
  // info 统一日志写入器
  #log: ModuleLogger | undefined;

  constructor(host: BrowserRelayHost, state: BrowserRelayUnitParams) {
    this.host = host;
    this.#state = state;
    this.exited = new Promise<ModuleExit>((resolve) => {
      this.#settleExit = resolve;
    });
  }

  // info 绑定统一日志
  bindLogger(logger: ModuleLogger): void {
    this.#log = logger;
  }

  // info relay 服务不暴露子进程
  pids(): number[] {
    return [];
  }

  // info 是否有在途 ensure
  busy(): boolean {
    return this.#calls > 0;
  }

  // info 进入一次 ensure
  beginCall(): void {
    this.#calls += 1;
  }

  // info 结束一次 ensure
  endCall(): void {
    this.#calls = Math.max(0, this.#calls - 1);
  }

  // info 不支持字节隧道，直接关闭
  attach(tunnel: ModuleTunnel): void {
    tunnel.close();
  }

  // info 停止 relay 并清理定时器
  stop(reason: string): Promise<void> {
    if (this.#stopped) return Promise.resolve();
    this.#stopped = true;
    this.host.dispose();
    this.#log?.info(`host disposed: ${reason}`);
    this.#settleExit({ exitCode: 0, reason });
    return Promise.resolve();
  }

  // info 换届快照：保留配置，新实例重新探活
  snapshot(): unknown {
    return { ...this.#state, options: { ...this.#state.options } };
  }
}

// info 创建 relay 宿主
function createHost(state: BrowserRelayUnitParams): BrowserRelayHost {
  return createYunaBrowserRelayHost(
    { probe: probeYunaBrowserRelay, start: startYunaBrowserRelayServer },
    state.options,
  );
}

// info 守护进程 browser 模块
export const browserRelayDaemonModule: DaemonModule = {
  kind: BROWSER_RELAY_MODULE_KIND,
  version: BROWSER_RELAY_MODULE_VERSION,
  // info 无租约后按 idleMs 停止
  policy(params: unknown): UnitPolicy {
    const unit = readUnitParams(params);
    return {
      hold: 'leases',
      idleMs: unit.idleMs,
      onIdle: 'stop',
      restart: 'no',
      survive: 'none',
    };
  },
  // info 创建一个 relay 宿主 unit
  open(context: ModuleContext, request: ModuleOpen): ModuleUnit {
    const state = readUnitParams(request.params);
    context.log?.info(`relay idleMs=${state.idleMs}`);
    return new BrowserRelayDaemonUnit(createHost(state), state);
  },
  // info 分发 relay 操作：ensure 与 status
  async call(
    context: ModuleContext,
    method: string,
    _params: unknown,
    _client: ModuleClient,
    unit: { unit: ModuleUnit } | undefined,
  ): Promise<unknown> {
    const target = unit?.unit;
    if (!(target instanceof BrowserRelayDaemonUnit)) {
      throw new Error('browser call requires a browser unit');
    }
    if (method === 'status') return target.host.getLastResult();
    if (method !== 'ensure') throw new Error(`unknown browser method: ${method}`);
    target.beginCall();
    try {
      const result = await target.host.ensure();
      context.log?.info(`ensure status=${result.status} attempts=${result.attempts}`);
      return result;
    } finally {
      target.endCall();
    }
  },
  // info 换届后按快照重建宿主
  async restore(
    _context: ModuleContext,
    _request: Omit<ModuleOpen, 'client' | 'params'>,
    state: unknown,
  ): Promise<ModuleUnit | undefined> {
    try {
      const params = readUnitParams(state);
      return new BrowserRelayDaemonUnit(createHost(params), params);
    } catch {
      return undefined;
    }
  },
};
