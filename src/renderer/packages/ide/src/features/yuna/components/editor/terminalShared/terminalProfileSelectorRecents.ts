/**
 * 终端 Profile 选择器数据源：最近使用记录存储 + 选择器数据组装 API。
 *
 * 最近使用存储行为保持不变；数据组装对照 VS Code
 * src/vs/workbench/contrib/terminal/browser/terminalProfileQuickpick.ts 的
 * picker 数据模型增量对应：
 * - 组内默认 profile 置顶（_sortProfileQuickPickItems 的 default-first 比较器）
 * - 其余条目按显示名 localeCompare 排序（1:1 同源比较器）
 * - 最近使用（recents）按时间倒序、去重、条数截断
 * - 别名显示：overrideName/内置覆盖名优先，缺省回退 profile.name
 * - 分组顺序：最近使用 → 用户自定义 → 内置/检测（对应 VS Code
 *   profiles → contributed → detected 的分区顺序）
 */

import { readLocal, writeLocal, removeLocal } from '../../../utils/localStore';
const STORAGE_KEY = 'void-shell:terminal:recent-profile-ids-v1';
const MAX_RECENT = 12;

/** 最近使用条数上限（本地存储截断与选择器分组共用） */
export const MAX_TERMINAL_PROFILE_RECENTS = 12;

export function readRecentTerminalProfileIds(): string[] {
	try {
		const raw = readLocal(STORAGE_KEY);
		if (!raw) {
			return [];
		}
		const parsed = JSON.parse(raw) as unknown;
		if (!Array.isArray(parsed)) {
			return [];
		}
		return parsed
			.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
			.slice(0, MAX_RECENT);
	} catch {
		return [];
	}
}

export function rememberTerminalProfileLaunch(profileId: string): void {
	const id = profileId.trim();
	if (!id) {
		return;
	}
	const prev = readRecentTerminalProfileIds().filter((x) => x !== id);
	prev.unshift(id);
	try {
		writeLocal(STORAGE_KEY, JSON.stringify(prev.slice(0, MAX_RECENT)));
	} catch {
		/* ignore quota / private mode */
	}
}

export function clearRecentTerminalProfileIds(): void {
	try {
		removeLocal(STORAGE_KEY);
	} catch {
		/* ignore */
	}
}

/** 选择器可消费的最小 profile 形状（渲染层 TerminalProfile 同构子集） */
export type TerminalProfileSelectorProfileInput = {
	id: string;
	name: string;
	/** 用户自定义分组名；内置 profile 通常为空 */
	group?: string;
	kind?: 'local' | 'ssh';
};

/** 选择器分组类型：最近使用 / 常规列表（对应 VS Code recent 与 profiles 分区） */
export type TerminalProfileSelectorSection = 'recent' | 'profile';

/** 选择器单行条目 */
export type TerminalProfileSelectorItem = {
	profileId: string;
	section: TerminalProfileSelectorSection;
	/** 分组显示标签（i18n 注入；recent/user/builtin 标签或用户自定义分组名） */
	group: string;
	/** 显示名：别名（内置覆盖名等）优先，缺省回退 profile.name */
	displayName: string;
	/** 别名原文；无别名时为 undefined（对应 VS Code overrideName 语义） */
	alias?: string;
	/** 是否默认 profile（组内置顶） */
	isDefault: boolean;
};

/** 选择器数据模型（供 UI / 快捷键接线消费） */
export type TerminalProfileSelectorModel = {
	defaultProfileId: string;
	/** 最近使用 id：时间倒序、去重、已按 recentMax 截断 */
	recentIds: string[];
	/** 最终展示条目：已按分组排序（最近组在前；组内默认置顶 + localeCompare） */
	items: TerminalProfileSelectorItem[];
};

/** 选择器数据组装参数 */
export type BuildTerminalProfileSelectorModelParams = {
	/** 可用 profile 集合（用户自定义 + 内置合并去重后传入） */
	profiles: readonly TerminalProfileSelectorProfileInput[];
	/** 默认 profile id；空表示无默认置顶 */
	defaultProfileId?: string | null;
	/** 最近分组最大条数；0 表示不展示最近分组；缺省 MAX_TERMINAL_PROFILE_RECENTS */
	recentMax?: number;
	/** 别名解析钩子（如内置 profile 的 i18n 覆盖名）；缺省无别名 */
	resolveAlias?(profile: TerminalProfileSelectorProfileInput): string | undefined;
	/** 分组显示标签（i18n 注入） */
	groupLabels?: { recent?: string; user?: string; builtin?: string };
	/** 内置 id 判定钩子（如 builtin: 前缀）；缺省按内置前缀判定 */
	isBuiltinId?(profileId: string): boolean;
};

/** 默认内置 id 判定：与渲染层 BUILTIN_PROFILE_PREFIX 同源的 builtin: 前缀 */
function defaultIsBuiltinId(profileId: string): boolean {
	return profileId.startsWith('builtin:');
}

