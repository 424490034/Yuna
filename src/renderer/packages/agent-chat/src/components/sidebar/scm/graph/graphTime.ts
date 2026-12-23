/**
 * SCM Graph 时间格式化：绝对时间与相对时间文案。
 */

import type { TFunction } from '../../../../i18n/types';

/** 绝对时间（本地化；时间戳为 0 时返回空串） */
export function formatAbsoluteTime(ts: number): string {
	if (!ts) {
		return '';
	}
	return new Date(ts * 1000).toLocaleString();
}

/** 相对时间描述（分钟 / 小时 / 天；超过 30 天回落到绝对时间） */
export function formatRelativeTime(ts: number, t: TFunction): string {
	if (!ts) {
		return '';
	}
	const diff = Date.now() - ts * 1000;
	const minute = 60_000;
	const hour = 60 * minute;
	const day = 24 * hour;
	if (diff < hour) {
		return t('scm.graph.timeMinutes', { count: Math.max(1, Math.round(diff / minute)) });
	}
	if (diff < day) {
		return t('scm.graph.timeHours', { count: Math.round(diff / hour) });
	}
	if (diff < 30 * day) {
		return t('scm.graph.timeDays', { count: Math.round(diff / day) });
	}
	return formatAbsoluteTime(ts);
}
