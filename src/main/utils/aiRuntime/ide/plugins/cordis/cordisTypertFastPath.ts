/**
 * cordisTypertFastPath — 直接消费官方 Typert 反射与 Remote 标记。
 *
 * 宿主渲染 RPC 与流 IPC 过去只按方法名字符串反射服务。官方 Remote 可以把
 * 实现成员导出为不同端点名；这里复用已挂载 typert 注册表的包模型建立
 * namespace 索引，并从协议标记解析真实实现成员，避免为每次调用重复扫描。
 */
import { remoteMethods } from '@deepseek-ai/dsh-typert-protocol';

/** 已挂载 typert 注册表的最小读取面。 */
interface MountedTypertRegistry {
  list(filter?: { face?: 'host' | 'client' }): unknown[];
  /** 本地 Host 端点严格描述符注册表（官方 Gateway 的权威解析源）。 */
  local?: {
    get(endpoint: string): unknown;
  };
  listPackages(filter?: { face?: 'host' | 'client' }): Array<{
    model?: {
      services?: Array<{
        key?: unknown;
        members?: Array<{ name?: unknown }>;
      }>;
    };
  }>;
}

/** 服务方法解析结果。 */
export interface ResolvedDshRemoteMethod {
  /** 可直接绑定到服务实例的方法。 */
  fn: (...args: unknown[]) => unknown;
  /** 真实实现成员名。 */
  implementation: string;
  /** 线上导出的端点名。 */
  exportName: string;
  /** 是否声明为流端点。 */
  stream: boolean;
  /** 是否命中已挂载 Typert 反射模型。 */
  reflected: boolean;
  /** 实际所属 Host 服务实例（官方描述符声明的 service 键解析结果）。 */
  service?: object;
  /** 实际所属 Host 服务键。 */
  serviceKey?: string;
  /** 是否声明了取消信号入参；undefined 表示非 Typert 描述符的旧兼容路径。 */
  cancellation?: boolean;
}

/** 官方 Typert 本地 Host 端点描述符消费子集。 */
interface TypertLocalDescriptor {
  /** 所属 Host 服务键。 */
  service?: unknown;
  /** 端点的实现成员名（导出名与实现名不同时给出）。 */
  implementation?: unknown;
  /** stream / 缺省 unary。 */
  mode?: unknown;
  /** 取消信号声明；存在即表示实现方法末尾接收 signal。 */
  cancellation?: unknown;
}

/** namespace → 反射成员集合缓存。 */
interface NamespaceReflectionIndex {
  /** 构建时 typert 注册表版本。 */
  generation: number;
  /** namespace 到成员名集合。 */
  namespaces: Map<string, Set<string>>;
}

/** 每次注册变动递增，使按注册表实例建立的索引失效。 */
let typertGeneration = 0;

/** typert 注册表实例到反射索引的弱引用缓存。 */
const reflectionCache = new WeakMap<object, NamespaceReflectionIndex>();

/** 注册表发生变化后使宿主快路径索引失效。 */
export function invalidateDshTypertFastPath(): void {
  typertGeneration += 1;
}

/** 从根 Context 读取挂载中的官方 typert 服务。 */
function readRegistry(ctx: unknown): MountedTypertRegistry | undefined {
  if (!ctx || typeof ctx !== 'object') return undefined;
  const record = ctx as Record<string, unknown>;
  const direct = record.typert;
  if (direct && typeof direct === 'object') return direct as MountedTypertRegistry;
  const get = record.get;
  if (typeof get === 'function') {
    const value = get.call(ctx, 'typert');
    return value && typeof value === 'object' ? value as MountedTypertRegistry : undefined;
  }
  return undefined;
}

/**
 * 读取官方 Typert 注册表中的本地 Host 端点描述符。
 *
 * @param ctx Cordis 根上下文
 * @param endpoint `<namespace>/<method>`
 * @returns 描述符；未注册为 undefined
 */
function readLocalDescriptor(ctx: unknown, endpoint: string): TypertLocalDescriptor | undefined {
  const local = readRegistry(ctx)?.local;
  if (!local || typeof local.get !== 'function') return undefined;
  try {
    const descriptor = local.get(endpoint);
    return descriptor && typeof descriptor === 'object' ? descriptor as TypertLocalDescriptor : undefined;
  } catch {
    return undefined;
  }
}

/**
 * 按服务键读取当前挂载的 Host 服务。
 *
 * @param ctx Cordis 根上下文
 * @param key 服务键
 * @returns 服务实例；缺失为 undefined
 */
function readContextService(ctx: unknown, key: string): unknown {
  if (!ctx || typeof ctx !== 'object') return undefined;
  const record = ctx as Record<string, unknown>;
  const get = record.get;
  if (typeof get === 'function') {
    try {
      const value = get.call(ctx, key);
      if (value !== undefined) return value;
    } catch {
      // info 服务未注册按缺失处理，回落直接属性读取
    }
  }
  return record[key];
}