/** 组内排序比较器（1:1 对应 VS Code _sortProfileQuickPickItems：默认置顶 + localeCompare） */
function compareSelectorItems(a: TerminalProfileSelectorItem, b: TerminalProfileSelectorItem): number {
	if (a.isDefault !== b.isDefault) {
		return a.isDefault ? -1 : 1;
	}
	return a.displayName.localeCompare(b.displayName);
}

/**
 * 组装终端 profile 选择器数据模型（纯函数，不触发任何 IO，最近记录读一次存储）。
 *
 * 行为对照 VS Code terminalProfileQuickpick：
 * - 最近组内条目按时间倒序（存储层 unshift 保证），默认 profile 置顶于组首；
 * - 常规列表按"用户自定义 → 内置"分区，组内默认置顶、其余按显示名 localeCompare；
 * - 已出现在最近组的 profile 默认不重复进入常规列表（去重）；
 * - 最近记录中已不存在的 id 直接丢弃（对应 VS Code recents 仅保留可用 profile）。
 */
export function buildTerminalProfileSelectorModel(
	params: BuildTerminalProfileSelectorModelParams
): TerminalProfileSelectorModel {
	const { profiles, defaultProfileId = '', resolveAlias, groupLabels, isBuiltinId = defaultIsBuiltinId } = params;
	const recentMax = params.recentMax ?? MAX_TERMINAL_PROFILE_RECENTS;
	const labels = {
		recent: groupLabels?.recent ?? 'recent',
		user: groupLabels?.user ?? '',
		builtin: groupLabels?.builtin ?? '',
	};

	// 按 id 去重合并（首个出现者优先，调用方保证自定义在内置之前传入即可）
	const byId = new Map<string, TerminalProfileSelectorProfileInput>();
	for (const profile of profiles) {
		if (profile && typeof profile.id === 'string' && profile.id.trim() && !byId.has(profile.id)) {
			byId.set(profile.id, profile);
		}
	}

	const defaultId = (defaultProfileId ?? '').trim();
	const recentMaxCapped = Math.max(0, recentMax);

	// 最近使用：时间倒序（存储顺序即时间倒序）、去重、截断，并剔除已不存在的 id
	const recentIds =
		recentMaxCapped <= 0
			? []
			: readRecentTerminalProfileIds()
					.filter((id, index, all) => all.indexOf(id) === index && byId.has(id))
					.slice(0, recentMaxCapped);

	// 别名解析：钩子优先，异常/空值回退 undefined（显示名回退 profile.name）
	const resolveDisplayName = (profile: TerminalProfileSelectorProfileInput): { displayName: string; alias?: string } => {
		let alias: string | undefined;
		if (resolveAlias) {
			try {
				alias = resolveAlias(profile);
			} catch {
				alias = undefined;
			}
		}
		const trimmedAlias = typeof alias === 'string' ? alias.trim() : '';
		const name = profile.name?.trim() || profile.id;
		return trimmedAlias && trimmedAlias !== name ? { displayName: trimmedAlias, alias: trimmedAlias } : { displayName: name };
	};

	const items: TerminalProfileSelectorItem[] = [];
	const usedIds = new Set<string>();

	// 最近组：时间倒序 + 默认置顶（默认 profile 若在最近组中排到组首）
	const recentItems: TerminalProfileSelectorItem[] = [];
	for (const id of recentIds) {
		const profile = byId.get(id);
		if (!profile) {
			continue;
		}
		const { displayName, alias } = resolveDisplayName(profile);
		recentItems.push({
			profileId: profile.id,
			section: 'recent',
			group: labels.recent,
			displayName,
			alias,
			isDefault: profile.id === defaultId,
		});
	}
	recentItems.sort((a, b) => {
		// 默认置顶；其余保持时间倒序（不做字母序，保留 recency 语义）
		if (a.isDefault !== b.isDefault) {
			return a.isDefault ? -1 : 1;
		}
		return 0;
	});
	for (const item of recentItems) {
		items.push(item);
		usedIds.add(item.profileId);
	}

	// 常规列表：用户自定义 → 内置，两组各自组内默认置顶 + localeCompare
	const mainItems: TerminalProfileSelectorItem[] = [];
	for (const [id, profile] of byId) {
		if (usedIds.has(id)) {
			continue;
		}
		const builtin = isBuiltinId(id);
		const { displayName, alias } = resolveDisplayName(profile);
		mainItems.push({
			profileId: id,
			section: 'profile',
			group: builtin ? labels.builtin : profile.group?.trim() || labels.user,
			displayName,
			alias,
			isDefault: id === defaultId,
		});
	}
	const customItems = mainItems.filter((item) => !isBuiltinId(item.profileId)).sort(compareSelectorItems);
	const builtinItems = mainItems.filter((item) => isBuiltinId(item.profileId)).sort(compareSelectorItems);
	items.push(...customItems, ...builtinItems);

	return { defaultProfileId: defaultId, recentIds, items };
}
