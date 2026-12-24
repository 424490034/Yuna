/**
 * dshResourceRegistry — 官方 `ctx.resources` 服务等价实现（渲染层）。
 *
 * 官方包 @deepseek-ai/dsh-client-resources：按 `dsh-resource://<protocol>/…` 地址
 * 注册资源提供者，消费面经 `source(address)` 拿可观察快照（loading/live/failed/none）。
 *
 * 宿主桥接口径（与官方 resources.ts 语义一致）：
 *   - 记录对每个曾出现的地址长期保留（source 引用稳定，React 渲染-订阅窗口与
 *     StrictMode 重挂不重启流）
 *   - holders 计数 = 订阅者 + pin；归零即中止流并把快照回落 loading/none
 *   - 提供者注册/注销时对同协议记录 attach/detach（在持有的记录上重开/停流）
 *   - 失败帧保留上一次值、带 failure；帧在取消后到达即丢弃
 *
 * CUA 消费面：cua-app-icon（应用图标）与 cua-session-apps（会话应用流）两个协议。
 */
import { createSnapshotStore, type ObservableSnapshot, type SnapshotStore } from '../../../../../../agent-chat/src/extensions/dshRuntime/dshClientStoreBridge';

/** 资源地址唯一 scheme */
export const DSH_RESOURCE_SCHEME = 'dsh-resource';

/** 资源打开上下文（官方 ResourceOpenContext 消费子集） */
export interface DshResourceOpenContext {
  /** 流生命周期信号 */
  readonly signal: AbortSignal;
}

/** 资源快照（官方 ResourceSnapshot 消费面） */
export interface DshResourceSnapshot<T = unknown> {
  /** 状态：none 无提供者 / loading 取数中 / live 有值 / failed 失败 */
  status: 'none' | 'loading' | 'live' | 'failed';
  /** 当前值（live 帧；失败时保留上一次值） */
  value: T | undefined;
  /** 失败信息（failed 帧） */
  failure: unknown;
}

/** 资源帧（官方 RemoteResult 形态：成功值或失败错误） */
export type DshResourceFrame = { ok: true; value: unknown } | { ok: false; error: unknown };

/** 资源提供者（官方 ResourceProvider 消费面） */
export interface DshResourceProvider {
  /** 协议键（dsh-resource:// 的 host） */
  readonly protocol: string;
  /** 打开某地址的帧流 */
  open(address: string, context: DshResourceOpenContext): AsyncIterable<DshResourceFrame>;
}

/** `ctx.resources` 服务面（官方 Resources 消费子集） */
export interface DshResources {
  /** 注册提供者（返回注销函数） */
  register(provider: DshResourceProvider): () => void;
  /** 钉住地址（signal 中止即释放） */
  pin(address: string, signal: AbortSignal): void;
  /** 读取地址快照源 */
  source(address: string): ObservableSnapshot<DshResourceSnapshot<unknown>>;
}

/** 一条地址的运行时记录 */
interface ResourceRecord {
  /** 完整地址 */
  readonly address: string;
  /** 协议键（非资源地址为 undefined） */
  readonly protocol: string | undefined;
  /** 快照 store */
  readonly store: SnapshotStore<DshResourceSnapshot<unknown>>;
  /** 对外快照源（引用稳定） */
  readonly source: ObservableSnapshot<DshResourceSnapshot<unknown>>;
  /** 持有者计数（订阅者 + pin） */
  holders: number;
  /** 运行中的流控制器（未运行时 undefined） */
  controller: AbortController | undefined;
}

/** 空闲快照构造 */
function idleSnapshot(status: 'none' | 'loading'): DshResourceSnapshot<unknown> {
  return { status, value: undefined, failure: undefined };
}

/**
 * 解析地址的协议键（官方 protocolOf 同义）
 *
 * @param address 完整地址
 * @returns 协议键（小写）；非 dsh-resource 地址或不可解析时为 undefined
 */
export function dshProtocolOf(address: string): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(address);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== `${DSH_RESOURCE_SCHEME}:`) {
    return undefined;
  }
  return parsed.hostname === '' ? undefined : parsed.hostname.toLowerCase();
}

/** 资源注册表（官方 ResourceRegistry 等价实现） */
export class DshResourceRegistry implements DshResources {
  /** 协议 → 提供者 */
  private readonly providers = new Map<string, DshResourceProvider>();
  /** 地址 → 记录 */
  private readonly records = new Map<string, ResourceRecord>();
  /** 注册清理入口（提供者归属调用方作用域） */
  private readonly effect: (execute: () => unknown, label?: string) => () => void;

  /**
   * @param effect 作用域 effect 入口（提供者随作用域回收）
   */
  constructor(effect: (execute: () => unknown, label?: string) => () => void) {
    this.effect = effect;
  }

