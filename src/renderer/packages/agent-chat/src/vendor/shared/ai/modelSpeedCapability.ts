/**
 * 模型速度能力投影纯函数。
 * 由提供商请求范式 / OAuth 形态解析服务等级族，并给出该族可用的提及速度；
 * 族未知返回 undefined（调用方按“全部允许”处理，行为不变）。无 IO、无宿主依赖。
 */

/** 提及速度取值（按补全顺序） */
export const MODEL_SPEED_IDS = ['fast', 'ultrafast', 'slow', 'std'] as const;

/** 提及速度类型 */
export type ModelSpeedId = (typeof MODEL_SPEED_IDS)[number];

/** 服务等级供应商族 */
export type ModelSpeedFamily = 'openai' | 'anthropic' | 'google';

/** OAuth 登录形态（codex 走 openai-responses，其余保留范式协议） */
export type ProviderOauthKind = 'codex' | 'claude' | 'antigravity';

/** 各供应商族默认可用速度（族能力基线，供能力投影与请求侧共用） */
const SUPPORTED_SPEEDS_BY_FAMILY: Readonly<Record<ModelSpeedFamily, readonly ModelSpeedId[]>> = {
	openai: ['fast', 'ultrafast', 'slow', 'std'],
	anthropic: ['fast', 'std'],
	google: ['fast', 'slow', 'std'],
};

/** 速度能力来源：提供商范式与可选的 OAuth 凭证 */
export interface ProviderSpeedSource {
	/** 提供商请求范式（openai-compatible / anthropic / gemini） */
	paradigm?: string;
	/** codex OAuth 凭证（存在即按 codex 后端路由） */
	codexAuth?: unknown;
	/** claude / antigravity OAuth 凭证（读取其 provider 形态） */
	oauthAuth?: unknown;
}

/** 判定对象是否可读取字段 */
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null;
}

/** 由提供商凭证解析 OAuth 登录形态（缺省返回 undefined） */
export function resolveProviderOauthKind(source: ProviderSpeedSource): ProviderOauthKind | undefined {
	if (isRecord(source.codexAuth)) {
		return 'codex';
	}
	if (isRecord(source.oauthAuth)) {
		const kind = source.oauthAuth.provider;
		if (kind === 'codex' || kind === 'claude' || kind === 'antigravity') {
			return kind;
		}
	}
	return undefined;
}

/** 范式 + OAuth 形态 → API 协议（与运行时协议映射一致；未知范式返回 undefined） */
export function resolveProviderApiProtocol(input: {
	paradigm?: string;
	oauthKind?: ProviderOauthKind;
}): string | undefined {
	if (input.oauthKind === 'codex') {
		return 'openai-responses';
	}
	switch (input.paradigm) {
		case 'anthropic':
			return 'anthropic-messages';
		case 'gemini':
			return 'google-gemini';
		case 'openai-compatible':
			return 'openai-completions';
		default:
			return undefined;
	}
}

/** API 协议 → 服务等级族（无控制面返回 undefined） */
export function resolveModelSpeedFamily(apiProtocol: string | undefined): ModelSpeedFamily | undefined {
	if (apiProtocol === 'openai-completions' || apiProtocol === 'openai-responses') {
		return 'openai';
	}
	if (apiProtocol === 'anthropic-messages') {
		return 'anthropic';
	}
	if (apiProtocol === 'google-gemini') {
		return 'google';
	}
	return undefined;
}

/** 族默认可用速度；族未知返回 undefined（表示全允许） */
export function supportedModelSpeedIds(
	family: ModelSpeedFamily | undefined,
): readonly ModelSpeedId[] | undefined {
	return family ? SUPPORTED_SPEEDS_BY_FAMILY[family] : undefined;
}

/** 由提供商来源直接投影可用速度；来源缺失或范式未知返回 undefined（全允许） */
export function projectModelSupportedSpeeds(
	source: ProviderSpeedSource | undefined,
): readonly ModelSpeedId[] | undefined {
	if (!source) {
		return undefined;
	}
	const family = resolveModelSpeedFamily(
		resolveProviderApiProtocol({
			paradigm: source.paradigm,
			oauthKind: resolveProviderOauthKind(source),
		}),
	);
	return supportedModelSpeedIds(family);
}
