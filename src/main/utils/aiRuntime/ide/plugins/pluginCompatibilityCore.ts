/**
 * pluginCompatibilityCore — 插件依赖服务与宿主服务面的兼容性判定（纯核心，无 IO）。
 *
 * 作用：插件声明 `inject` 后，只有宿主确实提供其中每个服务，插件才可能进入激活态。
 * 在添加/安装入口先做这一判定，把「装上却永远不激活」变成添加即拒绝的明确提示。
 *
 * 口径：
 *   - 客户端 UI 服务键（槽位/主题/多语言/客户端会话视图等）宿主主进程不提供，
 *     命中时标为「不适用」而不计入缺失，避免误拒客户端插件
 *   - 插件未声明 `inject`（或声明不可读）视为兼容，交由激活期诊断兜底
 *   - 判定纯同步，已提供集合由调用方注入，便于单测与安装期复用
 */
import { isClientUiServiceKey } from './cordis/cordisServiceCatalog';

/** 兼容性判定输入 */
export interface PluginCompatibilityInput {
  /** 插件声明的依赖服务键（null/undefined 表示无声明或不可读） */
  inject: readonly string[] | null | undefined;
  /** 宿主当前可提供的服务键 */
  providedServices: readonly string[];
}

/** 兼容性判定结果 */
export interface PluginCompatibilityResult {
  /** 是否可添加（无缺失服务） */
  compatible: boolean;
  /** 宿主不提供且不属于客户端 UI 的服务键（导致不兼容） */
  missingServices: string[];
  /** 客户端 UI 服务键（宿主不提供，但在本仓属「不适用」范畴） */
  clientOnlyServices: string[];
}

/** 不兼容错误码前缀（错误码后接缺失服务键，逗号分隔） */
export const INCOMPATIBLE_SERVICES_ERROR_PREFIX = 'incompatible-services:';

/**
 * 归一插件依赖声明（去空白、去重、保持声明顺序）
 *
 * @param inject 原始声明
 * @returns 归一后的服务键数组
 */
function normalizeInjectKeys(inject: readonly string[] | null | undefined): string[] {
  if (!Array.isArray(inject)) {
    return [];
  }
  const seen = new Set<string>();
  const keys: string[] = [];
  for (const item of inject) {
    if (typeof item !== 'string') {
      continue;
    }
    const key = item.trim();
    if (!key || seen.has(key)) {
      continue;
    }
    seen.add(key);
    keys.push(key);
  }
  return keys;
}

/**
 * 判定插件依赖是否被宿主服务面满足
 *
 * @param input 依赖声明与已提供集合
 * @returns 判定结果
 */
export function evaluatePluginCompatibility(
  input: PluginCompatibilityInput,
): PluginCompatibilityResult {
  const keys = normalizeInjectKeys(input.inject);
  if (keys.length === 0) {
    return { compatible: true, missingServices: [], clientOnlyServices: [] };
  }
  const provided = new Set(input.providedServices);
  const missingServices: string[] = [];
  const clientOnlyServices: string[] = [];
  for (const key of keys) {
    if (provided.has(key)) {
      continue;
    }
    if (isClientUiServiceKey(key)) {
      clientOnlyServices.push(key);
      continue;
    }
    missingServices.push(key);
  }
  return { compatible: missingServices.length === 0, missingServices, clientOnlyServices };
}

/**
 * 把缺失服务清单格式化为可读错误信息
 *
 * @param missingServices 缺失服务键
 * @returns 错误信息（含全部缺口，便于用户精确定位）
 */
export function formatIncompatibleServicesError(missingServices: readonly string[]): string {
  const detail = missingServices.join(', ');
  return `${INCOMPATIBLE_SERVICES_ERROR_PREFIX}${detail}`;
}

/**
 * 判断错误信息是否为不兼容错误，并解出缺口清单
 *
 * @param error 错误信息
 * @returns 缺口清单；非该错误时 null
 */
export function parseIncompatibleServicesError(error: string | undefined): string[] | null {
  const trimmed = (error ?? '').trim();
  if (!trimmed.startsWith(INCOMPATIBLE_SERVICES_ERROR_PREFIX)) {
    return null;
  }
  return trimmed
    .slice(INCOMPATIBLE_SERVICES_ERROR_PREFIX.length)
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}
