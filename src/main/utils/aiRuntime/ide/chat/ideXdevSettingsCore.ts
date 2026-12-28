/**
 * xd:// 设置读取核心：agent.xdevTools / agent.xdevDocs / agent.xdevInlineDevices。
 *
 * 读取自 IDE Yuna 设置存储（进程级单例，跨 chunk 共享）；默认值取自设置注册表
 * （单一真源，见 defaultSettingsCatalogCore），未注册时回退内联约定。
 */
import { StoreStorageKey } from '../../../../consts';
import { getIdeYunaSettingsStore, readIdeYunaAgentSettings } from './ideYunaSettingsStore';
import { lookupSetting } from '../settings/settingsRegistryCore';
import type { XdevDocsMode } from './ideXdevCore';

/** xd 设置快照 */
export interface IdeXdevSettings {
	/** xd:// 传输开关（false 灰度回退现状） */
	enabled: boolean;
	/** 挂载设备文档模式（默认 catalog） */
	docsMode: XdevDocsMode;
	/** builtins 模式下按 glob 匹配内联的动态设备名单 */
	inlineDevices: string[];
}

/** 合法文档模式集合（畸形配置回退默认） */
const DOCS_MODES: ReadonlySet<string> = new Set(['inline', 'builtins', 'catalog']);

/**
 * 读取 xd 设置快照（畸形值逐项回退默认，不整体拒读）。
 * @returns 设置快照
 */
export function readIdeXdevSettings(): IdeXdevSettings {
	// info 设置快照挂在 IDE_YUNA_SETTINGS_STORE 根键的 agent 子域，不能按顶层点路径读取
	const agent = readIdeYunaAgentSettings();
	const rawEnabled = agent.xdevTools;
	const rawDocsMode = agent.xdevDocs;
	const rawInline = agent.xdevInlineDevices;
	// info 默认值取自注册表（单一真源）；未注册时回退内联约定
	const defaultEnabled = (lookupSetting('agent.xdevTools')?.default as boolean | undefined) ?? true;
	const defaultDocsMode = (lookupSetting('agent.xdevDocs')?.default as XdevDocsMode | undefined) ?? 'catalog';
	const defaultInline = (lookupSetting('agent.xdevInlineDevices')?.default as string[] | undefined) ?? [];
	return {
		// info 开关缺省/非布尔均视为开启（默认 true）
		enabled: typeof rawEnabled === 'boolean' ? rawEnabled : defaultEnabled,
		docsMode: typeof rawDocsMode === 'string' && DOCS_MODES.has(rawDocsMode) ? (rawDocsMode as XdevDocsMode) : defaultDocsMode,
		inlineDevices: Array.isArray(rawInline)
			? rawInline.filter((entry): entry is string => typeof entry === 'string')
			: defaultInline,
	};
}

/**
 * 写入 xd 传输开关（设置面板联动；翻转触发下一轮装配重建）。
 * @param enabled 开关值
 */
export function writeIdeXdevEnabled(enabled: boolean): void {
	const store = getIdeYunaSettingsStore();
	const current = store.get(StoreStorageKey.IdeYunaSettingsStore);
	const snapshot =
		current && typeof current === 'object' && !Array.isArray(current)
			? (current as Record<string, unknown>)
			: {};
	const currentAgent = snapshot.agent;
	const agent =
		currentAgent && typeof currentAgent === 'object' && !Array.isArray(currentAgent)
			? (currentAgent as Record<string, unknown>)
			: {};
	store.set(StoreStorageKey.IdeYunaSettingsStore, {
		...snapshot,
		agent: { ...agent, xdevTools: enabled },
	});
}
