/**
 * 两端 token 估算口径一致性测试
 * 验证渲染层计量条（computeComposerContextUsedEstimate）与主进程/共享核心对同一文本给出相同估算，
 * 消除「渲染层 chars/4 vs 主进程 CJK 加权」最多 4 倍分叉。
 */
import { describe, expect, it } from '@jest/globals';
import { estimateTextTokens } from '../../../../../../../../shared/ai/tokenCore';
import { computeComposerContextUsedEstimate } from '../contextMeterFormat';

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
