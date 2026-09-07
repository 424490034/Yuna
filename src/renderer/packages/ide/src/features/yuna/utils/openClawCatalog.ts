/**
 * OpenClaw 模型目录桥接纯逻辑
 * 主应用模型目录（nodeServer /openclaw/models/catalog）→ ide 模型选择器条目的映射、
 * 已添加去重标记与「选择落地为 settings 快照 entry+provider」的幂等计算。
 * 无 React 依赖，全部为可单测的纯函数。
 */
import type { ModelPickerItem } from '../components/menus/ModelPickerDropdown';
import {
	createEmptyUserModel,
	mergeEnabledIdsWithAllModels,
	type UserModelEntry,
	type UserLlmProvider,
} from './modelCatalog';

/** 主应用模型目录项（/openclaw/models/catalog 响应子集，含向前兼容的 baseUrl） */
export type OpenClawCatalogInput = {
	/** 模型 ID（provider/model 形式） */
	id: string;
	/** 模型显示名称 */
	name?: string;
	/** 提供商（主应用 openclaw 账户 id） */
	provider?: string;
	/** 提供商接口地址（当前目录 DTO 未返回，预留向前兼容） */
	baseUrl?: string;
	/** 上下文窗口大小 */
	contextWindow?: number;
};

/** 模型选择器中的 OpenClaw 目录条目（id 带 oc: 前缀区分来源域） */
export type OpenClawCatalogPickerItem = ModelPickerItem & {
	/** 目录原始 id（provider/model 形式，落地 entry 的 requestName） */
	catalogId: string;
	/** 提供商名（落地 provider 的 displayName） */
	provider: string;
	/** 提供商接口地址（目录未携带时为空） */
	baseUrl?: string;
	/** settings 快照内已存在同 requestName 条目 */
	alreadyAdded: boolean;
};

/** 归一化 requestName（trim + 小写，用于已添加判定） */
function normalizeRequestName(name: string): string {
	return name.trim().toLowerCase();
}

/** 规范化 openclaw provider id：oc-<清洗后 provider 名>（小写字母数字连字符，空回退 default） */
export function sanitizeOpenClawProviderId(provider: string): string {
	const cleaned = provider
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9_-]+/g, '-')
		.replace(/^-+|-+$/g, '');
	return `oc-${cleaned || 'default'}`;
}

/** 目录项 → 选择器条目（oc: 前缀 + alreadyAdded 标记，缺 id 的畸形项跳过） */
export function mapOpenClawCatalogItems(
	catalog: OpenClawCatalogInput[],
	entries: UserModelEntry[]
): OpenClawCatalogPickerItem[] {
	const addedRequestNames = new Set(
		entries.map((e) => normalizeRequestName(e.requestName ?? ''))
	);
	const items: OpenClawCatalogPickerItem[] = [];
	for (const item of catalog) {
		const catalogId = (item?.id ?? '').trim();
		if (!catalogId) {
			continue;
		}
		items.push({
			id: `oc:${catalogId}`,
			label: (item.name ?? '').trim() || catalogId,
			description: catalogId,
			providerLabel: (item.provider ?? '').trim(),
			catalogId,
			provider: (item.provider ?? '').trim(),
			...(item.baseUrl ? { baseUrl: item.baseUrl } : {}),
			alreadyAdded: addedRequestNames.has(normalizeRequestName(catalogId)),
		});
	}
	return items;
}

/** 过滤已添加条目：下拉目录分组仅展示可添加项（不重复展示） */
export function filterAddedCatalogItems<T extends { alreadyAdded: boolean }>(items: T[]): T[] {
	return items.filter((item) => !item.alreadyAdded);
}

/** 选择目录项落地为 settings 快照变更（幂等：已存在同 requestName 条目时仅回填 entryId） */
export function applyOpenClawCatalogSelection(params: {
	/** 当前 providers */
	providers: UserLlmProvider[];
	/** 当前 entries */
	entries: UserModelEntry[];
	/** 当前启用模型 id */
	enabledIds: string[];
	/** 被选中的目录项 */
	catalog: OpenClawCatalogInput;
}): {
	providers: UserLlmProvider[];
	entries: UserModelEntry[];
	enabledIds: string[];
	/** 新增/既有 entry 的 id（畸形目录 id 时为空串，调用方应跳过后续写入） */
	entryId: string;
} {
	const { providers, entries, enabledIds, catalog } = params;
	const catalogId = (catalog?.id ?? '').trim();

	// 畸形目录 id：返回原状态引用，entryId 空串由调用方短路
	if (!catalogId) {
		return { providers, entries, enabledIds, entryId: '' };
	}

	// 同 requestName 条目已存在（大小写不敏感）：仅切换默认模型，不重复落地
	const existingEntry = entries.find(
		(e) => normalizeRequestName(e.requestName ?? '') === normalizeRequestName(catalogId)
	);
	if (existingEntry) {
		return { providers, entries, enabledIds, entryId: existingEntry.id };
	}

	// provider id 确定性派生：同目录 provider 复用既有配置（保留用户已填 apiKey/baseURL）
	const providerId = sanitizeOpenClawProviderId(catalog.provider ?? '');
	const providerName = (catalog.provider ?? '').trim() || 'OpenClaw';
	const existingProvider = providers.find((p) => p.id === providerId);
	const nextProviders: UserLlmProvider[] = existingProvider
		? providers
		: [
				...providers,
				{
					id: providerId,
					displayName: providerName,
					paradigm: 'openai-compatible',
					apiKey: '',
					...(catalog.baseUrl ? { baseURL: catalog.baseUrl } : {}),
				},
			];

	// 落地 entry：requestName 用完整目录 id（provider/model），与去重判定一致
	const entry: UserModelEntry = {
		...createEmptyUserModel(providerId),
		displayName: (catalog.name ?? '').trim() || catalogId,
		requestName: catalogId,
		...(catalog.contextWindow && catalog.contextWindow > 0
			? { contextWindowTokens: Math.floor(catalog.contextWindow) }
			: {}),
	};
	const nextEntries = [...entries, entry];
	const nextEnabledIds = mergeEnabledIdsWithAllModels(nextEntries, enabledIds);

	return { providers: nextProviders, entries: nextEntries, enabledIds: nextEnabledIds, entryId: entry.id };
}
