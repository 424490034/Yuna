/**
 * compactionMethodOrderCore — 上下文压缩方法顺序与能力过滤（纯函数，无 IO）。
 *
 * 默认顺序：remote → snapcompact → handoff → shake → soft。
 * 不可用的方法在计划阶段直接剔除，避免运行期反复探测。
 */

/** 支持的上下文压缩方法 */
export type IdeCompactionMethod =
  | 'remote'
  | 'snapcompact'
  | 'handoff'
  | 'shake'
  | 'soft';

/** 默认压缩方法顺序 */
export const DEFAULT_IDE_COMPACTION_METHOD_ORDER: readonly IdeCompactionMethod[] = [
  'remote',
  'snapcompact',
  'handoff',
  'shake',
  'soft',
];

/** 合法方法集合（用于外部配置校验） */
const COMPACTION_METHODS: Record<IdeCompactionMethod, true> = {
  remote: true,
  snapcompact: true,
  handoff: true,
  shake: true,
  soft: true,
};

/** 判断配置值是否为合法压缩方法 */
export function isIdeCompactionMethod(value: unknown): value is IdeCompactionMethod {
  return typeof value === 'string' && Object.hasOwn(COMPACTION_METHODS, value);
}

/**
 * 判断方法是否可在手动 /compact 中执行：
 * handoff/shake 属于自动维护方法，手动命令必须跳过，避免把交接文档或机械裁剪误当成摘要压缩。
 */
export function isManualIdeCompactionMethod(method: IdeCompactionMethod): boolean {
  // info /compact 面向可读摘要：优先 provider 原生总结或本地 handoff 总结，snapcompact 仅用于自动归档压缩
  return method === 'remote' || method === 'handoff' || method === 'soft';
}

/**
 * 解析压缩方法顺序：过滤非法项、去重、保持首次出现顺序。
 * 未配置（非数组）回退默认顺序；显式空数组表示禁用压缩，不再回退默认序。
 */
export function resolveIdeCompactionMethodOrder(value: unknown): IdeCompactionMethod[] {
  if (!Array.isArray(value)) {
    return [...DEFAULT_IDE_COMPACTION_METHOD_ORDER];
  }
  const resolved: IdeCompactionMethod[] = [];
  for (const item of value) {
    if (isIdeCompactionMethod(item) && !resolved.includes(item)) {
      resolved.push(item);
    }
  }
  // info 显式空/全非法 → 空序（禁用压缩），由调用方按 skipReason 处理
  return resolved;
}

/** 压缩方法可用性 */
export interface IdeCompactionMethodAvailability {
  /** provider 原生压缩是否可用 */
  remote: boolean;
  /** 归档渲染是否可用（读取方视图自适应图像线 / 文本线） */
  snapcompact: boolean;
}

/**
 * 按顺序过滤不可用方法：remote 需要 provider 能力，snapcompact 需要归档渲染可用。
 * handoff/shake/soft 始终保留，由调用方按顺序执行。
 */
export function planIdeCompactionMethods(
  order: readonly IdeCompactionMethod[],
  availability: IdeCompactionMethodAvailability,
): IdeCompactionMethod[] {
  return order.filter((method) => {
    if (method === 'remote') {
      return availability.remote;
    }
    if (method === 'snapcompact') {
      return availability.snapcompact;
    }
    return true;
  });
}

/** reader-aware 压缩方法过滤上下文 */
export interface IdeCompactionReaderContext {
  /** 是否自动维护路径（手动 /compact 原样返回，不改变 pinned 语义） */
  automatic: boolean;
  /** 当前模型是否为 retry fallback（回退模型） */
  retryFallback: boolean;
  /** 当前模型能否回放已有 native 压缩 */
  currentCanReadNative: boolean;
  /** 主模型能否回放回退模型写出的 native 压缩 */
  primaryCanReadFallbackNative: boolean;
}

/**
 * reader-aware 压缩方法过滤：
 * - 手动路径原样返回；
 * - 自动路径当前模型读不了 native 压缩时剔除 remote；
 * - 回退模型自动压缩且主模型无法读取其 native 载荷时剔除 remote（无方法则回落 soft）。
 *
 * @param order 待过滤方法顺序
 * @param context 读取方上下文
 */
export function filterIdeCompactionMethodsForReader(
  order: readonly IdeCompactionMethod[],
  context: IdeCompactionReaderContext,
): IdeCompactionMethod[] {
  if (!context.automatic) {
    return [...order];
  }
  const excludeRemote =
    !context.currentCanReadNative ||
    (context.retryFallback && !context.primaryCanReadFallbackNative);
  if (!excludeRemote) {
    return [...order];
  }
  const filtered = order.filter((method) => method !== 'remote');
  return filtered.length > 0 ? filtered : ['soft'];
}
