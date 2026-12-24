// info 会话列表行摘要：相对更新时间与 token 用量格式化（纯函数，便于复用与测试）

import type { AppLocale, TFunction } from '../i18n';
import { formatTokenCountShort } from './tokenFormat';

/** 相对时间单位：非法时间不展示 */
export type SessionRelativeTimeUnit = 'invalid' | 'justNow' | 'minutes' | 'hours' | 'date';

/** 相对时间拆分结果 */
export interface SessionRelativeTimeParts {
	/** 时间单位 */
	unit: SessionRelativeTimeUnit;
	/** 分钟/小时计数（其他单位固定为 0） */
	count: number;
}

/** 会话行用量输入（仅取摘要需要的字段） */
export interface SessionRowUsage {
	/** 输入 token */
	inputTokens?: number;
	/** 输出 token */
	outputTokens?: number;
	/** 总 token（缺省时用输入输出求和） */
	totalTokens?: number;
}

/** 相对时间格式化入参 */
export interface FormatSessionRelativeTimeOptions {
	/** 最近更新时间戳（毫秒） */
	updatedAt: number;
	/** 当前时间戳（毫秒） */
	now: number;
	/** 翻译函数 */
	t: TFunction;
	/** 当前界面语言 */
	locale: AppLocale;
}

/** 毫秒换算常量：一分钟 */
const MINUTE_MS = 60_000;

/** 毫秒换算常量：一小时 */
const HOUR_MS = 60 * MINUTE_MS;

/** 毫秒换算常量：一天 */
const DAY_MS = 24 * HOUR_MS;

/** 取有限正数，否则返回 0 */
function positiveNumber(value: number | undefined): number {
	if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
		return 0;
	}
	return value;
}

/** 拆分相对时间单位（刚刚 / 分钟 / 小时 / 日期） */
export function resolveSessionRelativeTime(updatedAt: number, now: number): SessionRelativeTimeParts {
	// info 时间戳非法时返回 invalid，调用方展示占位而不是伪造时间
	if (!Number.isFinite(updatedAt) || updatedAt <= 0) {
		return { unit: 'invalid', count: 0 };
	}
	const diff = Math.max(0, now - updatedAt);
	if (diff < MINUTE_MS) {
		return { unit: 'justNow', count: 0 };
	}
	if (diff < HOUR_MS) {
		return { unit: 'minutes', count: Math.floor(diff / MINUTE_MS) };
	}
	if (diff < DAY_MS) {
		return { unit: 'hours', count: Math.floor(diff / HOUR_MS) };
	}
	return { unit: 'date', count: 0 };
}

/** 按界面语言格式化日期（超过一天时使用） */
export function formatSessionDate(updatedAt: number, locale: AppLocale): string {
	if (!Number.isFinite(updatedAt) || updatedAt <= 0) {
		return '';
	}
	return new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'zh-CN', {
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
	}).format(new Date(updatedAt));
}

/** 格式化最近更新的相对时间文本 */
export function formatSessionRelativeTime(options: FormatSessionRelativeTimeOptions): string {
	const { updatedAt, now, t, locale } = options;
	const parts = resolveSessionRelativeTime(updatedAt, now);
	switch (parts.unit) {
		case 'justNow':
			return t('agent.session.relative.justNow');
		case 'minutes':
			return t('agent.session.relative.minutes', { count: parts.count });
		case 'hours':
			return t('agent.session.relative.hours', { count: parts.count });
		case 'date':
			return formatSessionDate(updatedAt, locale);
		default:
			return '';
	}
}

/** 格式化绝对时间（用于悬停标题） */
export function formatSessionAbsoluteTime(updatedAt: number, locale: AppLocale): string {
	if (!Number.isFinite(updatedAt) || updatedAt <= 0) {
		return '';
	}
	return new Date(updatedAt).toLocaleString(locale === 'en' ? 'en-US' : 'zh-CN');
}

/** 解析会话用量总量（优先 totalTokens，其次输入输出求和） */
export function resolveSessionUsageTotal(usage?: SessionRowUsage): number {
	if (!usage) {
		return 0;
	}
	const total = positiveNumber(usage.totalTokens);
	if (total > 0) {
		return total;
	}
	return positiveNumber(positiveNumber(usage.inputTokens) + positiveNumber(usage.outputTokens));
}

/** 格式化 token 用量摘要（无有效用量时返回空串，由调用方展示占位） */
export function formatSessionUsageSummary(usage: SessionRowUsage | undefined, t: TFunction): string {
	const total = resolveSessionUsageTotal(usage);
	if (total <= 0) {
		return '';
	}
	return t('agent.session.rowUsageLabel', { tokens: formatTokenCountShort(total) });
}