/** 建立 namespace 索引，直接读取官方包反射模型，不构造第二份 schema。 */
function getReflectionIndex(ctx: unknown): NamespaceReflectionIndex | undefined {
  const registry = readRegistry(ctx);
  if (!registry || typeof registry.listPackages !== 'function') return undefined;
  const cached = reflectionCache.get(registry);
  if (cached?.generation === typertGeneration) return cached;
  const namespaces = new Map<string, Set<string>>();
  try {
    for (const record of registry.listPackages({ face: 'host' })) {
      for (const service of record.model?.services ?? []) {
        if (typeof service.key !== 'string' || !service.key) continue;
        let names = namespaces.get(service.key);
        if (!names) {
          names = new Set<string>();
          namespaces.set(service.key, names);
        }
        for (const member of service.members ?? []) {
          if (typeof member.name === 'string' && member.name) names.add(member.name);
        }
      }
    }
  } catch {
    return undefined;
  }
  const index: NamespaceReflectionIndex = { generation: typertGeneration, namespaces };
  reflectionCache.set(registry, index);
  return index;
}

/** 读取挂载 Typert 反射与已物化 schema 的数量，供运行时诊断直接消费。 */
export function readDshTypertDiagnostics(ctx: unknown): {
  available: boolean;
  hostPackages: number;
  schemas: number;
  namespaces: number;
} {
  const registry = readRegistry(ctx);
  if (!registry) return { available: false, hostPackages: 0, schemas: 0, namespaces: 0 };
  let hostPackages = 0;
  let schemas = 0;
  try {
    hostPackages = typeof registry.listPackages === 'function'
      ? registry.listPackages({ face: 'host' }).length
      : 0;
    schemas = typeof registry.list === 'function' ? registry.list().length : 0;
  } catch {
    // info 诊断读取失败返回零值，不影响主 RPC
  }
  const index = getReflectionIndex(ctx);
  return {
    available: true,
    hostPackages,
    schemas,
    namespaces: index?.namespaces.size ?? 0,
  };
}

/** 从官方 Remote 装饰器标记解析真实实现与导出名。 */
function readRemoteMarker(
  service: object,
  method: string,
): { implementation: string; exportName: string; stream: boolean } | undefined {
  try {
    const marker = remoteMethods(service).find((candidate) => (candidate.exportName ?? candidate.method) === method);
    if (!marker) return undefined;
    return {
      implementation: marker.method,
      exportName: marker.exportName ?? marker.method,
      stream: marker.mode === 'stream',
    };
  } catch {
    return undefined;
  }
}

/**
 * 解析远程调用目标：官方装饰器标记优先，宿主旧服务按同名成员兼容回落。
 * Typert 包模型只用于确认命中与诊断，不重新生成 Zod schema。
 */
export function resolveDshRemoteMethod(
  ctx: unknown,
  service: unknown,
  namespace: string,
  method: string,
): ResolvedDshRemoteMethod | undefined {
  const endpoint = `${namespace}/${method}`;
  const descriptor = readLocalDescriptor(ctx, endpoint);
  if (descriptor && typeof descriptor.service === 'string' && descriptor.service) {
    // info 官方描述符：namespace 与 Host 服务键不总相同（session → sessionController、
    //      workspace → workspaceController），必须按描述符的 service 解析实际所属服务
    const owner = readContextService(ctx, descriptor.service);
    if (!owner || (typeof owner !== 'object' && typeof owner !== 'function')) return undefined;
    const implementation =
      typeof descriptor.implementation === 'string' && descriptor.implementation
        ? descriptor.implementation
        : method;
    const candidate = (owner as Record<string, unknown>)[implementation];
    if (typeof candidate !== 'function') return undefined;
    return {
      fn: (candidate as (...args: unknown[]) => unknown).bind(owner),
      implementation,
      exportName: method,
      stream: descriptor.mode === 'stream',
      reflected: true,
      service: owner as object,
      serviceKey: descriptor.service,
      cancellation: descriptor.cancellation !== undefined && descriptor.cancellation !== null,
    };
  }
  if (!service || (typeof service !== 'object' && typeof service !== 'function')) return undefined;
  const reflection = getReflectionIndex(ctx)?.namespaces.get(namespace);
  const reflected = reflection?.has(method) === true;
  const marker = readRemoteMarker(service as object, method);
  const implementation = marker?.implementation ?? method;
  const candidate = (service as Record<string, unknown>)[implementation];
  if (typeof candidate !== 'function') return undefined;
  return {
    fn: (candidate as (...args: unknown[]) => unknown).bind(service),
    implementation,
    exportName: marker?.exportName ?? method,
    stream: marker?.stream === true,
    reflected,
    service: service as object,
  };
}
