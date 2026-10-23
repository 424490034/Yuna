/**
 * @jest-environment node
 */
// info leakedThinkingCore 单元测试 — 流式思考泄漏投影（纯状态机）
// info 覆盖：```thinking 围栏 / <think> 标签拆分；预填 opener 仅吐闭标签的反向修复；普通文本直通

import { createLeakedThinkingProjector } from '../leakedThinkingCore';

describe('createLeakedThinkingProjector（流式投影状态机）', () => {
	it('普通文本无泄漏 → 原样直通（text-delta 不变）', () => {
		const p = createLeakedThinkingProjector();
		const out = p.feed({ type: 'text-delta', id: 't1', delta: '普通回答' } as never);
		expect(out).toHaveLength(1);
		expect(out[0]).toMatchObject({ type: 'text-delta', delta: '普通回答' });
	});

	it('<think> 泄漏 → 拆分为 thinking 通道（text-start → thinking-start）', () => {
		const p = createLeakedThinkingProjector();
		p.feed({ type: 'text-start', id: 't1' } as never);
		const out1 = p.feed({ type: 'text-delta', id: 't1', delta: '<think>推理中' } as never);
		// info 首个 text-delta 触发：text-end + thinking-start + thinking-delta
		expect(out1.some((part) => (part as { type: string }).type === 'thinking-start')).toBe(true);
		expect(out1.some((part) => (part as { type: string }).type === 'thinking-delta')).toBe(true);
		const out2 = p.feed({ type: 'text-delta', id: 't1', delta: '继续思考</think>正文开始' } as never);
		// info 闭标签：thinking-end + 正文回投 text 通道
		expect(out2.some((part) => (part as { type: string }).type === 'thinking-end')).toBe(true);
		expect(out2.some((part) => (part as { type: string }).type === 'text-delta' && (part as { delta: string }).delta === '正文开始')).toBe(true);
	});

	it('```thinking 围栏泄漏 → 同样拆分', () => {
		const p = createLeakedThinkingProjector();
		p.feed({ type: 'text-start', id: 't1' } as never);
		const out = p.feed({ type: 'text-delta', id: 't1', delta: '```thinking\n思考内容\n```\n答案' } as never);
		expect(out.some((part) => (part as { type: string }).type === 'thinking-start')).toBe(true);
		expect(out.some((part) => (part as { type: string }).type === 'thinking-delta' && String((part as { delta: string }).delta).includes('思考内容'))).toBe(true);
	});

	it('预填 opener 场景：仅吐闭标签 → 已发文本整体转为 thinking 块', () => {
		const p = createLeakedThinkingProjector();
		p.feed({ type: 'text-start', id: 't1' } as never);
		// info 第一段文本（无 opener，推理模型 chat template 预填了 <think>）
		p.feed({ type: 'text-delta', id: 't1', delta: '这是推理过程' } as never);
		// info 仅闭标签到达：已发 text 撤回并转为 thinking
		const out = p.feed({ type: 'text-delta', id: 't1', delta: '</think>最终答案' } as never);
		expect(out.some((part) => (part as { type: string }).type === 'thinking-start')).toBe(true);
		expect(
			out.some(
				(part) =>
					(part as { type: string }).type === 'thinking-delta' &&
					String((part as { delta: string }).delta).includes('这是推理过程')
			)
		).toBe(true);
		expect(out.some((part) => (part as { type: string }).type === 'thinking-end')).toBe(true);
		expect(out.some((part) => (part as { type: string }).type === 'text-delta' && (part as { delta: string }).delta === '最终答案')).toBe(true);
	});
});
