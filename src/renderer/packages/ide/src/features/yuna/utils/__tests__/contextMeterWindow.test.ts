/**
 * 上下文计量条窗口/阈值解析测试
 * 覆盖「会话生效模型 → 名义窗口 → 压缩阈值」链路，断言消费者可见口径：
 * 环形进度上限必须等于主进程压缩触发阈值，而非名义窗口。
 */
import { describe, expect, it } from '@jest/globals';
import {
	clampIdeMaxOutputTokens,
	computeCompactTokenLimit,
	MAX_IDE_CONTEXT_WINDOW_TOKENS,
} from '../../../../../../agent-chat/src/vendor/shared/ai/ideContextWindow';
import { computeComposerContextUsedEstimate, resolveContextWindowForMeter } from '../../../../../../agent-chat/src/utils/contextMeterFormat';

/** 构造最小模型条目（仅窗口解析所需字段） */
function entry(id: string, extra: Record<string, unknown> = {}): {
	id: string;
	requestName?: string;
	contextWindowTokens?: number;
	maxOutputTokens?: number;
} {
	return { id, ...extra } as {
		id: string;
		requestName?: string;
		contextWindowTokens?: number;
		maxOutputTokens?: number;
	};
}

describe('resolveContextWindowForMeter 名义窗口解析', () => {
	it('会话模型条目手填窗口时按手填值作为名义窗口', () => {
		const resolved = resolveContextWindowForMeter({
			modelId: 'space',
			entries: [entry('other', { contextWindowTokens: 128_000 }), entry('space', { contextWindowTokens: 400_000 })],
			maxContextEnabled: false,
		});
		expect(resolved?.windowTokens).toBe(400_000);
		expect(resolved?.isDefaultMax).toBe(false);
	});

	it('条目未手填窗口时回退模型家族启发式', () => {
		const resolved = resolveContextWindowForMeter({
			modelId: 'm1',
			entries: [entry('m1', { requestName: 'provider/deepseek-v3' })],
			maxContextEnabled: false,
		});
		expect(resolved?.windowTokens).toBe(128_000);
		expect(resolved?.isDefaultMax).toBe(true);
	});

	it('条目未手填且家族未命中时回退缺省 200k', () => {
		const resolved = resolveContextWindowForMeter({
			modelId: 'm1',
			entries: [entry('m1', { requestName: 'provider/unknown-model' })],
			maxContextEnabled: false,
		});
		expect(resolved?.windowTokens).toBe(200_000);
	});

	it('[1m] 后缀优先于条目手填窗口', () => {
		const resolved = resolveContextWindowForMeter({
			modelId: 'm1',
			entries: [entry('m1', { requestName: 'provider/custom[1m]', contextWindowTokens: 8_000 })],
			maxContextEnabled: false,
		});
		expect(resolved?.windowTokens).toBe(MAX_IDE_CONTEXT_WINDOW_TOKENS);
	});

	it('开启更大上下文时窗口扩展至不低于 1M', () => {
		const resolved = resolveContextWindowForMeter({
			modelId: 'space',
			entries: [entry('space', { contextWindowTokens: 200_000 })],
			maxContextEnabled: true,
		});
		expect(resolved?.windowTokens).toBe(MAX_IDE_CONTEXT_WINDOW_TOKENS);
		expect(resolved?.isMaxContext).toBe(true);
	});

	it('模型 id 为空时返回 null（无模型可计量）', () => {
		expect(
			resolveContextWindowForMeter({ modelId: '   ', entries: [entry('m1')], maxContextEnabled: false }),
		).toBeNull();
	});
});

describe('resolveContextWindowForMeter 压缩阈值与主进程同源', () => {
	it('阈值等于主进程压缩触发上限而非名义窗口', () => {
		const resolved = resolveContextWindowForMeter({
			modelId: 'space',
			entries: [entry('space', { contextWindowTokens: 200_000, maxOutputTokens: 20_000 })],
			maxContextEnabled: false,
		});
		expect(resolved?.thresholdTokens).toBe(computeCompactTokenLimit(200_000, 20_000));
		// 阈值严格小于名义窗口：环形满格不等于窗口占满
		expect(resolved!.thresholdTokens).toBeLessThan(resolved!.windowTokens);
	});

	it('开启更大上下文后阈值随 1M 窗口放大，不再停留在 200k 口径', () => {
		const resolved = resolveContextWindowForMeter({
			modelId: 'space',
			entries: [entry('space', { contextWindowTokens: 200_000 })],
			maxContextEnabled: true,
		});
		// 阈值按 1M 窗口与缺省输出上限折算（与主进程同一入口同一缺省），显著高于 200k 口径的阈值
		expect(resolved?.thresholdTokens).toBe(
			computeCompactTokenLimit(MAX_IDE_CONTEXT_WINDOW_TOKENS, clampIdeMaxOutputTokens(undefined)),
		);
		expect(resolved!.thresholdTokens).toBeGreaterThan(computeCompactTokenLimit(200_000, 16_384));
	});

	it('未配置输出上限时按缺省 16384 折算阈值', () => {
		const resolved = resolveContextWindowForMeter({
			modelId: 'm1',
			entries: [entry('m1', { contextWindowTokens: 200_000 })],
			maxContextEnabled: false,
		});
		expect(resolved?.maxOutputTokens).toBe(clampIdeMaxOutputTokens(undefined));
		expect(resolved?.thresholdTokens).toBe(
			computeCompactTokenLimit(200_000, clampIdeMaxOutputTokens(undefined)),
		);
	});

	it('输出上限超硬上限时按钳制后的值折算阈值', () => {
		const resolved = resolveContextWindowForMeter({
			modelId: 'm1',
			entries: [entry('m1', { contextWindowTokens: 200_000, maxOutputTokens: 999_999 })],
			maxContextEnabled: false,
		});
		expect(resolved?.maxOutputTokens).toBe(128_000);
		expect(resolved?.thresholdTokens).toBe(computeCompactTokenLimit(200_000, 128_000));
	});
});

describe('computeComposerContextUsedEstimate fallback prefix', () => {
	it('includes the non-message prefix so fallback does not undercount by orders of magnitude', () => {
		const withoutPrefix = computeComposerContextUsedEstimate({ messages: [], composerSegments: [] });
		const withPrefix = computeComposerContextUsedEstimate({
			messages: [],
			composerSegments: [],
			nonMessagePrefixTokens: 19_700,
		});
		expect(withoutPrefix.tokens).toBe(0);
		expect(withPrefix.tokens).toBe(19_700);
	});

	it('adds message tokens on top of the non-message prefix', () => {
		const estimate = computeComposerContextUsedEstimate({
			messages: [{ role: 'user', content: 'abcd' }],
			composerSegments: [],
			nonMessagePrefixTokens: 1_000,
		});
		expect(estimate.tokens).toBe(1_001);
	});
});