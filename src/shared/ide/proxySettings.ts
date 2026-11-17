// info IDE 网络代理设置契约（通用面板持久化域：proxySettings）
// info 主进程与渲染层共用本文件，避免两侧形状漂移

/** 全局代理设置（IDE 设置快照顶层 proxySettings 键） */
export type GlobalProxySettings = {
	/** 全局代理开关 */
	enabled: boolean;
	/** 代理地址：http:// https:// socks4:// socks4a:// socks5:// socks5h:// 或裸 host:port */
	url: string;
	/** 绕过列表（逗号/空白分隔主机或域名，支持 .suffix 与 host:port 语法） */
	noProxy: string;
	/** 未显式配置代理时是否跟随系统代理（缺省/未配置视为关闭；关闭时 AI 请求强制直连） */
	useSystemProxy?: boolean;
};

/** IDE 内部下载与更新代理设置（不含下载中心任务；IDE 设置快照顶层 downloadProxySettings 键） */
export type DownloadProxySettings = GlobalProxySettings;

/** 每提供商代理覆盖模式：继承全局 / 直连不代理 / 自定义代理 */
export type ProviderProxyOverrideMode = 'inherit' | 'none' | 'custom';

/** 每提供商代理覆盖（存于 provider 对象内或平台覆盖层 Record） */
export type ProviderProxyOverride = {
	/** 缺省视为 inherit（跟随全局） */
	mode?: ProviderProxyOverrideMode;
	/** mode=custom 时生效的自定义代理地址 */
	url?: string;
};

/** 解析结果（全局与覆盖归并后的有效代理） */
export type ResolvedProviderProxy = {
	/** 是否启用显式代理 */
	enabled: boolean;
	/** enabled=true 时的有效代理地址（已归一化）；enabled=false 时为 undefined */
	url?: string;
	/** enabled=false 且未显式关闭时是否跟随系统代理（默认 false → 强制直连） */
	useSystemProxy: boolean;
	/** 生效的绕过规则（设置页 noProxy 与环境变量 NO_PROXY/no_proxy 合并去重后的 token 数组） */
	noProxyRules: string[];
};

/** 全局代理设置默认值（关闭代理） */
export const DEFAULT_GLOBAL_PROXY_SETTINGS: GlobalProxySettings = {
	enabled: false,
	url: '',
	noProxy: '',
	useSystemProxy: false,
};

/** IDE 内部下载代理默认值（关闭代理） */
export const DEFAULT_DOWNLOAD_PROXY_SETTINGS: DownloadProxySettings = {
	...DEFAULT_GLOBAL_PROXY_SETTINGS,
};

/** 代理覆盖模式白名单 */
export const PROVIDER_PROXY_OVERRIDE_MODES: readonly ProviderProxyOverrideMode[] = [
	'inherit',
	'none',
	'custom',
];

/** 归一化代理地址：trim + 去尾部斜杠 */
export function normalizeProxyUrl(proxyUrl: string): string {
	return proxyUrl.trim().replace(/\/+$/, '');
}

/**
 * 校验代理地址形态（非法返回 false 走默认链路）：
 * 带 scheme 时要求受支持协议 + host 齐全（端口可选，凭证可选）；
 * 无 scheme 时要求裸 host:port（应用到全部协议）。
 */
export function isValidProxyUrl(proxyUrl: string): boolean {
	const normalized = normalizeProxyUrl(proxyUrl);
	if (!normalized) return false;
	// info 带 scheme：协议白名单 + URL 可解析 + host 非空
	if (/^[a-z][a-z0-9+.-]*:\/\//i.test(normalized)) {
		if (!/^(https?|socks4a?|socks5h?):\/\//i.test(normalized)) {
			return false;
		}
		try {
			const parsed = new URL(normalized);
			return parsed.hostname.length > 0;
		} catch {
			return false;
		}
	}
	// info 裸 host:port（host 允许字母数字与 . _ -，端口 1-5 位）
	return /^[a-z0-9._-]+:\d{1,5}$/i.test(normalized);
}

/** 解析绕过列表：按逗号/空白切分、trim、过滤空串 */
export function parseNoProxyRules(noProxy: string | undefined | null): string[] {
	if (typeof noProxy !== 'string' || !noProxy) {
		return [];
	}
	return noProxy
		.split(/[,\s]+/)
		.map((rule) => rule.trim())
		.filter(Boolean);
}

/** 归一化全局代理设置：非对象回落默认值，字段逐项净化 */
export function sanitizeGlobalProxySettings(raw: unknown): GlobalProxySettings {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return { ...DEFAULT_GLOBAL_PROXY_SETTINGS };
	}
	const obj = raw as Record<string, unknown>;
	return {
		enabled: obj.enabled === true,
		url: typeof obj.url === 'string' ? obj.url.trim() : '',
		noProxy: typeof obj.noProxy === 'string' ? obj.noProxy.trim() : '',
		useSystemProxy: obj.useSystemProxy === true,
	};
}

/** 归一化 IDE 内部下载代理设置：非对象回落默认值，字段逐项净化 */
export function sanitizeDownloadProxySettings(raw: unknown): DownloadProxySettings {
	return sanitizeGlobalProxySettings(raw);
}

