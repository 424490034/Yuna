export type ProviderIdentityPreset =
	| 'yuna-default'
	| 'antigravity'
	| 'claude-code'
	| 'codex'
	| 'opencode'
	| 'custom'
	| 'inherit';

/** 额外请求头（custom 预设追加发送） */
export type ProviderIdentityExtraHeader = {
	id: string;
	name: string;
	value: string;
};

export type ProviderIdentitySettings = {
	preset?: ProviderIdentityPreset;
	userAgentProduct?: string;
	entrypoint?: string;
	/** x-app 头的 key 名（仅 custom 预设消费） */
	appHeaderName?: string;
	appHeaderValue?: string;
	/** x-client-app 头的 key 名（仅 custom 预设消费） */
	clientAppHeaderName?: string;
	clientAppValue?: string;
	/** 会话头 key 名（仅 custom 预设消费；其余预设由指纹固定） */
	sessionHeaderName?: string;
	systemPromptPrefix?: string;
	/** 任意追加请求头（仅 custom 预设消费） */
	extraHeaders?: ProviderIdentityExtraHeader[];
	/** 流式请求是否携带 stream_options.include_usage（仅 opencode 预设消费） */
	streamIncludeUsage?: boolean;
};

export type ResolvedProviderIdentitySettings = {
	preset: ProviderIdentityPreset;
	userAgentMode: 'generic' | 'antigravity' | 'claude-code' | 'codex' | 'opencode';
	userAgentProduct: string;
	entrypoint: string;
	appHeaderName: string;
	appHeaderValue: string;
	clientAppHeaderName: string;
	clientAppValue: string;
	sessionHeaderName: string;
	systemPromptPrefix: string;
	anthropicMetadataMode: 'async' | 'claude-code';
	/** Optional value for the upstream `originator` header (used by Codex). */
	originatorHeaderValue?: string;
	/** 追加请求头（custom 预设；其余预设恒空） */
	extraHeaders: ProviderIdentityExtraHeader[];
	/** 流式请求是否携带 stream_options.include_usage（非 opencode 预设恒 true） */
	streamIncludeUsage: boolean;
};

/** x-app 头默认 key 名 */
export const DEFAULT_APP_HEADER_NAME = 'x-app';
/** x-client-app 头默认 key 名 */
export const DEFAULT_CLIENT_APP_HEADER_NAME = 'x-client-app';

export const PROVIDER_IDENTITY_VERSION_PREVIEW = '<version>';
export const PROVIDER_IDENTITY_SESSION_PREVIEW = '<runtime-session-id>';
export const PROVIDER_IDENTITY_DEVICE_ID_PREVIEW = '<device-id>';

export const CLAUDE_CODE_EMULATED_VERSION = '2.1.63';
export const CODEX_EMULATED_VERSION = '0.118.0';
export const ANTIGRAVITY_EMULATED_VERSION = '1.21.9';
/** OpenCode CLI 模拟版本（OpenCode Go 网关指纹用） */
export const OPENCODE_EMULATED_VERSION = '1.18.31';
/** OpenCode 客户端标识（x-opencode-client 头值） */
export const OPENCODE_CLIENT = 'cli';
/** OpenCode 项目标识（x-opencode-project 头值） */
export const OPENCODE_DEFAULT_PROJECT_ID = 'global';
/**
 * CLIProxyAPI's Codex executor defaults to the Codex TUI fingerprint:
 * `codex-tui/0.118.0 (...)` plus `Originator: codex-tui`.
 */
export const CODEX_ORIGINATOR = 'codex-tui';
export const ANTIGRAVITY_USER_AGENT = `antigravity/${ANTIGRAVITY_EMULATED_VERSION} darwin/arm64`;

const ASYNC_DEFAULT_IDENTITY: ResolvedProviderIdentitySettings = {
	preset: 'yuna-default',
	userAgentMode: 'generic',
	userAgentProduct: 'yuna-ide',
	entrypoint: 'desktop',
	appHeaderName: DEFAULT_APP_HEADER_NAME,
	appHeaderValue: 'desktop',
	clientAppHeaderName: DEFAULT_CLIENT_APP_HEADER_NAME,
	clientAppValue: 'yuna-ide',
	sessionHeaderName: 'X-Yuna-Session-Id',
	systemPromptPrefix: 'You are Yuna, the AI coding assistant running inside coding agent.',
	anthropicMetadataMode: 'async',
	extraHeaders: [],
	streamIncludeUsage: true,
};

