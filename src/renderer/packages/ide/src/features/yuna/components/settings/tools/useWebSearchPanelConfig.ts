// info 网页搜索源面板数据：查询、保存后乐观回填与保存后重查
import { useCallback, useMemo, useState } from 'react';
import {
  useWebSearchConfigQuery,
  useWebSearchConfigSave,
  type WebSearchStoreConfig,
} from '../../../apis/builtinTools';
import { notifyWebSearchConfigChanged } from '../../../hooks/useWebSearchAvailability';
import {
  buildWebSearchFields,
  buildWebSearchValues,
  mergeWebSearchStoreConfig,
} from './builtinToolsWebSearch';
import type { BuiltinConfigField } from './builtinTools.types';

// info 面板网页搜索配置状态与动作
export interface WebSearchPanelConfigResult {
  // info 当前展示配置（保存成功后乐观值优先）
  config: WebSearchStoreConfig | undefined;
  // info 配置是否已加载
  loaded: boolean;
  // info 是否已配置（任一搜索源填写了 Key）
  configured: boolean;
  // info 搜索源字段清单
  fields: BuiltinConfigField[];
  // info 组装当前值快照
  buildValues: () => Record<string, unknown>;
  // info 保存抽屉提交值（成功后回填并触发重查）
  save: (values: Record<string, unknown>) => Promise<void>;
}

/** 管理网页搜索配置查询与保存后的即时刷新 */
export function useWebSearchPanelConfig(): WebSearchPanelConfigResult {
  // info 服务端配置与重查
  const [res, refetch] = useWebSearchConfigQuery();
  // info 保存请求
  const [, saveWebSearch] = useWebSearchConfigSave();
  // info 保存成功后的乐观配置（重查完成前优先展示）
  const [optimistic, setOptimistic] = useState<WebSearchStoreConfig | null>(null);
  // info 当前展示配置
  const config = optimistic ?? res.data?.data;
  // info 已配置徽标：任一搜索源填写 Key
  const configured = useMemo(
    () => (config?.providers ?? []).some((provider) => provider.type === 'search' && Boolean(provider.apiKey)),
    [config],
  );
  // info 搜索源字段清单（预设与库中已存并集）
  const fields = useMemo(() => buildWebSearchFields(config?.providers ?? []), [config]);
  // info 当前值快照
  const buildValues = useCallback(() => buildWebSearchValues(config?.providers ?? []), [config]);

  // info 保存：成功即回填并通知全局，随后后台重查以服务端为准
  const save = useCallback(
    async (values: Record<string, unknown>): Promise<void> => {
      const next = mergeWebSearchStoreConfig(config, values);
      await saveWebSearch({ data: next });
      setOptimistic(next);
      notifyWebSearchConfigChanged();
      // info 后台重查服务端数据，成功后再以服务端为准；失败保留乐观值
      void refetch()
        .then(() => setOptimistic(null))
        .catch(() => undefined);
    },
    [config, refetch, saveWebSearch],
  );

  return { config, loaded: res.data !== undefined, configured, fields, buildValues, save };
}