  register(provider: DshResourceProvider): () => void {
    const protocol = provider?.protocol;
    if (typeof protocol !== 'string' || !protocol) {
      throw new Error('resources: provider protocol is required');
    }
    if (this.providers.has(protocol)) {
      throw new Error(`resources: protocol "${protocol}" already has a provider`);
    }
    const dispose = this.effect(() => {
      this.providers.set(protocol, provider);
      for (const record of this.recordsOf(protocol)) {
        this.attach(record);
      }
      return () => {
        this.providers.delete(protocol);
        for (const record of this.recordsOf(protocol)) {
          this.detach(record);
        }
      };
    }, `resources.register(${JSON.stringify(protocol)})`);
    return () => {
      void dispose();
    };
  }

  pin(address: string, signal: AbortSignal): void {
    if (signal.aborted) {
      return;
    }
    const record = this.record(address);
    this.hold(record);
    signal.addEventListener('abort', () => {
      this.release(record);
    }, { once: true });
  }

  source(address: string): ObservableSnapshot<DshResourceSnapshot<unknown>> {
    return this.record(address).source;
  }

  /** 取或创建记录 */
  private record(address: string): ResourceRecord {
    let record = this.records.get(address);
    if (record === undefined) {
      record = this.create(address);
      this.records.set(address, record);
    }
    return record;
  }

  /** 创建记录（初始快照按提供者是否已注册取 loading/none） */
  private create(address: string): ResourceRecord {
    const protocol = dshProtocolOf(address);
    const store = createSnapshotStore<DshResourceSnapshot<unknown>>(
      idleSnapshot(this.providerOf(protocol) === undefined ? 'none' : 'loading'),
    );
    const record: ResourceRecord = {
      address,
      protocol,
      store,
      holders: 0,
      controller: undefined,
      source: {
        getSnapshot: () => store.getSnapshot(),
        subscribe: (listener) => {
          const unsubscribe = store.subscribe(listener);
          this.hold(record);
          let active = true;
          return () => {
            if (!active) {
              return;
            }
            active = false;
            unsubscribe();
            this.release(record);
          };
        },
      },
    };
    return record;
  }

  /** 取某协议提供者 */
  private providerOf(protocol: string | undefined): DshResourceProvider | undefined {
    return protocol === undefined ? undefined : this.providers.get(protocol);
  }

  /** 遍历某协议的记录 */
  private *recordsOf(protocol: string): Iterable<ResourceRecord> {
    for (const record of this.records.values()) {
      if (record.protocol === protocol) {
        yield record;
      }
    }
  }

  /** 持有：首个持有者驱动开流 */
  private hold(record: ResourceRecord): void {
    record.holders += 1;
    if (record.holders === 1) {
      this.start(record);
    }
  }

  /** 释放：归零停流并回落空闲快照 */
  private release(record: ResourceRecord): void {
    record.holders -= 1;
    if (record.holders > 0) {
      return;
    }
    this.stop(record);
    record.store.set(idleSnapshot(this.providerOf(record.protocol) === undefined ? 'none' : 'loading'));
  }

  /** 提供者到达：持有中的记录开流，空闲记录置 loading */
  private attach(record: ResourceRecord): void {
    if (record.holders > 0) {
      this.start(record);
      return;
    }
    record.store.set(idleSnapshot('loading'));
  }

  /** 提供者离开：停流并置 none */
  private detach(record: ResourceRecord): void {
    this.stop(record);
    record.store.set(idleSnapshot('none'));
  }

  /** 开流 */
  private start(record: ResourceRecord): void {
    const provider = this.providerOf(record.protocol);
    if (provider === undefined) {
      return;
    }
    const controller = new AbortController();
    record.controller = controller;
    if (record.store.getSnapshot().status !== 'loading') {
      record.store.set(idleSnapshot('loading'));
    }
    void this.consume(record, provider, controller.signal);
  }

  /** 停流 */
  private stop(record: ResourceRecord): void {
    record.controller?.abort();
    record.controller = undefined;
  }

  /** 消费提供者帧流（取消后的帧丢弃） */
  private async consume(
    record: ResourceRecord,
    provider: DshResourceProvider,
    signal: AbortSignal,
  ): Promise<void> {
    try {
      const stream = provider.open(record.address, { signal });
      for await (const frame of stream) {
        if (signal.aborted) {
          break;
        }
        record.store.set(
          frame.ok
            ? { status: 'live', value: frame.value, failure: undefined }
            : { status: 'failed', value: record.store.getSnapshot().value, failure: frame.error },
        );
      }
    } catch (error) {
      if (!signal.aborted) {
        record.store.set({
          status: 'failed',
          value: record.store.getSnapshot().value,
          failure: error,
        });
      }
    }
  }
}
