// info Browser Relay v2 单元租约：把浏览器进程建模为守护进程单元并持有引用计数
// info 守护进程不可用时明确回退旧 relay，不伪造启动成功

import type {
  DaemonOperation,
  DaemonSnapshot,
  DaemonSpec,
} from '../../services/daemon/protocolTypes';

/** 单元身份三元组 */
export interface BrowserUnitIdentity {
  /** 单元类型 */
  kind: string;
  /** 作用域 */
  scope: string;
  /** 作用域内的键 */
  key: string;
}

/** 守护进程端口：与既有线上协议一致 */
export interface BrowserUnitDaemonPort {
  /** 发起一次协议请求 */
  request(operation: DaemonOperation): Promise<unknown>;
}

/** 单元启动规格（名称由身份推导） */
export type BrowserUnitSpec = Omit<DaemonSpec, 'name'>;

/** 申请租约入参 */
export interface AcquireBrowserUnitInput {
  /** 单元身份 */
  identity: BrowserUnitIdentity;
  /** 启动规格 */
  spec: BrowserUnitSpec;
  /** 来源归属 */
  owner?: string;
}

/** 单元租约 */
export interface BrowserUnitLease {
  /** 守护进程服务名 */
  readonly serviceName: string;
  /** 取得租约时的运行快照 */
  readonly snapshot: DaemonSnapshot;
  /** 是否采用已有存活单元（未重新启动） */
  readonly adopted: boolean;
  /** 释放租约，幂等且不抛错 */
  release(): Promise<void>;
}

/** 单元租约管理器 */
export interface BrowserUnitLeaseManager {
  /** 申请租约 */
  acquire(input: AcquireBrowserUnitInput): Promise<BrowserUnitLease>;
  /** 查询单元快照 */
  describe(identity: BrowserUnitIdentity): Promise<DaemonSnapshot | undefined>;
  /** 当前持有中的单元数 */
  size(): number;
  /** 释放全部租约 */
  releaseAll(): Promise<void>;
}

/** relay 后端模式 */
export type RelayUnitMode = 'daemon-unit' | 'legacy-relay' | 'unavailable';

/** relay 后端决策 */
export interface RelayUnitModeDecision {
  /** 选中的模式 */
  mode: RelayUnitMode;
  /** 决策原因 */
  reason: string;
}

/** 读取对象字段 */
function readRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

/** 清洗服务名片段 */
function sanitizeNamePart(value: string): string {
  const cleaned = value
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned.length > 0 ? cleaned : 'unit';
}

/** 计算稳定的短哈希 */
function hashKey(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/** 由身份推导守护进程服务名 */
export function unitServiceName(identity: BrowserUnitIdentity): string {
  const kind = sanitizeNamePart(identity.kind).slice(0, 16);
  const suffix = hashKey(`${identity.scope}\u0000${identity.key}`);
  return `browser-${kind}-${suffix}`.slice(0, 48);
}

/** 判断单元是否仍有进程 */
export function isLiveUnit(snapshot: DaemonSnapshot | undefined): boolean {
  return snapshot !== undefined && snapshot.state !== 'exited' && snapshot.state !== 'failed';
}

/** 从响应中解析运行快照 */
function readDaemonSnapshot(value: unknown): DaemonSnapshot | undefined {
  const record = readRecord(value);
  const daemon = readRecord(record?.daemon);
  if (!daemon) {
    return undefined;
  }
  if (
    typeof daemon.name !== 'string' ||
    typeof daemon.id !== 'string' ||
    typeof daemon.state !== 'string'
  ) {
    return undefined;
  }
  return daemon as unknown as DaemonSnapshot;
}

/** 查询单元快照，失败时返回 undefined */
export async function describeUnit(
  port: BrowserUnitDaemonPort,
  identity: BrowserUnitIdentity,
): Promise<DaemonSnapshot | undefined> {
  try {
    return readDaemonSnapshot(await port.request({ op: 'describe', name: unitServiceName(identity) }));
  } catch {
    return undefined;
  }
}

/** 选择 relay 后端：守护进程不可用时回退旧 relay */
export function resolveRelayUnitMode(input: {
  daemonAvailable: boolean;
  legacyRelayAvailable: boolean;
}): RelayUnitModeDecision {
  if (input.daemonAvailable) {
    return { mode: 'daemon-unit', reason: 'daemon-ready' };
  }
  if (input.legacyRelayAvailable) {
    return { mode: 'legacy-relay', reason: 'daemon-missing' };
  }
  return { mode: 'unavailable', reason: 'no-relay' };
}

/** 创建一个浏览器单元租约管理器 */
export function createBrowserUnitLeaseManager(
  port: BrowserUnitDaemonPort,
): BrowserUnitLeaseManager {
  /** 单元引用记录：引用数与是否由本管理器启动 */
  const entries = new Map<string, { count: number; started: boolean }>();

  /** 归还一次引用，最后一个引用释放时交还空闲策略 */
  const releaseReference = async (name: string): Promise<void> => {
    const entry = entries.get(name);
    if (!entry) {
      return;
    }
    entry.count -= 1;
    if (entry.count > 0) {
      return;
    }
    entries.delete(name);
    if (!entry.started) {
      return;
    }
    try {
      await port.request({ op: 'mode', name, mode: 'session' });
    } catch {
      // 交还失败不影响租约释放：单元仍由守护进程的空闲探测回收
    }
  };

  /** 申请或加入一个单元 */
  const acquire = async (input: AcquireBrowserUnitInput): Promise<BrowserUnitLease> => {
    const name = unitServiceName(input.identity);
    const existing = await describeUnit(port, input.identity);
    let snapshot: DaemonSnapshot;
    let started = false;
    if (existing && isLiveUnit(existing)) {
      snapshot = existing;
    } else {
      const result = readDaemonSnapshot(
        await port.request({
          op: 'start',
          spec: { ...input.spec, name },
          replace: true,
          awaitReady: false,
          ...(input.owner ? { owner: input.owner } : {}),
        }),
      );
      if (!result) {
        throw new Error(`daemon did not return a unit snapshot for ${name}`);
      }
      snapshot = result;
      started = true;
    }
    const entry = entries.get(name);
    if (entry) {
      entry.count += 1;
    } else {
      entries.set(name, { count: 1, started });
    }
    let released = false;
    return {
      serviceName: name,
      snapshot,
      adopted: !started,
      release: async () => {
        if (released) {
          return;
        }
        released = true;
        await releaseReference(name);
      },
    };
  };

  return {
    acquire,
    describe: (identity) => describeUnit(port, identity),
    size: () => entries.size,
    releaseAll: async () => {
      for (const name of [...entries.keys()]) {
        const entry = entries.get(name);
        if (!entry) {
          continue;
        }
        entries.delete(name);
        if (entry.started) {
          try {
            await port.request({ op: 'mode', name, mode: 'session' });
          } catch {
            // 全量释放同样不因单个单元失败而中断
          }
        }
      }
    },
  };
}
