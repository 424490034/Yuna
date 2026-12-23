/**
 * extractAssistantTextForDisplay 契约测试：侧边对话引用块纯文本提取的三个关键场景
 * 背景：消息工具栏入口曾把结构化 wire JSON 当纯文本引用，引用块呈现 JSON 文本墙
 */
import { extractAssistantTextForDisplay } from '../../../../../agent-chat/src/utils/agentStructuredMessage';

/** 结构化 wire JSON 组装辅助 */
const wire = (parts: unknown[]) =>
	JSON.stringify({ _asyncAssistant: 1, v: 1, parts });

/** 结构化 text-only：提取正文文本（不输出 JSON） */
it('text-only wire 提取正文纯文本', () => {
	const raw = wire([{ type: 'text', text: '你好\n\n世界' }]);
	expect(extractAssistantTextForDisplay(raw)).toBe('你好\n\n世界');
});

/** 结构化 tool-only：无文本块走 fallback，不把传输层 JSON 暴露给 UI */
it('tool-only wire 回退 fallback（默认空串），杜绝 JSON 文本墙', () => {
	const raw = wire([
		{ type: 'tool', toolUseId: 't1', name: 'read_file', args: { path: 'a.ts' }, result: 'ok', success: true },
	]);
	expect(extractAssistantTextForDisplay(raw)).toBe('');
	expect(extractAssistantTextForDisplay(raw, '（本条无可引用正文）')).toBe('（本条无可引用正文）');
});

/** 非结构化纯文本：原样规范化透传 */
it('非结构化纯文本原样透传', () => {
	const raw = '### 标题\n正文内容';
	expect(extractAssistantTextForDisplay(raw)).toBe('### 标题\n正文内容');
});

/** 混合 text+tool：只拼接文本块，忽略工具块 */
it('text+tool 混合 wire 只拼接文本块', () => {
	const raw = wire([
		{ type: 'text', text: '先看结论：' },
		{ type: 'tool', toolUseId: 't1', name: 'read_file', args: {}, result: 'x', success: true },
		{ type: 'text', text: '已完成。' },
	]);
	expect(extractAssistantTextForDisplay(raw)).toBe('先看结论：已完成。');
});
