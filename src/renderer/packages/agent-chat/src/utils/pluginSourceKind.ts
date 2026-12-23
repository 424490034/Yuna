/**
 * pluginSourceKind — 插件/市场来源类型到 i18n key 的稳定映射。
 *
 * 后端返回的来源类型可能是历史值或未知值，渲染层统一走白名单，
 * 未知类型回落 unknown，避免徽标直接显示缺失的 i18n key。
 */

/** 已知插件来源类型集合 */
const KNOWN_PLUGIN_SOURCE_KINDS = new Set([
	'relative',
	'github',
	'git',
	'git-subdir',
	'url',
	'npm',
	'pip',
	'file',
	'directory',
	'unknown',
]);

/** 已知市场来源类型集合 */
const KNOWN_MARKETPLACE_SOURCE_KINDS = new Set(['github', 'git', 'url', 'directory', 'file', 'unknown']);

/**
 * 插件来源类型 → i18n key。
 * @param kind 来源类型
 * @returns 稳定 i18n key（未知值回落 unknown）
 */
export function pluginSourceKindI18nKey(kind: unknown): string {
	const normalized = typeof kind === 'string' && KNOWN_PLUGIN_SOURCE_KINDS.has(kind) ? kind : 'unknown';
	return `settings.plugins.pluginSourceKind.${normalized}`;
}

/**
 * 市场来源类型 → i18n key。
 * @param kind 来源类型
 * @returns 稳定 i18n key（未知值回落 unknown）
 */
export function marketplaceSourceKindI18nKey(kind: unknown): string {
	const normalized = typeof kind === 'string' && KNOWN_MARKETPLACE_SOURCE_KINDS.has(kind) ? kind : 'unknown';
	return `settings.plugins.sourceKind.${normalized}`;
}