const CLAUDE_CODE_IDENTITY: ResolvedProviderIdentitySettings = {
	preset: 'claude-code',
	userAgentMode: 'claude-code',
	userAgentProduct: 'claude-cli',
	entrypoint: 'cli',
	appHeaderName: DEFAULT_APP_HEADER_NAME,
	appHeaderValue: 'cli',
	clientAppHeaderName: DEFAULT_CLIENT_APP_HEADER_NAME,
	clientAppValue: '',
	sessionHeaderName: 'X-Claude-Code-Session-Id',
	systemPromptPrefix: "You are Claude Code, Anthropic's official CLI for Claude.",
	anthropicMetadataMode: 'claude-code',
	extraHeaders: [],
	streamIncludeUsage: true,
};

const CODEX_IDENTITY: ResolvedProviderIdentitySettings = {
	preset: 'codex',
	userAgentMode: 'codex',
	userAgentProduct: CODEX_ORIGINATOR,
	entrypoint: 'cli',
	// CLIProxyAPI's Codex executor doesn't send `x-app` / `x-client-app`. We keep these fields
	// because they're required by the shared shape, but leave them blank so
	// the identity-headers builder skips them.
	appHeaderName: DEFAULT_APP_HEADER_NAME,
	appHeaderValue: '',
	clientAppHeaderName: DEFAULT_CLIENT_APP_HEADER_NAME,
	clientAppValue: '',
	// CLIProxyAPI sets Session_id on Mac-like Codex-TUI requests at runtime;
	// this shared preset leaves the generic session header empty.
	sessionHeaderName: '',
	systemPromptPrefix:
		'You are a coding agent running in the Codex CLI, a terminal-based coding assistant. Codex CLI is an open source project led by OpenAI. You are expected to be precise, safe, and helpful.',
	anthropicMetadataMode: 'async',
	originatorHeaderValue: CODEX_ORIGINATOR,
	extraHeaders: [],
	streamIncludeUsage: true,
};

const ANTIGRAVITY_IDENTITY: ResolvedProviderIdentitySettings = {
	preset: 'antigravity',
	userAgentMode: 'antigravity',
	userAgentProduct: 'antigravity',
	entrypoint: 'desktop',
	appHeaderName: DEFAULT_APP_HEADER_NAME,
	appHeaderValue: '',
	clientAppHeaderName: DEFAULT_CLIENT_APP_HEADER_NAME,
	clientAppValue: '',
	sessionHeaderName: '',
	systemPromptPrefix:
		'You are Antigravity, a powerful agentic AI coding assistant designed by the Google Deepmind team working on Advanced Agentic Coding.',
	anthropicMetadataMode: 'async',
	extraHeaders: [],
	streamIncludeUsage: true,
};

const OPENCODE_IDENTITY: ResolvedProviderIdentitySettings = {
	preset: 'opencode',
	userAgentMode: 'opencode',
	userAgentProduct: 'opencode',
	entrypoint: 'desktop',
	// OpenCode Go 网关仅要求自识别 UA 与 x-opencode-session，无 x-app / x-client-app / originator
	appHeaderName: DEFAULT_APP_HEADER_NAME,
	appHeaderValue: '',
	clientAppHeaderName: DEFAULT_CLIENT_APP_HEADER_NAME,
	clientAppValue: '',
	sessionHeaderName: 'x-opencode-session',
	systemPromptPrefix: 'You are OpenCode, an open source AI coding agent.',
	anthropicMetadataMode: 'async',
	extraHeaders: [],
	streamIncludeUsage: true,
};

function cleanToken(value: unknown, fallback: string): string {
	const raw = typeof value === 'string' ? value.trim() : '';
	return raw || fallback;
}

/** HTTP 头名合法性（RFC token 字符集；非法名会被底层 HTTP 栈拒绝整个请求） */
function isValidHeaderName(name: string): boolean {
	return /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(name);
}

/** 头名净化：空值或含非法字符时回退默认 */
function normalizeHeaderName(value: unknown, fallback: string): string {
	const name = cleanToken(value, fallback);
	return isValidHeaderName(name) ? name : fallback;
}

/** 额外请求头净化：丢弃空名/非法名条目，名字与值去首尾空白 */
function sanitizeExtraHeaders(raw?: ProviderIdentityExtraHeader[]): ProviderIdentityExtraHeader[] {
	if (!Array.isArray(raw)) {
		return [];
	}
	return raw
		.map((item, index) => ({
			id: cleanToken(item?.id, `extra-header-${index}`),
			name: typeof item?.name === 'string' ? item.name.trim() : '',
			value: typeof item?.value === 'string' ? item.value.trim() : '',
		}))
		.filter((item) => item.name.length > 0 && isValidHeaderName(item.name));
}

