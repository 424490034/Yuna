/**
 * pluginPreflightCore — 插件启用前的环境前置检查（纯核心，无 IO）。
 *
 * 作用：插件可能依赖外部命令、可执行文件或宿主未提供的服务。
 * 启用前逐项检查，把「装了却没反应」变成可读的失败原因。
 *
 * 口径：
 *   - 检查项分 blocking（阻断启用）与 warning（仅提示）两级
 *   - 检查结果不携带命令输出，避免把敏感信息带到界面
 *   - 判定函数纯同步：真实探测由调用方注入，便于单测与替换
 */

/** 前置检查类型 */
export type PluginPreflightCheckKind = 'command' | 'executable' | 'service';

/** 严重级别 */
export type PluginPreflightSeverity = 'blocking' | 'warning';

/** 单条前置检查声明（插件清单 preflight 段） */
export interface PluginPreflightCheckSpec {
  /** 检查类型 */
  kind: PluginPreflightCheckKind;
  /** 目标（命令名 / 可执行文件名 / 服务键） */
  target: string;
  /** 严重级别（缺省 blocking） */
  severity?: PluginPreflightSeverity;
  /** 给用户看的说明（缺省由类型生成） */
  message?: string;
}

/** 单条检查结果 */
export interface PluginPreflightCheckResult {
  /** 检查类型 */
  kind: PluginPreflightCheckKind;
  /** 目标 */
  target: string;
  /** 严重级别 */
  severity: PluginPreflightSeverity;
  /** 是否通过 */
  ok: boolean;
  /** 是否属宿主不适用范畴（客户端 UI 能力等，不计为缺失） */
  notApplicable?: boolean;
  /** 失败说明（通过时缺省） */
  message?: string;
}

/** 汇总结果 */
export interface PluginPreflightReport {
  /** 是否有阻断级失败 */
  blocked: boolean;
  /** 逐项结果 */
  results: PluginPreflightCheckResult[];
  /** 阻断级失败摘要（给用户看，可直接展示） */
  blockingReasons: string[];
  /** 不适用项摘要（宿主不提供但属客户端范畴，不计为缺失） */
  notApplicableReasons: string[];
}

/** 探测器集合（调用方注入真实实现） */
export interface PluginPreflightDetectors {
  /**
   * 判定命令是否存在
   *
   * @param command 命令名
   * @returns 是否存在
   */
  hasCommand(command: string): boolean;
  /**
   * 判定可执行文件是否存在
   *
   * @param executable 可执行文件名或绝对路径
   * @returns 是否存在
   */
  hasExecutable(executable: string): boolean;
  /**
   * 判定宿主是否提供该服务
   *
   * @param service 服务键
   * @returns 是否提供
   */
  hasService(service: string): boolean;
  /**
   * 判定服务键是否属客户端 UI 范畴（宿主不提供但按不适用处理）
   *
   * @param service 服务键
   * @returns 是否客户端 UI 键
   */
  isClientOnlyService?(service: string): boolean;
}

/** 各类型缺省失败说明 */
const DEFAULT_FAILURE_MESSAGES: Record<PluginPreflightCheckKind, (target: string) => string> = {
  command: (target) => `缺少必需的命令：${target}`,
  executable: (target) => `缺少必需的可执行文件：${target}`,
  service: (target) => `IDE 未提供该插件所需的服务：${target}`,
};

/** 客户端能力缺省说明（宿主进程不提供，属不适用而非缺失） */
const CLIENT_NOT_APPLICABLE_MESSAGE = (target: string): string =>
  `该插件依赖客户端界面能力：${target}（宿主进程不提供，按不适用处理）`;

/**
 * 归一检查声明（过滤空目标，补缺省严重级别）
 *
 * @param specs 原始声明
 * @returns 归一后的检查项
 */
export function normalizePreflightSpecs(
  specs: readonly PluginPreflightCheckSpec[],
): PluginPreflightCheckSpec[] {
  const out: PluginPreflightCheckSpec[] = [];
  for (const spec of specs) {
    if (!spec || typeof spec !== 'object') {
      continue;
    }
    const target = typeof spec.target === 'string' ? spec.target.trim() : '';
    if (!target) {
      continue;
    }
    const kind: PluginPreflightCheckKind =
      spec.kind === 'command' || spec.kind === 'executable' || spec.kind === 'service'
        ? spec.kind
        : 'command';
    out.push({
      kind,
      target,
      severity: spec.severity === 'warning' ? 'warning' : 'blocking',
      ...(spec.message ? { message: spec.message } : {}),
    });
  }
  return out;
}

/**
 * 执行前置检查
 *
 * @param specs 检查声明
 * @param detectors 探测器集合
 * @returns 汇总报告
 */
export function runPluginPreflight(
  specs: readonly PluginPreflightCheckSpec[],
  detectors: PluginPreflightDetectors,
): PluginPreflightReport {
  const results: PluginPreflightCheckResult[] = [];
  const blockingReasons: string[] = [];
  const notApplicableReasons: string[] = [];
  for (const spec of normalizePreflightSpecs(specs)) {
    let ok = false;
    try {
      if (spec.kind === 'command') {
        ok = detectors.hasCommand(spec.target);
      } else if (spec.kind === 'executable') {
        ok = detectors.hasExecutable(spec.target);
      } else {
        ok = detectors.hasService(spec.target);
      }
    } catch {
      // info 探测异常按未通过处理（异常信息不外泄）
      ok = false;
    }
    const severity = spec.severity ?? 'blocking';
    // info 客户端 UI 能力：宿主进程不提供但属客户端插件范畴，标为不适用且不计入阻断
    const notApplicable =
      !ok && spec.kind === 'service' && Boolean(detectors.isClientOnlyService?.(spec.target));
    const result: PluginPreflightCheckResult = {
      kind: spec.kind,
      target: spec.target,
      severity,
      ok,
      ...(notApplicable ? { notApplicable: true } : {}),
    };
    if (!ok) {
      if (notApplicable) {
        result.message = spec.message ?? CLIENT_NOT_APPLICABLE_MESSAGE(spec.target);
        notApplicableReasons.push(result.message);
      } else {
        result.message = spec.message ?? DEFAULT_FAILURE_MESSAGES[spec.kind](spec.target);
        if (severity === 'blocking') {
          blockingReasons.push(result.message);
        }
      }
    }
    results.push(result);
  }
  return {
    blocked: blockingReasons.length > 0,
    results,
    blockingReasons,
    notApplicableReasons,
  };
}

/**
 * 从插件清单的 preflight 段解析检查声明（宽松：非法条目跳过）
 *
 * @param raw 原始 preflight 字段
 * @returns 检查声明数组
 */
export function parsePreflightSpecs(raw: unknown): PluginPreflightCheckSpec[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const specs: PluginPreflightCheckSpec[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      continue;
    }
    const record = item as Record<string, unknown>;
    const kind = typeof record.kind === 'string' ? record.kind : '';
    const target = typeof record.target === 'string' ? record.target : '';
    if (!target.trim()) {
      continue;
    }
    if (kind !== 'command' && kind !== 'executable' && kind !== 'service') {
      continue;
    }
    specs.push({
      kind,
      target: target.trim(),
      ...(record.severity === 'warning' ? { severity: 'warning' as const } : {}),
      ...(typeof record.message === 'string' && record.message.trim()
        ? { message: record.message.trim() }
        : {}),
    });
  }
  return specs;
}
