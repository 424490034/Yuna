/**
 * extHostSettings — 扩展宿主相关设置的读写落点（P6-1 / P2-3）。
 *
 * 存储位置与市场源一致：IDE Yuna 设置快照（electron-store `ide-yuna-settings`）的
 * `editor.extensions.*`，二级浅合并写入，不破坏同级设置。
 *
 * 四个设置项：
 * - `enabled`：扩展总开关（默认开；关闭后宿主不注册任何扩展）
 * - `activateOnStartup`：`*` 启动激活总开关（默认关）
 * - `marketplaceUrl`：市场源（读写落在 extMarketSettings，本模块仅聚合透传）
 * - `proposedApi`：proposed API 放行策略（off/all，默认 off）
 */
import { getIdeYunaSettingsStore } from '../chat/ideYunaSettingsStore';
import { StoreStorageKey } from '../../../../consts';
import { getMarketplaceUrl, setMarketplaceUrl } from './extMarketSettings';
import { normalizeProposedApiPolicy, type ProposedApiPolicy } from './extProposedApi';

/** 扩展总开关在设置快照中的路径 */
export const EXTENSIONS_ENABLED_SETTING_PATH = ['editor', 'extensions', 'enabled'] as const;

/** `*` 启动激活开关在设置快照中的路径 */
export const ACTIVATE_ON_STARTUP_SETTING_PATH = ['editor', 'extensions', 'activateOnStartup'] as const;

/** 扩展配置值在设置快照中的路径（extId → 配置键 → 值） */
export const EXTENSION_CONFIGURATION_SETTING_PATH = ['editor', 'extensions', 'configuration'] as const;

/** proposed API 放行策略在设置快照中的路径 */
export const PROPOSED_API_POLICY_SETTING_PATH = ['editor', 'extensions', 'proposedApi'] as const;

/** 可落盘的扩展配置值（完整 JSON：标量/对象/数组/null，承载 VS Code 复杂配置项） */
export type ExtConfigurationValue = boolean | string | number | null | ExtConfigurationValue[] | { [key: string]: ExtConfigurationValue };

/** 宿主设置聚合视图 */
export interface ExtHostSettings {
	/** 扩展总开关 */
	enabled: boolean;
	/** `*` 启动激活开关 */
	activateOnStartup: boolean;
	/** 生效市场源 */
	marketplaceUrl: string;
	/** proposed API 放行策略（off/all） */
	proposedApi: ProposedApiPolicy;
}

/** 判定是否为普通对象（排除 null 与数组） */
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 读取设置快照（未保存过时返回空对象） */
function readSnapshot(): Record<string, unknown> {
	const raw = getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore);
	return isRecord(raw) ? raw : {};
}

/** 按固定键取出 `editor.extensions` 下的原始配置值（中间层缺失或类型异常时返回 undefined） */
function readRawExtensionSetting(key: string): unknown {
	const editor = readSnapshot().editor;
	if (!isRecord(editor)) {
		return undefined;
	}
	const extensions = editor.extensions;
	if (!isRecord(extensions)) {
		return undefined;
	}
	return extensions[key];
}

/** 写入 `editor.extensions.<key>`（二级浅合并，保留同级设置） */
function writeExtensionSetting(key: string, value: unknown): void {
	const snapshot = readSnapshot();
	const editor = isRecord(snapshot.editor) ? snapshot.editor : {};
	const extensions = isRecord(editor.extensions) ? editor.extensions : {};
	getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {
		...snapshot,
		editor: {
			...editor,
			extensions: {
				...extensions,
				[key]: value,
			},
		},
	});
}

/** 读取扩展总开关（未配置或类型异常时默认开启） */
export function getExtensionsEnabled(): boolean {
	const raw = readRawExtensionSetting('enabled');
	return typeof raw === 'boolean' ? raw : true;
}

/** 写入扩展总开关并返回生效值 */
export function setExtensionsEnabled(enabled: boolean): boolean {
	writeExtensionSetting('enabled', enabled);
	return enabled;
}

/** 读取 `*` 启动激活开关（未配置或类型异常时默认关闭） */
export function getActivateOnStartup(): boolean {
	const raw = readRawExtensionSetting('activateOnStartup');
	return typeof raw === 'boolean' ? raw : false;
}

/** 写入 `*` 启动激活开关并返回生效值 */
export function setActivateOnStartup(activateOnStartup: boolean): boolean {
	writeExtensionSetting('activateOnStartup', activateOnStartup);
	return activateOnStartup;
}