function isPreset(value: unknown): value is ProviderIdentityPreset {
	return (
		value === 'yuna-default' ||
		value === 'antigravity' ||
		value === 'claude-code' ||
		value === 'codex' ||
		value === 'opencode' ||
		value === 'custom' ||
		value === 'inherit'
	);
}

function inferPreset(raw?: ProviderIdentitySettings | null): ProviderIdentityPreset {
	if (isPreset(raw?.preset)) {
		return raw.preset;
	}
	const legacyValues = {
		userAgentProduct: cleanToken(raw?.userAgentProduct, ASYNC_DEFAULT_IDENTITY.userAgentProduct),
		entrypoint: cleanToken(raw?.entrypoint, ASYNC_DEFAULT_IDENTITY.entrypoint),
		appHeaderValue: cleanToken(raw?.appHeaderValue, ASYNC_DEFAULT_IDENTITY.appHeaderValue),
		clientAppValue: cleanToken(raw?.clientAppValue, ASYNC_DEFAULT_IDENTITY.clientAppValue),
		systemPromptPrefix: cleanToken(raw?.systemPromptPrefix, ASYNC_DEFAULT_IDENTITY.systemPromptPrefix),
	};
	const matchesYunaDefault =
		legacyValues.userAgentProduct === ASYNC_DEFAULT_IDENTITY.userAgentProduct &&
		legacyValues.entrypoint === ASYNC_DEFAULT_IDENTITY.entrypoint &&
		legacyValues.appHeaderValue === ASYNC_DEFAULT_IDENTITY.appHeaderValue &&
		legacyValues.clientAppValue === ASYNC_DEFAULT_IDENTITY.clientAppValue &&
		legacyValues.systemPromptPrefix === ASYNC_DEFAULT_IDENTITY.systemPromptPrefix;
	if (matchesYunaDefault) {
		return 'yuna-default';
	}
	const matchesClaudeCode =
		legacyValues.userAgentProduct === CLAUDE_CODE_IDENTITY.userAgentProduct &&
		legacyValues.entrypoint === CLAUDE_CODE_IDENTITY.entrypoint &&
		legacyValues.appHeaderValue === CLAUDE_CODE_IDENTITY.appHeaderValue &&
		legacyValues.clientAppValue === CLAUDE_CODE_IDENTITY.clientAppValue &&
		legacyValues.systemPromptPrefix === CLAUDE_CODE_IDENTITY.systemPromptPrefix;
	if (matchesClaudeCode) {
		return 'claude-code';
	}
	const matchesAntigravity =
		legacyValues.userAgentProduct === ANTIGRAVITY_IDENTITY.userAgentProduct &&
		legacyValues.entrypoint === ANTIGRAVITY_IDENTITY.entrypoint &&
		legacyValues.appHeaderValue === ANTIGRAVITY_IDENTITY.appHeaderValue &&
		legacyValues.clientAppValue === ANTIGRAVITY_IDENTITY.clientAppValue &&
		legacyValues.systemPromptPrefix === ANTIGRAVITY_IDENTITY.systemPromptPrefix;
	if (matchesAntigravity) {
		return 'antigravity';
	}
	const matchesCodex =
		legacyValues.userAgentProduct === CODEX_IDENTITY.userAgentProduct &&
		legacyValues.entrypoint === CODEX_IDENTITY.entrypoint &&
		legacyValues.appHeaderValue === CODEX_IDENTITY.appHeaderValue &&
		legacyValues.clientAppValue === CODEX_IDENTITY.clientAppValue &&
		legacyValues.systemPromptPrefix === CODEX_IDENTITY.systemPromptPrefix;
	if (matchesCodex) {
		return 'codex';
	}
	return 'custom';
}

export function defaultProviderIdentitySettings(): ProviderIdentitySettings {
	return {
		preset: 'claude-code',
		userAgentProduct: CLAUDE_CODE_IDENTITY.userAgentProduct,
		entrypoint: CLAUDE_CODE_IDENTITY.entrypoint,
		appHeaderValue: CLAUDE_CODE_IDENTITY.appHeaderValue,
		clientAppValue: CLAUDE_CODE_IDENTITY.clientAppValue,
		systemPromptPrefix: CLAUDE_CODE_IDENTITY.systemPromptPrefix,
	};
}

