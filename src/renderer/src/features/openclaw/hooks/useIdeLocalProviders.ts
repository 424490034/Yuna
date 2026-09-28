/**
 * useIdeLocalProviders Hook
 *
 * 从 Yuna IDE 设置快照读取本地提供商与模型条目（含 OAuth 提供商），
 * 路由不可达 / 后端未就绪时静默降级为空列表，不影响 OpenClaw 账户模型列表。
 */
import { useCallback, useEffect, useState } from 'react';
import {
  useIdeSettingsRpcGet,
  type IdeLocalModelEntry,
  type IdeLocalProvider,
  type IdeSettingsRpcResponse,
} from '../apis/ideLocalProviders';

/** useIdeLocalProviders 返回值 */
export interface UseIdeLocalProvidersResult {
  /** 本地提供商列表（脱敏） */
  providers: IdeLocalProvider[];
  /** 本地模型条目列表 */
  entries: IdeLocalModelEntry[];
  /** 是否加载中 */
  loading: boolean;
  /** 手动刷新 */
  refresh: () => Promise<void>;
}

/** 从快照宽松提取提供商数组（校验 shape 并剔除密钥字段） */
function extractProviders(raw: unknown): IdeLocalProvider[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const result: IdeLocalProvider[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const provider = item as { id?: unknown; displayName?: unknown; paradigm?: unknown };
    const id = typeof provider.id === 'string' ? provider.id.trim() : '';
    if (!id) {
      continue;
    }
    result.push({
      id,
      displayName:
        typeof provider.displayName === 'string' && provider.displayName.trim()
          ? provider.displayName
          : id,
      paradigm:
        typeof provider.paradigm === 'string' && provider.paradigm
          ? provider.paradigm
          : 'openai-compatible',
    });
  }
  return result;
}

/** 从快照宽松提取模型条目数组（无归属提供商或无请求名的条目跳过） */
function extractEntries(raw: unknown): IdeLocalModelEntry[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const result: IdeLocalModelEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const entry = item as {
      id?: unknown;
      providerId?: unknown;
      displayName?: unknown;
      requestName?: unknown;
      supportsVision?: unknown;
    };
    const id = typeof entry.id === 'string' ? entry.id.trim() : '';
    const providerId = typeof entry.providerId === 'string' ? entry.providerId.trim() : '';
    const requestName = typeof entry.requestName === 'string' ? entry.requestName.trim() : '';
    if (!id || !providerId || !requestName) {
      continue;
    }
    result.push({
      id,
      providerId,
      displayName:
        typeof entry.displayName === 'string' && entry.displayName.trim()
          ? entry.displayName
          : requestName,
      requestName,
      ...(entry.supportsVision === true ? { supportsVision: true } : {}),
    });
  }
  return result;
}

/** 从快照响应中提取本地提供商与模型条目（无效响应返回空） */
function extractFromSnapshot(payload: IdeSettingsRpcResponse | undefined): {
  providers: IdeLocalProvider[];
  entries: IdeLocalModelEntry[];
} {
  if (!payload?.ok || !payload.settings?.models) {
    return { providers: [], entries: [] };
  }
  return {
    providers: extractProviders(payload.settings.models.providers),
    entries: extractEntries(payload.settings.models.entries),
  };
}

/** Yuna IDE 本地提供商/模型读取 Hook */
export function useIdeLocalProviders(): UseIdeLocalProvidersResult {
  const [providers, setProviders] = useState<IdeLocalProvider[]>([]);
  const [entries, setEntries] = useState<IdeLocalModelEntry[]>([]);
  const [result, fetchSettings] = useIdeSettingsRpcGet();

  /** 刷新本地提供商与模型条目（路由不可达时降级为空） */
  const refresh = useCallback(async () => {
    try {
      const response = await fetchSettings({ data: { action: 'get' } });
      const { providers: nextProviders, entries: nextEntries } = extractFromSnapshot(
        response?.data,
      );
      setProviders(nextProviders);
      setEntries(nextEntries);
    } catch {
      // info 路由不可达 / 后端未就绪：静默降级为空列表，不打断 OpenClaw 模型列表
      setProviders([]);
      setEntries([]);
    }
  }, [fetchSettings]);

  /** 挂载后加载一次 */
  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { providers, entries, loading: result.loading, refresh };
}
