/**
 * 请求诊断文案组装：相位短句与落定补充共用同一份措辞。
 *
 * 背景：请求状态并入过程区壳头「正在思考（…）」后，文案由纯函数统一生成，
 * 避免壳头与连接线各写一套导致同一状态出现两种说法。
 */
import { createTranslate } from '../../../../../../agent-chat/src/i18n';
import {
	formatRequestNoteText,
	formatRequestPhaseText,
	wholeRequestSeconds,
} from '../../../../../../agent-chat/src/utils/requestStatusText';

const t = createTranslate('zh-CN');

describe('wholeRequestSeconds', () => {
	it('向下取整到整秒，负数归零', () => {
		expect(wholeRequestSeconds(138_900)).toBe(138);
		expect(wholeRequestSeconds(999)).toBe(0);
		expect(wholeRequestSeconds(-5)).toBe(0);
	});
});

describe('formatRequestPhaseText', () => {
	it('静默态带最近心跳', () => {
		expect(formatRequestPhaseText(t, { kind: 'silent', silenceMs: 138_000, pingAgoMs: 12_400 })).toBe(
			'已 138s 无数据 · 心跳 12s 前'
		);
	});

	it('静默态无心跳时只保留静默时长', () => {
		expect(formatRequestPhaseText(t, { kind: 'silent', silenceMs: 61_500 })).toBe('已 61s 无数据');
	});

	it('首次尝试与多次尝试区分', () => {
		expect(formatRequestPhaseText(t, { kind: 'sent', sinceMs: 21_000, attempt: 1 })).toBe(
			'等待响应 21s'
		);
		expect(formatRequestPhaseText(t, { kind: 'sent', sinceMs: 22_000, attempt: 2 })).toBe(
			'第 2 次尝试 · 等待响应 22s'
		);
	});

	it('已连接且等待首事件时带状态码', () => {
		expect(formatRequestPhaseText(t, { kind: 'waiting', sinceMs: 25_000, status: 200 })).toBe(
			'已连接 200 · 等待首事件 25s'
		);
	});
});

describe('formatRequestNoteText', () => {
	it('长静默补充为「流静默 Ns」', () => {
		expect(formatRequestNoteText(t, [{ kind: 'silence', ms: 138_000 }])).toBe('流静默 138s');
	});

	it('重试次数与原因合并展示', () => {
		expect(
			formatRequestNoteText(t, [
				{ kind: 'retries', count: 2, cause: '429' },
				{ kind: 'silence', ms: 61_000 },
			])
		).toBe('请求重试 2 次（429） · 流静默 61s');
	});

	it('无片段时为空串', () => {
		expect(formatRequestNoteText(t, [])).toBe('');
	});
});
