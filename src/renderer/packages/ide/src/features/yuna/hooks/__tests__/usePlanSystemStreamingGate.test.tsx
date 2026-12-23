/**
 * usePlanSystem 门控流式订阅回归测试：
 * 验证 App 级流式订阅只感知计划/Todo 相关帧，无关 token 期间快照保持恒定引用。
 */
import { renderHook, act } from '@testing-library/react';
import { planRelevantStreamGate, usePlanStreaming } from '../usePlanSystem';
import { streamingStore } from '../../../../../../agent-chat/src/utils/streamingStore';

/** 结构化 assistant 流示例：JSON 文档内嵌 plan_submit_draft 工具 part */
const structuredPlanStream = `{"_asyncAssistant":1,"parts":[{"type":"text","text":"正在生成计划"},{"type":"tool","name":"plan_submit_draft","args":{"title":"Plan: demo"},"success":true}]}`;

/** 结构化 assistant 流示例：JSON 文档内嵌 TodoWrite 工具 part */
const structuredTodoStream = `{"_asyncAssistant":1,"parts":[{"type":"tool","name":"TodoWrite","args":{"todos":[{"content":"a","status":"pending"}]},"success":true}]}`;

/** 非结构化流示例：markdown 计划标题 */
const markdownPlanStream = '先做点别的\n# Plan: 重构登录\n## Goal\nxx';

/** 非结构化流示例：tool_call 标记的 TodoWrite */
const markerTodoStream = '处理中\n<tool_call tool="TodoWrite">{"todos":[]}</tool_call>\n';

describe('planRelevantStreamGate', () => {
	it('空正文恒返回空串', () => {
		expect(planRelevantStreamGate('')).toBe('');
	});

	it('结构化流含 plan_submit_draft 时返回原文', () => {
		expect(planRelevantStreamGate(structuredPlanStream)).toBe(structuredPlanStream);
	});

	it('结构化流含 TodoWrite 时返回原文', () => {
		expect(planRelevantStreamGate(structuredTodoStream)).toBe(structuredTodoStream);
	});

	it('markdown 计划标题命中门控', () => {
		expect(planRelevantStreamGate(markdownPlanStream)).toBe(markdownPlanStream);
	});

	it('tool_call 标记的 TodoWrite 命中门控', () => {
		expect(planRelevantStreamGate(markerTodoStream)).toBe(markerTodoStream);
	});

	it('无关 token 恒返回空串（结构化普通文本流也命中不了）', () => {
		expect(planRelevantStreamGate('{"_asyncAssistant":1,"parts":[{"type":"text","text":"你好"}]}')).toBe('');
		expect(planRelevantStreamGate('随便聊聊的普通回复 token')).toBe('');
	});
});

describe('usePlanStreaming 门控订阅', () => {
	/** 记录渲染次数的包装器 */
	let renderCount: () => number;

	beforeEach(() => {
		let count = 0;
		renderCount = () => count;
		streamingStore.setStreaming('');
		streamingStore.flush();
		renderHook(() => {
			count += 1;
			return usePlanStreaming();
		});
	});

	it('写入无关 token 不触发门控快照更新', () => {
		act(() => {
			streamingStore.setStreaming((s) => s + '普通 token 一段');
			streamingStore.flush();
		});
		// 首次 mount 1 次 + flush 未命中 bail out 不重渲染
		expect(renderCount()).toBe(1);
	});

	it('写入含 TodoWrite 的帧后门控快照更新为原文', () => {
		act(() => {
			streamingStore.setStreaming(markerTodoStream);
			streamingStore.flush();
		});
		// mount + 命中帧 1 次
		expect(renderCount()).toBe(2);
	});

	it('命中后的持续相关帧保持更新，无关帧再次静默', () => {
		act(() => {
			streamingStore.setStreaming('{"_asyncAssistant":1,"parts":[{"type":"text","text":"聊"}]}');
			streamingStore.flush();
		});
		// 无关帧：仍只有 mount 一次
		expect(renderCount()).toBe(1);

		act(() => {
			streamingStore.setStreaming(structuredTodoStream);
			streamingStore.flush();
		});
		// 命中帧：mount + 1
		expect(renderCount()).toBe(2);

		act(() => {
			streamingStore.setStreaming((s) => s + '更多无关 token 追加');
			streamingStore.flush();
		});
		// 命中后追加无关 token：原文含 TodoWrite marker 持续命中（窗口期内允许帧级更新）
		expect(renderCount()).toBe(3);
	});
});
