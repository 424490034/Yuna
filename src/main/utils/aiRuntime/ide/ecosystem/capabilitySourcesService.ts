/**
 * 能力源聚合服务：组合各来源扫描结果并按 user/workspace/plugin/legacy 分组。
 * 只读聚合，不修改磁盘；启停状态由设置域覆盖表决定。
 */
import { StoreStorageKey } from '../../../../consts';
import { getIdeYunaSettingsStore } from '../chat/ideYunaSettingsStore';
import {
	groupCapabilitySourceEntries,
	isCapabilitySourceEnabled,
	normalizeCapabilitySourceOverrides,
	type CapabilitySourceEntry,
	type CapabilitySourceGroup,
	type CapabilitySourceOverrides,
} from '../../../../../shared/ide/capabilitySources';
import {
	collectEcosystemSources,
	collectHookSources,
	collectMcpSources,
	collectRuleSources,
} from './capabilitySourcesScanCore';

/** 能力源快照 */
export interface CapabilitySourceSnapshot {
	/** 生成时间 */
	generatedAt: number;
	/** 按来源分组 */
	groups: CapabilitySourceGroup[];
	/** 扫描错误 */
	errors: string[];
}

/** 聚合全部能力源条目（纯聚合入口，便于替身注入测试） */
export function buildCapabilitySourceSnapshot(
	entries: readonly CapabilitySourceEntry[],
	rawOverrides: unknown,
	errors: string[] = [],
): CapabilitySourceSnapshot {
	const overrides = normalizeCapabilitySourceOverrides(rawOverrides);
	return {
		generatedAt: Date.now(),
		groups: groupCapabilitySourceEntries(entries, overrides),
		errors,
	};
}

/** 采集真实能力源快照 */
export async function collectCapabilitySources(
	workspaceRoot: string | null,
	rawOverrides: unknown,
): Promise<CapabilitySourceSnapshot> {
	const errors: string[] = [];
	const [rules, ecosystemEntries, hooks, mcp] = await Promise.all([
		collectRuleSources(workspaceRoot, errors),
		collectEcosystemSources(workspaceRoot, errors),
		collectHookSources(workspaceRoot, errors),
		collectMcpSources(errors),
	]);
	return buildCapabilitySourceSnapshot(
		[...rules, ...ecosystemEntries, ...hooks, ...mcp],
		rawOverrides,
		errors,
	);
}

/** 从设置存储读取来源启停覆盖（主进程注入过滤共用） */
export function readCapabilitySourceOverridesFromSettings(): CapabilitySourceOverrides {
	try {
		const snapshot = getIdeYunaSettingsStore().get(
			StoreStorageKey.IdeYunaSettingsStore,
		) as { agent?: { capabilitySourceOverrides?: unknown } } | undefined;
		return normalizeCapabilitySourceOverrides(
			snapshot?.agent?.capabilitySourceOverrides,
		);
	} catch {
		return {};
	}
}

/** 来源当前是否启用（实时读取设置，注入过滤快捷入口） */
export function isCapabilitySourceEnabledNow(
	source: 'user' | 'workspace' | 'plugin' | 'legacy',
): boolean {
	return isCapabilitySourceEnabled(
		readCapabilitySourceOverridesFromSettings(),
		source,
	);
}
