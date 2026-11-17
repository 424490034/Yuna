/**
 * 能力源聚合服务：组合各来源扫描结果并按 user/workspace/plugin/legacy 分组。
 * 只读聚合，不修改磁盘；启停状态由设置域覆盖表决定。
 */
import { StoreStorageKey } from '../../../../consts';
import { getIdeYunaSettingsStore } from '../chat/ideYunaSettingsStore';
import {
	CAPABILITY_SOURCE_IDS,
	groupCapabilitySourceEntries,
	isCapabilitySourceEnabled,
	normalizeCapabilitySourceOverrides,
	type CapabilitySourceEntry,
	type CapabilitySourceGroup,
	type CapabilitySourceId,
	type CapabilitySourceOverrides,
} from '../../../../../shared/ide/capabilitySources';
import {
	normalizeSkillProviderOverrides,
	type SkillProviderOverrides,
} from '../../../../../shared/ide/skillProviders';
import {
	resolveCapabilityAvailability,
	type CapabilityAvailabilityState,
	type CapabilityProbeResult,
} from '../../core/capabilityAvailabilityCore';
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
	/** 各来源可用性四态 */
	availability: Record<CapabilitySourceId, CapabilityAvailabilityState>;
}

/** 带探测结果的能力源快照入参 */
export interface CapabilitySourceSnapshotInput {
	/** 条目集合 */
	entries: readonly CapabilitySourceEntry[];
	/** 原始来源覆盖表 */
	rawOverrides: unknown;
	/** 扫描错误 */
	errors?: string[];
	/** 各来源最近一次探测结果；缺省表示未探测 */
	probes?: Partial<Record<CapabilitySourceId, CapabilityProbeResult | null>>;
}

/** 计算各来源可用性四态 */
function resolveSourceAvailability(
	overrides: CapabilitySourceOverrides | undefined,
	probes: CapabilitySourceSnapshotInput['probes'],
): Record<CapabilitySourceId, CapabilityAvailabilityState> {
	const availability = {} as Record<CapabilitySourceId, CapabilityAvailabilityState>;
	for (const source of CAPABILITY_SOURCE_IDS) {
		availability[source] = resolveCapabilityAvailability({
			enabled: isCapabilitySourceEnabled(overrides, source),
			probe: probes?.[source] ?? null,
		});
	}
	return availability;
}

/** 聚合全部能力源条目与探测状态（纯聚合入口，便于替身注入测试） */
export function buildCapabilitySourceSnapshotWithProbes(
	input: CapabilitySourceSnapshotInput,
): CapabilitySourceSnapshot {
	const overrides = normalizeCapabilitySourceOverrides(input.rawOverrides);
	return {
		generatedAt: Date.now(),
		groups: groupCapabilitySourceEntries(input.entries, overrides),
		errors: input.errors ?? [],
		availability: resolveSourceAvailability(overrides, input.probes),
	};
}

/** 聚合全部能力源条目（纯聚合入口，便于替身注入测试） */
export function buildCapabilitySourceSnapshot(
	entries: readonly CapabilitySourceEntry[],
	rawOverrides: unknown,
	errors: string[] = [],
): CapabilitySourceSnapshot {
	return buildCapabilitySourceSnapshotWithProbes({ entries, rawOverrides, errors });
}

/** 按扫描分组生成来源探测结果（任一子扫描失败即视为该来源探测失败） */
function buildScanProbes(
	groups: ReadonlyArray<{ errors: string[]; sources: readonly CapabilitySourceId[] }>,
): Partial<Record<CapabilitySourceId, CapabilityProbeResult>> {
	const probes: Partial<Record<CapabilitySourceId, CapabilityProbeResult>> = {};
	for (const group of groups) {
		const failed = group.errors.length > 0;
		const probe: CapabilityProbeResult = failed
			? { ok: false, ...(group.errors[0] ? { reason: group.errors[0] } : {}) }
			: { ok: true, available: true };
		for (const source of group.sources) {
			const existing = probes[source];
			// info 任一子扫描失败即保留失败态；只有成功结果可覆盖成功结果
			if (!existing || (existing.ok && failed)) {
				probes[source] = probe;
			}
		}
	}
	return probes;
}

/**
 * 采集真实能力源快照
 * @param workspaceRoot 工作区根
 * @param rawOverrides 能力源启停覆盖（原始值）
 * @param rawProviderOverrides 技能 provider 启停覆盖（原始值）
 */
export async function collectCapabilitySources(
	workspaceRoot: string | null,
	rawOverrides: unknown,
	rawProviderOverrides?: unknown,
): Promise<CapabilitySourceSnapshot> {
	const ruleErrors: string[] = [];
	const ecosystemErrors: string[] = [];
	const hookErrors: string[] = [];
	const mcpErrors: string[] = [];
	const providerOverrides = normalizeSkillProviderOverrides(
		rawProviderOverrides ?? readSkillProviderOverridesFromSettings(),
	);
	const capabilityOverrides = normalizeCapabilitySourceOverrides(rawOverrides);
	const [rules, ecosystemEntries, hooks, mcp] = await Promise.all([
		collectRuleSources(workspaceRoot, ruleErrors),
		collectEcosystemSources({
			workspaceRoot,
			errors: ecosystemErrors,
			providerOverrides,
			capabilityOverrides,
		}),
		collectHookSources(workspaceRoot, hookErrors),
		collectMcpSources(mcpErrors),
	]);
	const errors = [...ruleErrors, ...ecosystemErrors, ...hookErrors, ...mcpErrors];
	const probes = buildScanProbes([
		{ errors: ruleErrors, sources: ['user', 'workspace', 'legacy'] },
		{ errors: ecosystemErrors, sources: ['user', 'workspace', 'plugin', 'legacy'] },
		{ errors: hookErrors, sources: ['workspace'] },
		{ errors: mcpErrors, sources: ['user', 'plugin', 'legacy'] },
	]);
	return buildCapabilitySourceSnapshotWithProbes({
		entries: [...rules, ...ecosystemEntries, ...hooks, ...mcp],
		rawOverrides,
		errors,
		probes,
	});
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

/** 从设置存储读取技能 provider 启停覆盖（非法值归一丢弃） */
export function readSkillProviderOverridesFromSettings(): SkillProviderOverrides {
	try {
		const snapshot = getIdeYunaSettingsStore().get(
			StoreStorageKey.IdeYunaSettingsStore,
		) as { agent?: { skillProviderOverrides?: unknown } } | undefined;
		return normalizeSkillProviderOverrides(
			snapshot?.agent?.skillProviderOverrides,
		);
	} catch {
		return {};
	}
}
