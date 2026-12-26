/**
 * 设置页分区顺序显式常量。
 * 集中声明侧栏分区与一级导航顺序、各聚合面板的 tab 顺序，渲染端只按常量排序，
 * 避免顺序散落在各组件内部。
 */

import type { SettingsNavId } from '../../types/settingsNav';

/** 侧栏分区定义 */
export interface SettingsNavSection {
	/** 分区标识（仅用于表达分区归属，不直接参与渲染） */
	id: string;
	/** 分区内导航 id（按展示顺序） */
	items: readonly SettingsNavId[];
}

// 侧栏分区配置：按分区顺序拼接即为完整侧栏顺序
export const SETTINGS_NAV_SECTIONS: readonly SettingsNavSection[] = [
	{ id: 'core', items: ['general', 'knowledge', 'models', 'agents', 'agentPresets'] },
	{ id: 'runtime', items: ['scheduler', 'search'] },
	{ id: 'extensions', items: ['marketplace', 'ecosystem', 'externalCalls'] },
	{ id: 'capabilities', items: ['tools', 'localModels'] },
	{ id: 'personalization', items: ['pet', 'persona'] },
	{ id: 'system', items: ['diagnostics', 'sessionTransfer', 'phase7'] },
];

// 一级导航顺序（由分区配置展开，保持既有侧栏顺序不变）
export const SETTINGS_NAV_ORDER: readonly SettingsNavId[] = SETTINGS_NAV_SECTIONS.reduce<
	SettingsNavId[]
>((ordered, section) => ordered.concat([...section.items]), []);

// 各聚合面板的 tab 顺序
export const SETTINGS_TAB_ORDER = {
	general: ['preferences', 'appearance', 'editor', 'autoUpdate'],
	models: ['models', 'localGateway', 'modelPricing', 'plan'],
	agents: ['agents', 'prompts', 'team', 'bots'],
	search: ['search', 'browser', 'indexing'],
	tools: ['builtinTools', 'codeCli', 'languageServers', 'debugAdapters'],
	externalCalls: ['browser', 'tts', 'stt'],
} as const;

/**
 * 按显式顺序排列条目：常量内顺序优先，常量中缺失的条目按原始顺序追加在末尾，重复 id 去重。
 * 常量里出现但输入中不存在的 id 会被安全忽略。
 */
export function orderSettingsItems<I extends { id: string }>(
	order: readonly string[],
	items: readonly I[],
): I[] {
	// 输入条目按 id 建索引：重复 id 只保留首个
	const byId = new Map<string, I>();
	for (const item of items) {
		if (!byId.has(item.id)) {
			byId.set(item.id, item);
		}
	}
	// 结果与已收集 id 集合
	const result: I[] = [];
	const seen = new Set<string>();
	// 按显式顺序收集已存在条目，常量中缺失的 id 忽略
	for (const id of order) {
		if (seen.has(id)) {
			continue;
		}
		const item = byId.get(id);
		if (item) {
			result.push(item);
			seen.add(id);
		}
	}
	// 常量未声明但输入存在的条目按原始顺序保留在末尾
	for (const item of items) {
		if (!seen.has(item.id)) {
			result.push(item);
			seen.add(item.id);
		}
	}
	return result;
}

/** 按显式顺序排列一级导航 id：未声明 id 安全保留在末尾 */
export function orderSettingsNavIds(ids: readonly SettingsNavId[]): SettingsNavId[] {
	return orderSettingsItems(
		SETTINGS_NAV_ORDER,
		ids.map((id) => ({ id })),
	).map((item) => item.id);
}
