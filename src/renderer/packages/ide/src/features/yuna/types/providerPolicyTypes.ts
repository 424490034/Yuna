/** provider 级策略设置（与主进程 providerPolicyCore 同构；key 为 provider id） */

/** 单个 provider 的策略配置 */
export type ProviderPolicySetting = {
	/** 停用原因；非空即视为该 provider 停用 */
	disabledReason?: string;
	/** 登录/授权前必须确认的风险文案；非空即视为需要确认 */
	loginWarning?: string;
};

/** provider 策略表 */
export type ProviderPoliciesSettings = Record<string, ProviderPolicySetting>;

/** 归一化策略表（非法形状回退空表，空串与非字符串字段剔除） */
export function normalizeProviderPoliciesSettings(raw: unknown): ProviderPoliciesSettings {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return {};
	}
	const out: ProviderPoliciesSettings = {};
	for (const [providerId, value] of Object.entries(raw)) {
		const key = providerId.trim();
		if (!key || !value || typeof value !== 'object' || Array.isArray(value)) {
			continue;
		}
		const record = value as { disabledReason?: unknown; loginWarning?: unknown };
		const policy: ProviderPolicySetting = {};
		if (typeof record.disabledReason === 'string' && record.disabledReason.trim()) {
			policy.disabledReason = record.disabledReason.trim();
		}
		if (typeof record.loginWarning === 'string' && record.loginWarning.trim()) {
			policy.loginWarning = record.loginWarning.trim();
		}
		if (Object.keys(policy).length > 0) {
			out[key] = policy;
		}
	}
	return out;
}
