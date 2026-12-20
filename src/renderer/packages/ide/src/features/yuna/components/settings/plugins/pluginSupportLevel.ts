/**
 * pluginSupportLevel — 由插件诊断报告推导支持级别标签（完全支持 / 部分支持 / 暂不支持）。
 *
 * 判定口径（不含激活态）：激活态反映“是否启用/在跑”，不是兼容性；
 *   - 任一非 activation 检查为 error（清单不识别 / 依赖服务缺失 / 前置阻断）→ 暂不支持
 *   - 存在非 activation 的 warn（客户端 UI 能力、前置项不适用等）→ 部分支持
 *   - 其余 → 完全支持
 */

/** 支持级别 */
export type PluginSupportLevel = 'full' | 'partial' | 'unsupported';

/** 诊断检查项最小形状 */
export interface PluginDoctorCheckLike {
	/** 检查项标识（manifest / services / preflight / activation） */
	readonly id: string;
	/** 结论级别 */
	readonly severity: 'ok' | 'warn' | 'error';
}

/**
 * 由诊断检查项推导支持级别
 *
 * @param checks 诊断检查项清单
 * @returns 支持级别
 */
export function derivePluginSupportLevel(checks: readonly PluginDoctorCheckLike[]): PluginSupportLevel {
	let level: PluginSupportLevel = 'full';
	for (const check of checks) {
		if (check.id === 'activation') continue;
		if (check.severity === 'error') return 'unsupported';
		if (check.severity === 'warn') level = 'partial';
	}
	return level;
}
