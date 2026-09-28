// info 用户配置的上下文窗口覆盖读取器
// info 用户在 IDE 设置中为模型填写的「上下文窗口（输入 token）」持久化于 IDE 设置 store；
// info agent session（DSH）路径此前仅依赖模式规则推断窗口，对中转自定义模型不可信，
// info 本模块按与渲染层计量条一致的键（条目 id 精确等于模型引用或模型名）读取用户显式配置，
// info 用户值优先级高于模式规则推断

import { StoreStorageKey } from '../../../consts';
import { getIdeYunaSettingsStore } from '../ide/chat/ideYunaSettingsStore';
import { aiLogger } from '../../logger';

// info IDE 设置快照中模型条目的最小形状（仅本模块关心的字段）
interface SettingsModelEntryShape {
  // info 条目 id（渲染层模型列表标识，openclaw 目录桥接条目为 uuid）
  id?: unknown;
  // info 条目请求名（形如 "provider/model" 或纯模型名；主进程 modelRef 的 provider 段由账户 id 派生，两者可能不一致）
  requestName?: unknown;
  // info 用户配置的上下文窗口（未配置时缺省）
  contextWindowTokens?: unknown;
}

// info 判断条目请求名是否精确命中（全串等于 modelRef 或 modelId，不含尾段回退）
function requestNameExactMatches(
  entry: SettingsModelEntryShape,
  modelRef: string,
  modelId: string,
): boolean {
  const requestName =
    typeof entry.requestName === 'string' ? entry.requestName.trim() : '';
  return requestName === modelRef || requestName === modelId;
}

// info 判断条目请求名是否命中（全串等于 modelRef/modelId，或 "/"" 尾段等于纯模型名）
function requestNameMatches(
  entry: SettingsModelEntryShape,
  modelRef: string,
  modelId: string,
): boolean {
  const requestName =
    typeof entry.requestName === 'string' ? entry.requestName.trim() : '';
  if (requestName.length === 0) return false;
  if (requestName === modelRef || requestName === modelId) return true;
  const idx = requestName.lastIndexOf('/');
  return idx >= 0 && requestName.slice(idx + 1) === modelId;
}

// info 判断条目窗口值是否有效（正数有限值）
function hasValidWindowValue(entry: SettingsModelEntryShape): boolean {
  const value = entry.contextWindowTokens;
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

// info 读取用户配置的上下文窗口（匹配键：条目 id 或 requestName 命中 modelRef/modelId）
// info 同名模型存在多个条目时优先取「已配置窗口」的条目，精确键（id/requestName 全串）优先于尾段匹配
// info 未配置或非法值返回 undefined（由调用方回退模式规则推断）
export function resolveUserContextWindowOverride(
  modelRef: string,
  modelId: string,
): number | undefined {
  try {
    const snapshot = getIdeYunaSettingsStore().get(
      StoreStorageKey.IdeYunaSettingsStore,
    ) as { models?: { entries?: SettingsModelEntryShape[] } } | undefined;
    const entries = snapshot?.models?.entries;
    if (!Array.isArray(entries)) return undefined;
    const candidates = new Set(
      [modelRef, modelId].filter((key) => key.length > 0),
    );
    // info 匹配等级：1=id/requestName 全串精确 且 已配置窗口；2=requestName 尾段命中 且 已配置窗口
    const exactMatched = entries.find(
      (entry) =>
        hasValidWindowValue(entry) &&
        ((typeof entry?.id === 'string' && candidates.has(entry.id)) ||
          requestNameExactMatches(entry, modelRef, modelId)),
    );
    const matched =
      exactMatched ??
      entries.find(
        (entry) =>
          hasValidWindowValue(entry) &&
          requestNameMatches(entry, modelRef, modelId),
      );
    const value = matched?.contextWindowTokens;
    const resolved =
      typeof value === 'number' && Number.isFinite(value) && value > 0
        ? Math.floor(value)
        : undefined;
    // info 覆盖命中观测（排障：用户窗口未生效时的唯一日志标记）
    aiLogger.info(
      `[ctxWinOverride] modelRef=${modelRef}, modelId=${modelId}, entries=${entries.length}, matched=${matched ? (matched.id ?? 'unknown') : 'none'}, resolved=${resolved ?? 'fallback'}`,
    );
    return resolved;
  } catch {
    // info 设置 store 不可用时回退模式规则（fail-open 到既有推断链）
    return undefined;
  }
}

// info 构造用户窗口覆盖能力段（未配置时返回空对象不覆盖模式规则值）
export function overrideContextWindowCaps(
  modelRef: string,
  modelId: string,
): { contextWindow: number } | Record<string, never> {
  const window = resolveUserContextWindowOverride(modelRef, modelId);
  return window !== undefined ? { contextWindow: window } : {};
}
