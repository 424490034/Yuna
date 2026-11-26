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
 * 缺失或为空时回退默认顺序，避免关闭压缩能力。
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
  return resolved.length > 0 ? resolved : [...DEFAULT_IDE_COMPACTION_METHOD_ORDER];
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
