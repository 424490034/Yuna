/**
 * 技能 provider（细粒度来源）契约：来源标识、冲突优先级与启停判定。
 *
 * 能力源（user/workspace/plugin/legacy）负责整类启停；provider 在其内部再细分，
 * 让 `.yuna`、`.claude`、`.cursor`、`.opencode` 等来源可以独立开关而不互相牵连。
 */

import {
	CAPABILITY_SOURCE_IDS,
	isCapabilitySourceEnabled,
	type CapabilitySourceId,
	type CapabilitySourceOverrides,
} from './capabilitySources';

/** 技能 provider 标识（比能力源更细的来源粒度） */
export const SKILL_PROVIDER_IDS = [
	'workspace',
	'managed',
	'user',
	'claude',
	'cursor',
	'opencode',
	'plugin',
	'openclaw',
	'builtin',
	'codex',
	'agents',
	'github',
	'claude-plugins',
	'skillshare',
] as const;

/** 技能 provider 类型 */
export type SkillProviderId = (typeof SKILL_PROVIDER_IDS)[number];

/** provider 归属的能力源（沿用整源启停覆盖） */
export const SKILL_PROVIDER_CAPABILITY_SOURCE: Readonly<
	Record<SkillProviderId, CapabilitySourceId>
> = Object.freeze({
	workspace: 'workspace',
	managed: 'workspace',
	user: 'user',
	claude: 'legacy',
	cursor: 'legacy',
	opencode: 'legacy',
	plugin: 'plugin',
	openclaw: 'plugin',
	builtin: 'legacy',
	codex: 'legacy',
	agents: 'workspace',
	github: 'workspace',
	'claude-plugins': 'legacy',
	skillshare: 'workspace',
});

/** 同名技能冲突优先级（数值越小越优先） */
export const SKILL_PROVIDER_PRIORITY: Readonly<Record<SkillProviderId, number>> =
	Object.freeze({
		workspace: 0,
		user: 10,
		claude: 20,
		cursor: 30,
		opencode: 40,
		plugin: 50,
		openclaw: 55,
		builtin: 60,
		// info 受管技能为自动生成产物，入场最末：同名手写/内置技能恒胜
		managed: 70,
		// info 多源发现目录：按安装/生态来源落到 authored 与 builtin 之间
		skillshare: 12,
		agents: 25,
		codex: 26,
		github: 36,
		'claude-plugins': 65,
	});

/** 未登记 provider 的优先级（低于全部已知来源，且不禁用） */
export const UNKNOWN_SKILL_PROVIDER_PRIORITY = 90;

/** provider 启停覆盖（false=禁用，缺省启用） */
export type SkillProviderOverrides = Partial<Record<SkillProviderId, boolean>>;

/** provider 启停判定入参 */
export interface SkillProviderEnableInput {
	/** provider 标识（未登记时按启用处理） */
	provider?: string;
	/** provider 级覆盖 */
	overrides?: SkillProviderOverrides;
	/** 能力源级覆盖（粗粒度优先关闭） */
	capabilityOverrides?: CapabilitySourceOverrides;
}

/** 判定值是否为已登记 provider */
export function isSkillProviderId(value: unknown): value is SkillProviderId {
	return (
		typeof value === 'string' &&
		(SKILL_PROVIDER_IDS as readonly string[]).includes(value)
	);
}

/** 归一化 provider 启停覆盖（仅保留已登记 provider 的布尔值） */
export function normalizeSkillProviderOverrides(
	raw: unknown,
): SkillProviderOverrides {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return {};
	}
	const input = raw as Record<string, unknown>;
	const out: SkillProviderOverrides = {};
	for (const provider of SKILL_PROVIDER_IDS) {
		const value = input[provider];
		if (typeof value === 'boolean') {
			out[provider] = value;
		}
	}
	return out;
}

/**
 * 判定 provider 是否启用。
 *
 * 规则：能力源整源关闭优先；未登记 provider fail-open（可见可用），
 * 仅在显式 provider 覆盖为 false 时禁用。
 */
export function isSkillProviderEnabled(input: SkillProviderEnableInput): boolean {
	const provider = input.provider;
	if (!isSkillProviderId(provider)) {
		return true;
	}
	if (input.overrides?.[provider] === false) {
		return false;
	}
	const source = SKILL_PROVIDER_CAPABILITY_SOURCE[provider];
	return isCapabilitySourceEnabled(input.capabilityOverrides, source);
}

/** 解析 provider 冲突优先级（未登记 provider 走兜底档） */
export function resolveSkillProviderPriority(provider?: string): number {
	return isSkillProviderId(provider)
		? SKILL_PROVIDER_PRIORITY[provider]
		: UNKNOWN_SKILL_PROVIDER_PRIORITY;
}

/** 生成启停覆盖签名（缓存键与变更探测用） */
export function buildSkillProviderOverrideSignature(
	overrides: SkillProviderOverrides | undefined,
): string {
	return SKILL_PROVIDER_IDS.map(
		(provider) => `${provider}:${overrides?.[provider] === false ? 0 : 1}`,
	).join('|');
}

/** 生成能力源覆盖签名（缓存键与变更探测用） */
export function buildCapabilitySourceOverrideSignature(
	overrides: CapabilitySourceOverrides | undefined,
): string {
	return CAPABILITY_SOURCE_IDS.map(
		(source) => `${source}:${overrides?.[source] === false ? 0 : 1}`,
	).join('|');
}
