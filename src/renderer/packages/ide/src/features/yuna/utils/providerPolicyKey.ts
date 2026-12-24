/**
 * 提供商策略键：平台托管与已迁移提供商按账户键存取策略。
 */

import type { UserLlmProvider } from '../../../../../agent-chat/src/utils/modelCatalog';

/** 平台托管提供商的稳定 id 前缀 */
export const PLATFORM_PROVIDER_ID_PREFIX = 'ocp-';

/** 解析提供商策略在 providerPolicies 中的键（非平台且未迁移时即 provider.id） */
export function providerPolicyKeyOf(provider: Pick<UserLlmProvider, 'id' | 'migratedToAccountId'>): string {
	if (provider.id.startsWith(PLATFORM_PROVIDER_ID_PREFIX)) {
		return provider.id.slice(PLATFORM_PROVIDER_ID_PREFIX.length);
	}
	const migrated = (provider.migratedToAccountId ?? '').trim();
	return migrated || provider.id;
}

/** 判断提供商是否按平台只读项处理 */
export function isPlatformProviderId(providerId: string): boolean {
	return providerId.startsWith(PLATFORM_PROVIDER_ID_PREFIX);
}
