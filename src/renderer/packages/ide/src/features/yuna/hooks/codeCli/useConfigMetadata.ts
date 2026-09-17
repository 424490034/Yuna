// info 编码 CLI 配置元信息 hook（供应商过滤 + 模型过滤 + 展示元数据）
// info providers 来自 ProviderAccount 快照，models 来自网关模型目录（provider/model 格式 id）
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useModelsCatalog } from '../../apis/models';
import type { ModelCatalogItem } from '../../types/codeCli';
import type { ProviderAccount } from '../../types/codeCli';
import type { CliProviderConfig } from '../../../../../../../../shared/types/codeCli';
import { CLI_API_GATEWAY_PROVIDER_ID } from '../../../../../../../../shared/types/codeCli';
import { CLI_TOOL_PROVIDER_MAP } from '../../components/settings/codeCli/cliTools';

// info 本地模型元信息（仅保留过滤/展示所需字段；核心层/视图模型经此类型传递模型目录）
export interface CodeCliModelMeta {
  id: string;
  name: string;
  providerId: string;
  // info 模型类型（网关目录透传；embedding/rerank/t2i 等非对话模型需排除）
  type?: string;
  // info 上下文窗口（写入 CLI 配置时透传 modelMeta）
  contextWindow?: number;
  // info 是否支持推理（写入 CLI 配置时透传 modelMeta）
  supportsReasoning?: boolean;
  // info 模型是否支持图像输入（Pi input 数组标记）
  supportsImage?: boolean;
}

// info 非对话模型类型（不作为 CLI 启动模型）
const NON_CHAT_MODEL_TYPES = new Set([
  'embedding',
  'rerank',
  't2i',
  'image',
  'audio',
  'video',
]);

// info OAuth 登录型账户（device/browser 流）：无 API Key 可注入，CLI 场景排除（引导 own-login/网关）
const isOAuthAccount = (p: ProviderAccount): boolean =>
  p.authMode === 'oauth_device' || p.authMode === 'oauth_browser';

// info 编码 CLI 配置元信息 hook（全局单例：模型目录 + 按工具协议过滤 + 展示元数据）
export function useConfigMetadata() {
  // info 拉取模型目录（provider/model 格式 id）
  const [, run] = useModelsCatalog();
  // info run 以 ref 持有：useRequest 每次响应后重建 fetch 引用，避免 effect 依赖不稳定引用反复重启
  const runRef = useRef(run);
  runRef.current = run;
  // info 模型目录本地状态（挂载时加载一次）
  const [catalog, setCatalog] = useState<ModelCatalogItem[]>([]);
  // info 目录加载中（对齐旧版 res?.loading 语义：仅首查期间为 true）
  const [isLoading, setIsLoading] = useState(false);

  // info 挂载时加载一次模型目录，失败静默保留空列表
  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    runRef
      .current()
      .then((axiosRes) => {
        if (!cancelled) {
          if (axiosRes?.data?.result) {
            setCatalog(axiosRes.data.result);
          }
          setIsLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // info 模型元信息列表
  const models = useMemo<CodeCliModelMeta[]>(
    () =>
      catalog.map((item) => ({
        id: item.id,
        name: item.name ?? item.id,
        providerId: item.provider ?? '',
        type: item.type,
        contextWindow: item.contextWindow,
        supportsReasoning: item.supportsReasoning,
        supportsImage: item.supportsImage,
      })),
    [catalog],
  );

  // info 按模型 id 索引，供展示名称解析
  const modelById = useMemo(
    () => new Map(models.map((model) => [model.id, model])),
    [models],
  );

  // info 过滤出指定 CLI 工具支持的供应商（协议匹配 + enabled + 排除 OAuth 登录型账户）
  // info 核心层全局单例：toolId 参数化，供多工具视图模型各自绑定
  const filterProviders = useCallback(
    (toolId: string, candidate: ProviderAccount[]): ProviderAccount[] => {
      const filterFn = CLI_TOOL_PROVIDER_MAP[toolId];
      return filterFn
        ? filterFn(candidate).filter((p) => p.enabled && !isOAuthAccount(p))
        : [];
    },
    [],
  );

  // info 生成按供应商过滤模型的函数（排除 embedding/rerank/t2i 等非对话模型）
  // info 网关 provider id：网关做协议转换，任意对话模型均可路由（不限定单一供应商）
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
    isLoading,
  };
}
