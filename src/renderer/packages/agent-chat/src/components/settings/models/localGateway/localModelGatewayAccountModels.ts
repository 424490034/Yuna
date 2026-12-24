// info 本地模型网关可选模型解析：主模型 + 备用模型 + 自定义模型

import type { ProviderAccount } from '../../../../types/codeCli';

// info 提取账户可选模型（去重、保持顺序）
export function resolveGatewayAccountModels(
  account: ProviderAccount | undefined,
): string[] {
  if (!account) return [];
  const models = new Set<string>();
  if (account.model) models.add(account.model);
  for (const model of account.fallbackModels ?? []) models.add(model);
  for (const model of account.metadata?.customModels ?? []) models.add(model);
  return [...models];
}