export function resolveProviderIdentitySettings(
	raw?: ProviderIdentitySettings | null
): ResolvedProviderIdentitySettings {
	const preset = inferPreset(raw);
	if (preset === 'claude-code') {
		return { ...CLAUDE_CODE_IDENTITY };
	}
	if (preset === 'antigravity') {
		return { ...ANTIGRAVITY_IDENTITY };
	}
	if (preset === 'codex') {
		return { ...CODEX_IDENTITY };
	}
	if (preset === 'opencode') {
		// 仅 opencode 预设消费用户开关：显式 false 时关闭用量上报，缺省恒开启
		return { ...OPENCODE_IDENTITY, streamIncludeUsage: raw?.streamIncludeUsage !== false };
	}
	if (preset === 'custom') {
		return {
			preset,
			userAgentMode: 'generic',
			userAgentProduct: cleanToken(raw?.userAgentProduct, ASYNC_DEFAULT_IDENTITY.userAgentProduct),
			entrypoint: cleanToken(raw?.entrypoint, ASYNC_DEFAULT_IDENTITY.entrypoint),
			appHeaderName: normalizeHeaderName(raw?.appHeaderName, DEFAULT_APP_HEADER_NAME),
			appHeaderValue: cleanToken(raw?.appHeaderValue, ASYNC_DEFAULT_IDENTITY.appHeaderValue),
			clientAppHeaderName: normalizeHeaderName(raw?.clientAppHeaderName, DEFAULT_CLIENT_APP_HEADER_NAME),
			clientAppValue: cleanToken(raw?.clientAppValue, ASYNC_DEFAULT_IDENTITY.clientAppValue),
			sessionHeaderName: normalizeHeaderName(raw?.sessionHeaderName, ASYNC_DEFAULT_IDENTITY.sessionHeaderName),
			systemPromptPrefix: cleanToken(raw?.systemPromptPrefix, ASYNC_DEFAULT_IDENTITY.systemPromptPrefix),
			anthropicMetadataMode: 'async',
			extraHeaders: sanitizeExtraHeaders(raw?.extraHeaders),
			streamIncludeUsage: true,
		};
	}
	return { ...ASYNC_DEFAULT_IDENTITY };
}

/**
 * Resolve the effective identity for a per-provider override falling back to global.
 *
 * - If `override` is undefined or its `preset` is `'inherit'`, return the global resolution.
 * - Otherwise, resolve the override directly.
 */
export function resolveProviderIdentityWithOverride(
	global: ProviderIdentitySettings | null | undefined,
	override: ProviderIdentitySettings | null | undefined
): ResolvedProviderIdentitySettings {
	if (!override || override.preset === 'inherit' || override.preset === undefined) {
		return resolveProviderIdentitySettings(global);
	}
	return resolveProviderIdentitySettings(override);
}

/** 按预设重建身份设置（切换预设时以该预设规范字段重置，丢弃上个预设残留字段；custom 保留可编辑字段与额外头） */
export function applyProviderIdentityPreset(
	current: ProviderIdentitySettings,
	preset: ProviderIdentityPreset
): ProviderIdentitySettings {
	const identity = resolveProviderIdentitySettings({ ...current, preset });
	const canonical: ProviderIdentitySettings = {
		preset,
		userAgentProduct: identity.userAgentProduct,
		entrypoint: identity.entrypoint,
		appHeaderValue: identity.appHeaderValue,
		clientAppValue: identity.clientAppValue,
		systemPromptPrefix: identity.systemPromptPrefix,
	};
	if (preset !== 'custom') {
		// 非 custom 预设重建时用量上报开关重置为开启（缺省行为）
		return { ...canonical, streamIncludeUsage: true };
	}
	return {
		...canonical,
		appHeaderName: current.appHeaderName,
		clientAppHeaderName: current.clientAppHeaderName,
		sessionHeaderName: current.sessionHeaderName,
		extraHeaders: current.extraHeaders ?? [],
		// custom 预设保留当前开关值（切回 opencode 时再由用户显式决定）
		streamIncludeUsage: current.streamIncludeUsage,
	};
}

export function providerIdentityPresetOptions(): Array<{
	id: ProviderIdentityPreset;
	userAgentMode: 'generic' | 'antigravity' | 'claude-code' | 'codex' | 'opencode';
	label: string;
}> {
	return [
		{ id: 'yuna-default', userAgentMode: 'generic', label: 'Yuna' },
		{ id: 'claude-code', userAgentMode: 'claude-code', label: 'Claude Code' },
		{ id: 'codex', userAgentMode: 'codex', label: 'Codex CLI' },
		{ id: 'antigravity', userAgentMode: 'antigravity', label: 'Antigravity' },
		{ id: 'opencode', userAgentMode: 'opencode', label: 'OpenCode' },
		{ id: 'custom', userAgentMode: 'generic', label: 'Custom' },
	];
}

