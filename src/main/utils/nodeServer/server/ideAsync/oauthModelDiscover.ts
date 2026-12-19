/**
 * oauthModelDiscover — OAuth 提供商模型发现（settings:discoverProviderModels 的 OAuth 分支）
 *
 * OAuth 提供商（codex/claude/antigravity）的凭证无法通过标准 /models 端点鉴权
 * （x-api-key / ?key= / Bearer 均不被对应官方端点接受，直打必 401）；
 * 此处改走登录同口径的通道权威发现：
 * - codex：按 plan 静态表（planType 缺失时从 id_token claims 兜底）
 * - claude：静态全表
 * - antigravity：fetchAvailableModels 动态发现（走该提供商代理，与登录链路一致）
 */
import {
	discoverModelsForOAuthKind,
	type OAuthDiscoveryAuth,
	type OAuthDiscoveryKind,
} from '../../../aiRuntime/ide/chat/providerOAuthDiscovery';

/** 宽松提供商载荷（仅取 OAuth 判定与发现所需字段） */
export type OAuthDiscoverProviderPayload = {
	paradigm?: unknown;
	proxy?: unknown;
	codexAuth?: unknown;
	oauthAuth?: unknown;
};

/** 发现响应项 */
interface OAuthDiscoverModelItem {
	id: string;
	displayName: string;
	contextWindowTokens?: number;
	maxOutputTokens?: number;
}

/** 发现结果 */
export interface OAuthDiscoverResult {
	ok: boolean;
	models?: OAuthDiscoverModelItem[];
	message?: string;
	/** 兼容 RPC 响应形状的宽松索引（透传给上层 IdeSettingsActionsResp） */
	[key: string]: unknown;
}

/** 读取对象上的字符串字段（缺失/非法返回 undefined） */
function readStringField(record: unknown, key: string): string | undefined {
	if (!record || typeof record !== 'object') {
		return undefined;
	}
	const value = (record as Record<string, unknown>)[key];
	return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/** 判定提供商是否 OAuth 登录写入（codex 凭证独立字段，claude/antigravity 走 oauthAuth） */
export function resolveProviderOauthKind(
	provider: OAuthDiscoverProviderPayload,
): OAuthDiscoveryKind | null {
	if (provider.codexAuth && typeof provider.codexAuth === 'object') {
		return 'codex';
	}
	const oauthKind = readStringField(provider.oauthAuth, 'provider');
	if (oauthKind === 'claude' || oauthKind === 'antigravity') {
		return oauthKind;
	}
	return null;
}

/** 从凭证记录组装发现凭据（token + 可选 plan/project 上下文） */
function buildDiscoveryAuth(
	kind: OAuthDiscoveryKind,
	provider: OAuthDiscoverProviderPayload,
): OAuthDiscoveryAuth {
	const record = kind === 'codex' ? provider.codexAuth : provider.oauthAuth;
	const planType = readStringField(record, 'planType');
	const idToken = readStringField(record, 'idToken');
	const projectId = readStringField(record, 'projectId');
	return {
		accessToken: readStringField(record, 'accessToken') ?? '',
		...(planType ? { planType } : {}),
		...(idToken ? { idToken } : {}),
		...(projectId ? { projectId } : {}),
	};
}

/** 按 OAuth 通道发现模型（失败返回 ok:false + message，由 UI 透出） */
export async function discoverOAuthProviderModels(
	provider: OAuthDiscoverProviderPayload,
	kind: OAuthDiscoveryKind,
): Promise<OAuthDiscoverResult> {
	try {
		const auth = buildDiscoveryAuth(kind, provider);
		// info antigravity 动态发现走该提供商代理（与登录交换同链路）；codex/claude 为静态表无网络请求
		let discoveryFetch: typeof globalThis.fetch = globalThis.fetch;
		if (kind === 'antigravity') {
			const { resolveIdeProviderFetch } = await import(
				'../../../aiRuntime/ide/chat/ideProviderProxyStore'
			);
			discoveryFetch = await resolveIdeProviderFetch(
				provider.proxy,
				globalThis.fetch,
				typeof provider.paradigm === 'string' && provider.paradigm.trim()
					? provider.paradigm.trim()
					: undefined,
			);
		}
		const discovered = await discoverModelsForOAuthKind(kind, auth, discoveryFetch);
		const models = discovered
			.filter((model) => typeof model.id === 'string' && model.id.trim().length > 0)
			.map((model) => ({
				id: model.id.trim(),
				displayName: (model.displayName ?? '').trim() || model.id.trim(),
				...(model.contextWindowTokens != null
					? { contextWindowTokens: model.contextWindowTokens }
					: {}),
				...(model.maxOutputTokens != null
					? { maxOutputTokens: model.maxOutputTokens }
					: {}),
			}));
		return { ok: true, models };
	} catch (err) {
		return { ok: false, message: err instanceof Error ? err.message : String(err) };
	}
}
