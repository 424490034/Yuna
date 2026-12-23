/**
 * 按模型保存多套命名启动参数档位（本地持久化）。
 */
import type { LoadPresetFormState } from './loadPresetTypes';

// 一条启动参数档位
export interface LoadProfile {
  // 唯一标识
  id: string;
  // 档位名称
  name: string;
  // 保存时间
  updatedAt: number;
  // 表单参数快照
  values: Partial<LoadPresetFormState>;
}

// 单模型档位数量上限
export const MAX_LOAD_PROFILES = 16;

// 存储键
const STORAGE_KEY = 'local-llm-load-profiles-v1';

// 存储接口（可注入以便测试）
export interface KeyValueStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

// 默认浏览器存储
function defaultStorage(): KeyValueStorage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

// 校验解析后的结构是否合法
function parseAll(raw: string | null): Record<string, LoadProfile[]> {
  if (!raw) {
    return {};
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const out: Record<string, LoadProfile[]> = {};
    for (const [modelId, list] of Object.entries(parsed as Record<string, unknown>)) {
      if (!Array.isArray(list)) {
        continue;
      }
      out[modelId] = list.filter(
        (item): item is LoadProfile =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as LoadProfile).id === 'string' &&
          typeof (item as LoadProfile).name === 'string' &&
          typeof (item as LoadProfile).values === 'object' &&
          (item as LoadProfile).values !== null,
      );
    }
    return out;
  } catch {
    return {};
  }
}

// 读取某模型的档位列表
export function readLoadProfiles(modelId: string, storage = defaultStorage()): LoadProfile[] {
  if (!storage) {
    return [];
  }
  try {
    return parseAll(storage.getItem(STORAGE_KEY))[modelId] ?? [];
  } catch {
    return [];
  }
}

// 保存新档位（同名覆盖更新），返回最新列表；超限抛错
export function saveLoadProfile(
  modelId: string,
  name: string,
  values: Partial<LoadPresetFormState>,
  storage = defaultStorage(),
  now = Date.now(),
): LoadProfile[] {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error('profile_name_empty');
  }
  const all = parseAll(storage?.getItem(STORAGE_KEY) ?? null);
  const current = all[modelId] ?? [];
  const existing = current.find((item) => item.name === trimmed);
  if (!existing && current.length >= MAX_LOAD_PROFILES) {
    throw new Error('profile_limit_exceeded');
  }
  const nextItem: LoadProfile = existing
    ? { ...existing, values: { ...values }, updatedAt: now }
    : {
        id: `prof-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        name: trimmed,
        values: { ...values },
        updatedAt: now,
      };
  const nextList = existing
    ? current.map((item) => (item.id === existing.id ? nextItem : item))
    : [nextItem, ...current];
  storage?.setItem(STORAGE_KEY, JSON.stringify({ ...all, [modelId]: nextList }));
  return nextList;
}

// 删除指定档位
export function deleteLoadProfile(
  modelId: string,
  profileId: string,
  storage = defaultStorage(),
): LoadProfile[] {
  const all = parseAll(storage?.getItem(STORAGE_KEY) ?? null);
  const nextList = (all[modelId] ?? []).filter((item) => item.id !== profileId);
  storage?.setItem(STORAGE_KEY, JSON.stringify({ ...all, [modelId]: nextList }));
  return nextList;
}