export function formatResolvedProviderIdentityUserAgent(
	settings: ResolvedProviderIdentitySettings,
	version = PROVIDER_IDENTITY_VERSION_PREVIEW,
	_opts?: { claudeCodeUserType?: string }
): string {
	if (settings.userAgentMode === 'claude-code') {
		// CLIProxyAPI default Claude Code fingerprint.
		return `claude-cli/${CLAUDE_CODE_EMULATED_VERSION} (external, cli)`;
	}
	if (settings.userAgentMode === 'codex') {
		return `${CODEX_ORIGINATOR}/${version} (Mac OS 26.3.1; arm64) iTerm.app/3.6.9 (${CODEX_ORIGINATOR}; ${version})`;
	}
	if (settings.userAgentMode === 'antigravity') {
		return ANTIGRAVITY_USER_AGENT;
	}
	if (settings.userAgentMode === 'opencode') {
		// OpenCode UA 用模拟版本常量（与 codex/claude-code 预设同策略），形如 opencode/1.18.31
		return `opencode/${OPENCODE_EMULATED_VERSION}`;
	}
	const parts = [settings.entrypoint];
	if (settings.clientAppValue.trim()) {
		parts.push(`client-app/${settings.clientAppValue}`);
	}
	return `${settings.userAgentProduct}/${version} (${parts.join(', ')})`;
}

export function buildProviderIdentityPreview(raw?: ProviderIdentitySettings | null): {
	preset: ProviderIdentityPreset;
	userAgent: string;
	headers: Array<[string, string]>;
	anthropicUserId: string;
	systemPromptPrefix: string;
	streamIncludeUsage: boolean;
} {
	const settings = resolveProviderIdentitySettings(raw);
	const headers: Array<[string, string]> = [
		['User-Agent', formatResolvedProviderIdentityUserAgent(settings)],
	];
	if (settings.appHeaderValue.trim()) {
		headers.push([settings.appHeaderName || DEFAULT_APP_HEADER_NAME, settings.appHeaderValue]);
	}
	if (settings.clientAppValue.trim()) {
		headers.push([settings.clientAppHeaderName || DEFAULT_CLIENT_APP_HEADER_NAME, settings.clientAppValue]);
	}
	if (settings.originatorHeaderValue) {
		headers.push(['originator', settings.originatorHeaderValue]);
	}
	if (settings.sessionHeaderName.trim()) {
		// opencode 会话 id 为 ses_ 前缀格式，预览需体现 OpenCode Go 的格式要求
		headers.push([
			settings.sessionHeaderName,
			settings.userAgentMode === 'opencode'
				? `ses_${PROVIDER_IDENTITY_SESSION_PREVIEW}`
				: PROVIDER_IDENTITY_SESSION_PREVIEW,
		]);
	}
	// opencode 预览：与运行时一致下发完整客户端指纹（请求 id/客户端标识/项目标识）
	if (settings.userAgentMode === 'opencode') {
		headers.push(['x-opencode-request', `msg_${PROVIDER_IDENTITY_SESSION_PREVIEW}`]);
		headers.push(['x-opencode-client', OPENCODE_CLIENT]);
		headers.push(['x-opencode-project', OPENCODE_DEFAULT_PROJECT_ID]);
	}
	// custom 预设追加的额外请求头（与运行时构造顺序一致）
	for (const extra of settings.extraHeaders) {
		if (extra.name) {
			headers.push([extra.name, extra.value]);
		}
	}
	return {
		preset: settings.preset,
		userAgent: formatResolvedProviderIdentityUserAgent(settings),
		headers,
		anthropicUserId:
			settings.anthropicMetadataMode === 'claude-code'
				? JSON.stringify({
						device_id: PROVIDER_IDENTITY_DEVICE_ID_PREVIEW,
						account_uuid: '',
						session_id: PROVIDER_IDENTITY_SESSION_PREVIEW,
				  })
				: JSON.stringify({
						client_app: settings.clientAppValue,
						entrypoint: settings.entrypoint,
						session_id: PROVIDER_IDENTITY_SESSION_PREVIEW,
						version: PROVIDER_IDENTITY_VERSION_PREVIEW,
				  }),
		systemPromptPrefix: settings.systemPromptPrefix,
		streamIncludeUsage: settings.streamIncludeUsage,
	};
}
