/**
 * web_search 展示字段格式化（纯函数）：标题、提供方、域名、年龄与用量。
 *
 * 只处理已归一化的真实字段，缺失时返回空值，不补造展示内容。
 */
import type {
	WebSearchSource,
	WebSearchUsage,
	WebSearchUsageItem,
} from './webSearchDetails';

/** 来源展示标题：优先真实标题，其次链接 */
export function formatSourceTitle(source: WebSearchSource): string {
	return source.title ?? source.url ?? '';
}

/** 提供方展示名：首字母大写，缺失返回 undefined */
export function formatProviderLabel(provider: string | undefined): string | undefined {
	if (!provider) {
		return undefined;
	}
	const first = provider.charAt(0).toUpperCase();
	return `${first}${provider.slice(1)}`;
}

/** 从链接提取域名（去掉 www 前缀，非法链接返回空串） */
export function formatSourceDomain(url: string | undefined): string {
	if (!url) {
		return '';
	}
	try {
		return new URL(url).hostname.replace(/^www\./i, '');
	} catch {
		return '';
	}
}

/** 把秒数格式化为紧凑年龄文案（不足 1 分钟返回 undefined） */
export function formatSourceAge(ageSeconds: number | undefined): string | undefined {
	if (ageSeconds === undefined || !Number.isFinite(ageSeconds) || ageSeconds < 60) {
		return undefined;
	}
	const minute = 60;
	const hour = 60 * minute;
	const day = 24 * hour;
	const week = 7 * day;
	const month = 30 * day;
	const year = 365 * day;
	if (ageSeconds < hour) return `${Math.floor(ageSeconds / minute)}m`;
	if (ageSeconds < day) return `${Math.floor(ageSeconds / hour)}h`;
	if (ageSeconds < week) return `${Math.floor(ageSeconds / day)}d`;
	if (ageSeconds < month) return `${Math.floor(ageSeconds / week)}w`;
	if (ageSeconds < year) return `${Math.floor(ageSeconds / month)}mo`;
	return `${Math.floor(ageSeconds / year)}y`;
}

/** 来源元信息：域名与时间二选拼接（都缺失返回空串） */
export function formatSourceMeta(source: WebSearchSource): string {
	const domain = formatSourceDomain(source.url);
	const time = formatSourceAge(source.ageSeconds) ?? source.publishedDate;
	return [domain, time].filter((part): part is string => Boolean(part)).join(' · ');
}

/** 把用量信息转为有序展示项（无字段返回空数组） */
export function usageFields(usage: WebSearchUsage | undefined): WebSearchUsageItem[] {
	if (!usage) {
		return [];
	}
	const out: WebSearchUsageItem[] = [];
	if (usage.inputTokens !== undefined) {
		out.push({ field: 'input', value: usage.inputTokens });
	}
	if (usage.outputTokens !== undefined) {
		out.push({ field: 'output', value: usage.outputTokens });
	}
	if (usage.totalTokens !== undefined) {
		out.push({ field: 'total', value: usage.totalTokens });
	}
	if (usage.searchRequests !== undefined) {
		out.push({ field: 'search', value: usage.searchRequests });
	}
	return out;
}
