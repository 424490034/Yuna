// info 编码 CLI 面板供应商摘要派生 hook（Sidebar 展示 providerName / modelName）

import { useMemo } from 'react';
import {
  CLI_API_GATEWAY_PROVIDER_ID,
  CLI_OWN_LOGIN_PROVIDER_ID,
  CodeCliConfigs,
  CliProviderConfig,
} from '../../../../../../../../../../shared/types/codeCli';
import type { ProviderAccount } from '../../../../../../../../features/openclaw/lib/providers';
import { CLI_TOOLS } from '../../constants/cliTools';

// info 供应商/模型展示名称解析函数签名（来自 useConfigMetadata）
type ProviderMetaResolver = (
  provider: ProviderAccount,
  providerConfig?: CliProviderConfig,
) => { providerName: string; modelName: string | undefined };

// info 供应商摘要（Sidebar 展示 providerName / modelName）
export function useProviderSummaries(
  configs: CodeCliConfigs,
  accounts: ProviderAccount[],
  resolveProviderMeta: ProviderMetaResolver,
): Record<string, string> {
  return useMemo(() => {
    const next: Record<string, string> = {};
    for (const tool of CLI_TOOLS) {
      const toolState = configs[tool.value];
      const providerId = toolState?.current;
      if (!providerId) continue;
      // info own-login 虚拟条目摘要
      if (providerId === CLI_OWN_LOGIN_PROVIDER_ID) {
        next[tool.value] = '使用 CLI 自身登录';
        continue;
      }
      const provider = accounts.find((account) => account.id === providerId);
      // info 网关虚拟条目摘要（本地网关 / 模型名）；其余不在账户列表的 provider 视为已删除
      if (!provider) {
        if (providerId === CLI_API_GATEWAY_PROVIDER_ID) {
          const gatewayModel = toolState.providers[providerId]?.modelId;
          next[tool.value] = gatewayModel
            ? `本地网关 / ${gatewayModel}`
            : '本地 API 网关';
        } else {
          next[tool.value] = '供应商已删除';
        }
        continue;
      }
      const meta = resolveProviderMeta(provider, toolState.providers[providerId]);
      next[tool.value] = meta.modelName
        ? `${meta.providerName} / ${meta.modelName}`
        : meta.providerName;
    }
    return next;
  }, [configs, accounts, resolveProviderMeta]);
}