/** 判定是否为可落盘的扩展配置值（递归校验完整 JSON 值，防函数/undefined/symbol 混入） */
function isConfigurationValue(value: unknown): value is ExtConfigurationValue {
	if (
		typeof value === 'boolean' ||
		typeof value === 'string' ||
		typeof value === 'number' ||
		value === null
	) {
		return true;
	}
	if (Array.isArray(value)) {
		return value.every((item) => isConfigurationValue(item));
	}
	if (isRecord(value)) {
		return Object.values(value).every((item) => isConfigurationValue(item));
	}
	return false;
}

/**
 * 读取全部扩展配置值（`extId → 配置键 → 值`）。
 * 结构异常（非对象）或单键值非法（含非 JSON 值）时逐层回落，保证调用方拿到的始终是可用结构。
 */
export function getExtensionConfiguration(): Record<string, Record<string, ExtConfigurationValue>> {
	const raw = readRawExtensionSetting('configuration');
	if (!isRecord(raw)) {
		return {};
	}
	const result: Record<string, Record<string, ExtConfigurationValue>> = {};
	for (const [extensionId, values] of Object.entries(raw)) {
		if (!isRecord(values)) {
			continue;
		}
		const validValues: Record<string, ExtConfigurationValue> = {};
		for (const [key, value] of Object.entries(values)) {
			if (isConfigurationValue(value)) {
				validValues[key] = value;
			}
		}
		result[extensionId] = validValues;
	}
	return result;
}

/**
 * 写入单条扩展配置值，返回该扩展写入后的配置表。
 * 值非 JSON（函数/undefined/symbol 等）时抛错（由 RPC 层转为 `invalid-configuration-value`，不静默丢弃）。
 */
export function setExtensionConfigurationValue(
	extensionId: string,
	key: string,
	value: unknown
): Record<string, ExtConfigurationValue> {
	const nextAll = setExtensionConfigurationValues(extensionId, { [key]: value });
	return nextAll[extensionId] ?? {};
}

/**
 * 原子写入某扩展的一组配置修改。
 *
 * 整个 patch 先完成校验再一次性写快照，任一项非法时不会留下半批已落盘状态。
 * 返回写入后的完整配置快照（extId → 配置键 → 值）。
 */
export function setExtensionConfigurationValues(
	extensionId: string,
	values: Record<string, unknown>
): Record<string, Record<string, ExtConfigurationValue>> {
	if (!extensionId) {
		throw new Error('扩展配置写入缺少扩展 id 或配置键');
	}
	if (!isRecord(values) || Object.keys(values).length === 0) {
		throw new Error('扩展配置写入缺少配置键');
	}
	for (const [key, value] of Object.entries(values)) {
		if (!key) {
			throw new Error('扩展配置写入缺少配置键');
		}
		if (!isConfigurationValue(value)) {
			throw new Error('扩展配置值必须是合法 JSON 值');
		}
	}
	const all = getExtensionConfiguration();
	const nextForExtension = { ...(all[extensionId] ?? {}), ...(values as Record<string, ExtConfigurationValue>) };
	const nextAll = { ...all, [extensionId]: nextForExtension };
	writeExtensionSetting('configuration', nextAll);
	return nextAll;
}

/** 读取 proposed API 放行策略（未配置或非法值按 off） */
export function getProposedApiPolicy(): ProposedApiPolicy {
	return normalizeProposedApiPolicy(readRawExtensionSetting('proposedApi'));
}

/** 写入 proposed API 放行策略并返回生效值 */
export function setProposedApiPolicy(policy: ProposedApiPolicy): ProposedApiPolicy {
	writeExtensionSetting('proposedApi', normalizeProposedApiPolicy(policy));
	return getProposedApiPolicy();
}

/** 读取宿主设置聚合视图（供面板一次性拉取） */
export function readHostSettings(): ExtHostSettings {
	return {
		enabled: getExtensionsEnabled(),
		activateOnStartup: getActivateOnStartup(),
		marketplaceUrl: getMarketplaceUrl(),
		proposedApi: getProposedApiPolicy(),
	};
}

/** 写入宿主设置（仅覆盖显式传入的字段），返回写入后的聚合视图 */
export function writeHostSettings(patch: Partial<ExtHostSettings>): ExtHostSettings {
	if (typeof patch.enabled === 'boolean') {
		setExtensionsEnabled(patch.enabled);
	}
	if (typeof patch.activateOnStartup === 'boolean') {
		setActivateOnStartup(patch.activateOnStartup);
	}
	if (typeof patch.marketplaceUrl === 'string') {
		setMarketplaceUrl(patch.marketplaceUrl);
	}
	if (patch.proposedApi === 'off' || patch.proposedApi === 'all') {
		setProposedApiPolicy(patch.proposedApi);
	}
	return readHostSettings();
}
