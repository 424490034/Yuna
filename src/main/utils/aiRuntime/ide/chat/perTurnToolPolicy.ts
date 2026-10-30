// info 按轮工具策略：联网工具仅在显式关闭时从本轮工具面移除
/** 按轮工具策略入参（缺省字段表示维持既有工具面） */
export interface PerTurnToolPolicy {
	/** 本轮是否允许联网；显式 false 才禁用 web_search / web_fetch */
	webSearch?: boolean;
}

/** 联网工具名称集合（命名空间版与兼容版同时覆盖） */
const WEB_TOOL_NAMES = ['web__search', 'web__fetch', 'web_search', 'web_fetch'] as const;

/**
 * 应用按轮工具策略
 * 缺省或显式开启时原样返回同一引用，保证工具前缀缓存稳定；
 * 显式关闭时返回剔除了联网工具的新对象，不修改入参。
 * @param toolSet 工具集合
 * @param policy 按轮策略
 */
export function applyPerTurnToolPolicy<T extends Record<string, unknown>>(
	toolSet: T,
	policy?: PerTurnToolPolicy,
): T {
	if (policy?.webSearch !== false) {
		return toolSet;
	}
	// info 浅拷贝后逐个移除联网工具，其余工具定义保持原引用
	const next: Record<string, unknown> = { ...toolSet };
	for (const name of WEB_TOOL_NAMES) {
		delete next[name];
	}
	return next as T;
}