/** 净化每提供商代理覆盖：非对象或净化后为空（等价 inherit）时回 undefined */
export function sanitizeProviderProxyOverride(
	raw: unknown
): ProviderProxyOverride | undefined {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return undefined;
	}
	const obj = raw as Record<string, unknown>;
	const mode =
		obj.mode === 'none' || obj.mode === 'custom' || obj.mode === 'inherit'
			? (obj.mode as ProviderProxyOverrideMode)
			: undefined;
	const url = typeof obj.url === 'string' ? obj.url.trim() : '';
	// info mode 缺省且无自定义地址时等价 inherit，直接清除覆盖
	if (mode === undefined && !url) {
		return undefined;
	}
	return {
		...(mode ? { mode } : {}),
		...(url ? { url } : {}),
	};
}

/** 合并去重绕过规则（保序）：设置页规则在前，环境变量补充在后 */
export function mergeNoProxyRules(
	settingRules: string[],
	envRules: string[]
): string[] {
	const seen = new Set<string>();
	const merged: string[] = [];
	for (const rule of [...settingRules, ...envRules]) {
		if (!seen.has(rule)) {
			seen.add(rule);
			merged.push(rule);
		}
	}
	return merged;
}

/** 环境变量记录形状（main 进程传 process.env，测试传普通对象） */
export type ProxyEnvRecord = Record<string, string | undefined>;

/**
 * 归一化提供商标识为环境变量键段（大写 + 非字母数字 → 下划线）：
 * anthropic → ANTHROPIC，openai-compatible → OPENAI_COMPATIBLE
 */
export function normalizeEnvProxyKeySegment(providerKey: string): string {
	return providerKey.toUpperCase().replace(/[^A-Z0-9]/g, '_');
}

/**
 * 解析环境变量代理链（设置页代理未启用时的回退；仅取首个形态合法的地址）：
 * YUNA_PROXY_<提供商标识> → YUNA_PROXY → HTTPS_PROXY → ALL_PROXY
 * - 提供商标识缺省时跳过专属键，直接从全局键开始
 * - 非法地址跳到链上下一环（避免单个坏值让整链失效）
 * - NO_PROXY 不在此处消费：随 noProxyRules 由代理 fetch 层 per-request 绕过
 */
export function resolveEnvProxy(
	env: ProxyEnvRecord,
	providerKey?: string
): string | undefined {
	const candidates: string[] = [];
	const normalizedKey = providerKey ? normalizeEnvProxyKeySegment(providerKey) : '';
	if (normalizedKey) {
		candidates.push(`YUNA_PROXY_${normalizedKey}`);
	}
	candidates.push(
		'YUNA_PROXY',
		'HTTPS_PROXY',
		'https_proxy',
		'ALL_PROXY',
		'all_proxy'
	);
	for (const key of candidates) {
		const raw = env[key];
		if (typeof raw !== 'string') {
			continue;
		}
		const normalized = normalizeProxyUrl(raw);
		if (normalized && isValidProxyUrl(normalized)) {
			return normalized;
		}
	}
	return undefined;
}

/**
 * 解析有效代理（全局与每提供商覆盖归并）：
 * - 覆盖 mode=custom 且地址合法 → 启用自定义代理；地址非法时视为 inherit 走全局
 * - 覆盖 mode=none → 直连不代理
 * - 覆盖缺省/inherit/非法 → 跟随全局（全局开启且地址合法才启用）
 * noProxyRules 恒合并设置页与环境变量（调用方仅在启用时消费）。
 */
export function resolveProviderProxy(
	global: GlobalProxySettings | null | undefined,
	override: ProviderProxyOverride | null | undefined,
	env?: { NO_PROXY?: string; no_proxy?: string }
): ResolvedProviderProxy {
	const globalSafe = sanitizeGlobalProxySettings(global);
	const noProxyRules = mergeNoProxyRules(
		parseNoProxyRules(globalSafe.noProxy),
		parseNoProxyRules(env?.NO_PROXY ?? env?.no_proxy)
	);
	const overrideSafe = sanitizeProviderProxyOverride(override);

	if (overrideSafe?.mode === 'custom') {
		if (overrideSafe.url && isValidProxyUrl(overrideSafe.url)) {
			return {
				enabled: true,
				url: normalizeProxyUrl(overrideSafe.url),
				useSystemProxy: false,
				noProxyRules,
			};
		}
		// info 自定义地址非法时降级为跟随全局，避免误配置直接断流
	}
	// info 覆盖显式直连：即使全局开启系统代理也不跟随
	if (overrideSafe?.mode === 'none') {
		return { enabled: false, url: undefined, useSystemProxy: false, noProxyRules };
	}
	// info inherit / 缺省 / custom 地址非法降级：跟随全局
	if (globalSafe.enabled && globalSafe.url && isValidProxyUrl(globalSafe.url)) {
		return {
			enabled: true,
			url: normalizeProxyUrl(globalSafe.url),
			useSystemProxy: false,
			noProxyRules,
		};
	}
	// info 未显式配置代理：按全局开关决定是否跟随系统代理（默认关闭 → 直连）
	return {
		enabled: false,
		url: undefined,
		useSystemProxy: globalSafe.useSystemProxy === true,
		noProxyRules,
	};
}
