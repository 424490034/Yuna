// info 会话列表行摘要纯函数测试：相对时间单位、双语文案与用量占位

import { createTranslate, interpolate } from '../../../../../../agent-chat/src/i18n';
import type { TFunction } from '../../../../../../agent-chat/src/i18n';
import { messagesEn } from '../../../../../../agent-chat/src/i18n/messages.en';
import {
	formatSessionAbsoluteTime,
	formatSessionRelativeTime,
	formatSessionUsageSummary,
	resolveSessionRelativeTime,
	resolveSessionUsageTotal,
} from '../../../../../../agent-chat/src/utils/agentSessionRowSummary';

/** 中文翻译函数 */
const tZh = createTranslate('zh-CN');

/** 英文翻译函数（测试直接读取英文语言包，避免异步加载） */
const tEn: TFunction = (key, params) => interpolate(messagesEn[key] ?? key, params);

/** 固定当前时间，确保相对时间断言稳定 */
const NOW = new Date('2026-12-04T12:00:00Z').getTime();

/** 一分钟毫秒 */
const MINUTE = 60_000;

/** 一小时毫秒 */
const HOUR = 60 * MINUTE;

/** 一天毫秒 */
const DAY = 24 * HOUR;

describe('resolveSessionRelativeTime', () => {
	it('一分钟内判定为刚刚', () => {
		expect(resolveSessionRelativeTime(NOW - 30_000, NOW)).toEqual({ unit: 'justNow', count: 0 });
	});

	it('分钟级取整为分钟数', () => {
		expect(resolveSessionRelativeTime(NOW - 3 * MINUTE - 500, NOW)).toEqual({ unit: 'minutes', count: 3 });
	});

	it('小时级取整为小时数', () => {
		expect(resolveSessionRelativeTime(NOW - 2 * HOUR, NOW)).toEqual({ unit: 'hours', count: 2 });
	});

	it('超过一天回落到日期', () => {
		expect(resolveSessionRelativeTime(NOW - 10 * DAY, NOW)).toEqual({ unit: 'date', count: 0 });
	});

	it('非法时间戳判定为 invalid', () => {
		expect(resolveSessionRelativeTime(0, NOW)).toEqual({ unit: 'invalid', count: 0 });
	});
});

describe('formatSessionRelativeTime', () => {
	it('中文依次输出刚刚 / 分钟前 / 小时前 / 日期', () => {
		expect(formatSessionRelativeTime({ updatedAt: NOW - 30_000, now: NOW, t: tZh, locale: 'zh-CN' })).toBe(
			'刚刚'
		);
		expect(
			formatSessionRelativeTime({ updatedAt: NOW - 3 * MINUTE - 500, now: NOW, t: tZh, locale: 'zh-CN' })
		).toBe('3 分钟前');
		expect(formatSessionRelativeTime({ updatedAt: NOW - 2 * HOUR, now: NOW, t: tZh, locale: 'zh-CN' })).toBe(
			'2 小时前'
		);
		expect(
			formatSessionRelativeTime({ updatedAt: NOW - 10 * DAY, now: NOW, t: tZh, locale: 'zh-CN' })
		).toContain('2026');
	});

	it('英文依次输出 Just now / min ago / hr ago / 日期', () => {
		expect(formatSessionRelativeTime({ updatedAt: NOW - 30_000, now: NOW, t: tEn, locale: 'en' })).toBe(
			'Just now'
		);
		expect(
			formatSessionRelativeTime({ updatedAt: NOW - 3 * MINUTE - 500, now: NOW, t: tEn, locale: 'en' })
		).toBe('3 min ago');
		expect(formatSessionRelativeTime({ updatedAt: NOW - 2 * HOUR, now: NOW, t: tEn, locale: 'en' })).toBe(
			'2 hr ago'
		);
		expect(formatSessionRelativeTime({ updatedAt: NOW - 10 * DAY, now: NOW, t: tEn, locale: 'en' })).toContain(
			'2026'
		);
	});

	it('非法时间戳返回空串，由调用方展示占位', () => {
		expect(formatSessionRelativeTime({ updatedAt: 0, now: NOW, t: tZh, locale: 'zh-CN' })).toBe('');
	});
});

describe('formatSessionAbsoluteTime', () => {
	it('非法时间戳返回空串', () => {
		expect(formatSessionAbsoluteTime(0, 'zh-CN')).toBe('');
	});

	it('合法时间戳返回可展示文本', () => {
		expect(formatSessionAbsoluteTime(NOW, 'zh-CN')).not.toBe('');
	});
});

describe('resolveSessionUsageTotal / formatSessionUsageSummary', () => {
	it('无用量时总量为 0 且摘要为空', () => {
		expect(resolveSessionUsageTotal(undefined)).toBe(0);
		expect(formatSessionUsageSummary(undefined, tZh)).toBe('');
	});

	it('优先使用 totalTokens', () => {
		const usage = { inputTokens: 100, outputTokens: 50, totalTokens: 2000 };
		expect(resolveSessionUsageTotal(usage)).toBe(2000);
		expect(formatSessionUsageSummary(usage, tZh)).toBe('Tokens 2K');
	});

	it('缺 totalTokens 时用输入输出求和', () => {
		const usage = { inputTokens: 1000, outputTokens: 500 };
		expect(resolveSessionUsageTotal(usage)).toBe(1500);
		expect(formatSessionUsageSummary(usage, tZh)).toBe('Tokens 1.5K');
	});

	it('全零用量视为无数据', () => {
		expect(formatSessionUsageSummary({ inputTokens: 0, outputTokens: 0 }, tZh)).toBe('');
	});
});
