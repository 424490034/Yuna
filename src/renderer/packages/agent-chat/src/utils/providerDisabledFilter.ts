/**
 * 提供商停用过滤：把 providerPolicies 解析为停用键集合，供模型选择器派生层过滤。
 * 策略键口径与主进程 providerPolicyCore 一致：平台托管（ocp- 前缀）按账户 id、
 * 已迁移提供商按迁移目标账户 id、其余按 provider id。
 */

import type { UserLlmProvider } from './modelCatalog';
import type { ProviderPoliciesSettings } from '../types/providerPolicyTypes';

/** 平台托管提供商的稳定 id 前缀（与平台账户桥写入口径一致） */
const PLATFORM_PROVIDER_ID_PREFIX = 'ocp-';

/** 解析单个提供商在 providerPolicies 中的策略键（非平台且未迁移时即 provider.id） */
export function providerDisabledPolicyKeyOf(provider: Pick<UserLlmProvider, 'id' | 'migratedToAccountId'>): string {
	if (provider.id.startsWith(PLATFORM_PROVIDER_ID_PREFIX)) {
		return provider.id.slice(PLATFORM_PROVIDER_ID_PREFIX.length);
	}
	const migrated = (provider.migratedToAccountId ?? '').trim();
	return migrated || provider.id;
}

/**
 * 收集已停用提供商的策略键集合（disabledReason 非空视为停用）
 * @param providers 提供商列表；缺省时按策略表键全量输出（供快照侧无提供商上下文兜底）
 * @param policies provider 级策略表
 * @returns 停用策略键集合
 */
export function collectDisabledProviderKeys(
	providers: readonly UserLlmProvider[] | undefined,
	policies: ProviderPoliciesSettings | undefined,
): Set<string> {
	// 停用键集合（空策略表返回空集，零行为变化）
	const out = new Set<string>();
	if (!policies) {
		return out;
	}
	/** 判定单个策略键是否处于停用态 */
	const isDisabledKey = (key: string): boolean => {
		const reason = policies[key]?.disabledReason;
		return typeof reason === 'string' && reason.trim().length > 0;
	};
	if (providers) {
		for (const provider of providers) {
			const key = providerDisabledPolicyKeyOf(provider);
			if (isDisabledKey(key)) {
				out.add(key);
			}
		}
		return out;
	}
	for (const key of Object.keys(policies)) {
		if (isDisabledKey(key)) {
			out.add(key);
		}
	}
	return out;
}
