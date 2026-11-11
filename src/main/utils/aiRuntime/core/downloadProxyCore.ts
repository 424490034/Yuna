// info 本地下载代理核心纯逻辑（设置与环境变量归并，无存储依赖）
// info 与模型代理的差异：不区分提供商覆盖，只服务 IDE 内部全部下载链路

import {
	isValidProxyUrl,
	mergeNoProxyRules,
	normalizeProxyUrl,
	parseNoProxyRules,
	resolveEnvProxy,
	sanitizeDownloadProxySettings,
	type ProxyEnvRecord,
} from '../../../../shared/ide/proxySettings';

/** 本地下载代理解析结果 */
export interface ResolvedDownloadProxy {
	/** 是否启用代理 */
	enabled: boolean;
	/** 启用时的归一化代理地址 */
	url?: string;
	/** 生效的绕过规则（设置页与环境变量合并去重） */
	noProxyRules: string[];
}

/**
 * 归并本地下载代理设置与环境变量：
 * - 设置页开启且地址合法 → 设置页地址（压过环境变量）
 * - 否则回退环境变量链 YUNA_PROXY → HTTPS_PROXY → ALL_PROXY
 * - 绕过规则恒合并（设置页在前，环境变量在后）
 */
export function resolveDownloadProxySettings(
	rawSettings: unknown,
	env: ProxyEnvRecord,
): ResolvedDownloadProxy {
	const settings = sanitizeDownloadProxySettings(rawSettings);
	const noProxyRules = mergeNoProxyRules(
		parseNoProxyRules(settings.noProxy),
		parseNoProxyRules(env.NO_PROXY ?? env.no_proxy),
	);

	if (settings.enabled && settings.url && isValidProxyUrl(settings.url)) {
		return {
			enabled: true,
			url: normalizeProxyUrl(settings.url),
			noProxyRules,
		};
	}

	const envUrl = resolveEnvProxy(env);
	if (envUrl) {
		return { enabled: true, url: envUrl, noProxyRules };
	}

	return { enabled: false, url: undefined, noProxyRules };
}

/** 派生本地下载代理的子进程环境变量（未启用时返回空对象） */
export function buildDownloadProxyEnvOverrides(
	resolved: ResolvedDownloadProxy,
): Record<string, string> {
	if (!resolved.enabled || !resolved.url) {
		return {};
	}
	const proxyUrl = resolved.url;
	const noProxy = resolved.noProxyRules.join(',');
	const env: Record<string, string> = {
		HTTP_PROXY: proxyUrl,
		HTTPS_PROXY: proxyUrl,
		ALL_PROXY: proxyUrl,
		http_proxy: proxyUrl,
		https_proxy: proxyUrl,
		all_proxy: proxyUrl,
	};
	if (noProxy) {
		env.NO_PROXY = noProxy;
		env.no_proxy = noProxy;
	}
	return env;
}
