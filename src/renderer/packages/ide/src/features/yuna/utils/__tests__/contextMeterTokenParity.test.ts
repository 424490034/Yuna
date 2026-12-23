/**
 * 两端 token 估算口径一致性测试
 * 验证渲染层计量条（computeComposerContextUsedEstimate）与主进程/共享核心对同一文本给出相同估算，
 * 消除「渲染层 chars/4 vs 主进程 CJK 加权」最多 4 倍分叉。
 */
import { describe, expect, it } from '@jest/globals';
import { estimateTextTokens } from '../../../../../../agent-chat/src/vendor/shared/ai/tokenCore';
import {
	computeComposerContextUsedEstimate,
	computeComposerDraftEstimate,
	computeMessageContextUsedEstimate,
	mergeContextEstimates,
} from '../../../../../../agent-chat/src/utils/contextMeterFormat';

/** 渲染层对单条用户消息的文本估算（无图片、无草稿） */
function rendererEstimate(content: string): number {
	return computeComposerContextUsedEstimate({
		messages: [{ role: 'user', content }],
		composerSegments: [],
	}).tokens;
}

describe('渲染层与共享 token 核心口径一致', () => {
	it.each(['abcd', 'abcde', 'x'.repeat(400), '中文文本', '中文abcd', '😀', '计量 hello'])(
		'同一文本估算一致：%s',
		(content) => {
			expect(rendererEstimate(content)).toBe(estimateTextTokens(content));
		},
	);
});

describe('历史消息估算缓存与草稿合并', () => {
	it('缓存历史估算后叠加草稿，与整体估算完全一致', () => {
		const messages = [
			{ role: 'user' as const, content: '请分析这段代码'.repeat(20) },
			{ role: 'assistant' as const, content: '分析结果如下'.repeat(50) },
		];
		const composerSegments = [{ id: 'draft-1', kind: 'text' as const, text: '继续补充说明' }];
		const whole = computeComposerContextUsedEstimate({ messages, composerSegments });
		const split = mergeContextEstimates(
			computeMessageContextUsedEstimate(messages),
			computeComposerDraftEstimate(composerSegments),
		);
		expect(split).toEqual(whole);
	});
});
