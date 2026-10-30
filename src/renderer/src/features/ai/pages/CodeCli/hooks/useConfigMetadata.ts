// info 编码 CLI 配置元信息 hook：供应商过滤 + 模型过滤 + 展示元数据解析
// info 模型列表由 useYunaCodeCliSource 提供（yuna settings 平台桥），本 hook 不直接取数
import { useCallback, useMemo } from 'react';
import type { ProviderAccount } from '../../../../openclaw/lib/providers';
import type { CliProviderConfig } from '../../../../../../../shared/types/codeCli';
import { CLI_API_GATEWAY_PROVIDER_ID } from '../../../../../../../shared/types/codeCli';
import { CLI_TOOL_PROVIDER_MAP } from '../constants/cliTools';
import type { CodeCliModelMeta } from '../utils/yunaModelSource';

// info 非对话模型类型，不作为 CLI 备选模型
const NON_CHAT_MODEL_TYPES = new Set([
  'embedding',
  'rerank',
  't2i',
  'image',
  'audio',
  'video',
]);

// info OAuth 登录账户（device/browser）无法注入 API Key，CLI 列表排除（own-login 除外）
const isOAuthAccount = (p: ProviderAccount): boolean =>
  p.authMode === 'oauth_device' || p.authMode === 'oauth_browser';

/** 编码 CLI 配置元信息 hook */
export function useConfigMetadata(selectedCliTool: string, models: CodeCliModelMeta[]) {
  // info 按模型 id 建立展示名称索引
  const modelById = useMemo(
    () => new Map(models.map((model) => [model.id, model])),
    [models],
  );

  // info 过滤当前 CLI 工具支持的供应商（协议匹配 + enabled + 排除 OAuth 登录账户）
  const filterProviders = useCallback(
    (candidate: ProviderAccount[]): ProviderAccount[] => {
      const filterFn = CLI_TOOL_PROVIDER_MAP[selectedCliTool];
      return filterFn
        ? filterFn(candidate).filter((p) => p.enabled && !isOAuthAccount(p))
        : [];
    },
    [selectedCliTool],
  );

  // info 生成按供应商过滤模型的函数；网关虚拟条目可跨供应商选模型
  const makeModelFilter = useCallback(
    (providerId: string) => (model: CodeCliModelMeta) => {
      if (model.type && NON_CHAT_MODEL_TYPES.has(model.type)) return false;
      if (providerId === CLI_API_GATEWAY_PROVIDER_ID) return true;
      return model.providerId === providerId;
    },
    [],
  );

  // info 解析供应商/模型展示名称
  const resolveProviderMeta = useCallback(
    (provider: ProviderAccount, providerConfig?: CliProviderConfig) => {
      const modelId = providerConfig?.modelId;
      let modelName: string | undefined;
      if (modelId) {
        const model = modelById.get(modelId);
        modelName = model?.name ?? modelId;
      }
      return {
        providerName: provider.label,
        modelName,
      };
    },
    [modelById],
  );

  return {
    models,
    filterProviders,
    makeModelFilter,
    resolveProviderMeta,
  };
}
