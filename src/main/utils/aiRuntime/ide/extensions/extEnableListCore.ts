/**
 * extEnableListCore — 扩展启停列表的分层合并核心（纯函数，无 IO）。
 *
 * 口径：
 * - `disabledExtensions` 跨层追加合并（用户 → 项目 → 路径作用域），不替换；
 * - `enabledExtensions` 跨层追加，并从禁用集合中扣除（项目可重新启用全局禁用）；
 * - 项目/路径层命名过的扩展 id 由该层接管，面板全局写入不再生效。
 */
import { selectMatchingPathScopes } from '../settings/settingsScopeMatchCore';
import type { SettingsFileLayers } from '../settings/settingsScopeTypes';

/** 禁用扩展列表设置 id */
export const DISABLED_EXTENSIONS_SETTING_ID = 'extensions.disabledExtensions';

/** 重新启用扩展列表设置 id */
export const ENABLED_EXTENSIONS_SETTING_ID = 'extensions.enabledExtensions';

/** 接管层（项目/路径作用域） */
export type ExtensionEnableOwner = 'project' | 'path';

/** 分层解析结果 */
export interface ExtensionEnablement {
	/** 生效禁用 id（去重、保序） */
	readonly disabledIds: readonly string[];
	/** 显式重新启用 id（去重、保序） */
	readonly enabledIds: readonly string[];
	/** 被项目/路径层接管的扩展 id → 接管层 */
	readonly owners: ReadonlyMap<string, ExtensionEnableOwner>;
}

/** 解析输入 */
export interface ResolveExtensionEnablementInput {
	/** 当前工作区设置分层快照 */
	readonly layers: SettingsFileLayers;
	/** 匹配工作目录（用于路径作用域命中） */
	readonly cwd: string;
	/** 平台（路径大小写与分隔符归一） */
	readonly platform: NodeJS.Platform;
}

/** 空结果（无工作区或读取失败时的稳定兜底） */
export function emptyExtensionEnablement(): ExtensionEnablement {
	return { disabledIds: [], enabledIds: [], owners: new Map() };
}

/** 归一化扩展 id 列表：仅保留非空字符串，按小写去重并保留首次写法 */
export function normalizeExtensionIds(raw: unknown): string[] {
	if (!Array.isArray(raw)) {
		return [];
	}
	const seen = new Set<string>();
	const result: string[] = [];
	for (const item of raw) {
		if (typeof item !== 'string') {
			continue;
		}
		const id = item.trim();
		if (!id) {
			continue;
		}
		const key = id.toLowerCase();
		if (seen.has(key)) {
			continue;
		}
		seen.add(key);
		result.push(id);
	}
	return result;
}

/** 追加一层列表（去重保序） */
function appendIds(target: string[], seen: Set<string>, raw: unknown): void {
	for (const id of normalizeExtensionIds(raw)) {
		const key = id.toLowerCase();
		if (seen.has(key)) {
			continue;
		}
		seen.add(key);
		target.push(id);
	}
}

/** 记录项目/路径层接管的 id（低层先登记，路径层覆盖项目层） */
function assignOwners(
	owners: Map<string, ExtensionEnableOwner>,
	raw: unknown,
	owner: ExtensionEnableOwner,
): void {
	for (const id of normalizeExtensionIds(raw)) {
		owners.set(id.toLowerCase(), owner);
	}
}

/**
 * 解析生效启停列表：禁用跨层追加，启用跨层追加后从禁用集合扣除。
 * 项目/路径层出现过的 id 标记为接管，供面板阻止全局写入。
 */
export function resolveExtensionEnablement(
	input: ResolveExtensionEnablementInput,
): ExtensionEnablement {
	const matches = selectMatchingPathScopes({
		scopes: input.layers.scopes,
		cwd: input.cwd,
		platform: input.platform,
	});
	const disabled: string[] = [];
	const enabled: string[] = [];
	const disabledSeen = new Set<string>();
	const enabledSeen = new Set<string>();
	const owners = new Map<string, ExtensionEnableOwner>();

	// 用户层
	appendIds(disabled, disabledSeen, input.layers.user[DISABLED_EXTENSIONS_SETTING_ID]);
	appendIds(enabled, enabledSeen, input.layers.user[ENABLED_EXTENSIONS_SETTING_ID]);
	// 项目层：重新启用全局禁用项，并接管命名过的 id
	appendIds(disabled, disabledSeen, input.layers.project[DISABLED_EXTENSIONS_SETTING_ID]);
	appendIds(enabled, enabledSeen, input.layers.project[ENABLED_EXTENSIONS_SETTING_ID]);
	assignOwners(owners, input.layers.project[DISABLED_EXTENSIONS_SETTING_ID], 'project');
	assignOwners(owners, input.layers.project[ENABLED_EXTENSIONS_SETTING_ID], 'project');
	// 路径作用域（宽 → 窄）
	for (const match of matches) {
		const values = match.scope.values;
		appendIds(disabled, disabledSeen, values[DISABLED_EXTENSIONS_SETTING_ID]);
		appendIds(enabled, enabledSeen, values[ENABLED_EXTENSIONS_SETTING_ID]);
		assignOwners(owners, values[DISABLED_EXTENSIONS_SETTING_ID], 'path');
		assignOwners(owners, values[ENABLED_EXTENSIONS_SETTING_ID], 'path');
	}

	const effectiveDisabled = enabled.length === 0
		? disabled
		: disabled.filter((id) => !enabledSeen.has(id.toLowerCase()));
	return { disabledIds: effectiveDisabled, enabledIds: enabled, owners };
}

/** 判断扩展是否被分层列表禁用（大小写不敏感） */
export function isExtensionDisabledByLayers(
	enablement: ExtensionEnablement | undefined,
	extensionId: string,
): boolean {
	if (!enablement || enablement.disabledIds.length === 0) {
		return false;
	}
	const key = extensionId.trim().toLowerCase();
	if (!key) {
		return false;
	}
	return enablement.disabledIds.some((id) => id.toLowerCase() === key);
}

/** 查询扩展的接管层（未被接管返回 undefined） */
export function extensionEnableOwnerOf(
	enablement: ExtensionEnablement | undefined,
	extensionId: string,
): ExtensionEnableOwner | undefined {
	return enablement?.owners.get(extensionId.trim().toLowerCase());
}
