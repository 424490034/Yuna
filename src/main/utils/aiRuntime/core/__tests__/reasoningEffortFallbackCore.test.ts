/**
 * @jest-environment node
 */
// info reasoningEffortFallbackCore 单元测试 — 推理力度降级重试纯函数
// info 上游拒绝 reasoning_effort（值不支持/参数不识别）时按档位秩降级重试；支持拼写变体剥离

import {
	EFFORT_RANK,
	isReasoningEffortUnsupportedError,
	demoteReasoningEffort,
	buildReasoningEffortRetryBody,
	rememberReasoningEffortFallback,
	resolveReasoningEffortFallbackDecision,
	StripTemplateKwargReasoningEffort,
	type ReasoningEffortFallbackState,
} from '../reasoningEffortFallbackCore';

describe('isReasoningEffortUnsupportedError（错误识别）', () => {
	it('推理力度值被拒 → 识别（Unsupported value: reasoning_effort）', () => {
		expect(
			isReasoningEffortUnsupportedError(
				'HTTP 400: {"error":{"message":"Unsupported value: \'reasoning_effort\' is not supported for this model.","type":"invalid_request_error"}}'
			)
		).toBe(true);
	});

	it('推理参数整体不识别 → 识别（Unsupported parameter: reasoning）', () => {
		expect(
			isReasoningEffortUnsupportedError(
				'HTTP 400: Unsupported parameter: "reasoning" is not supported with this model.'
			)
		).toBe(true);
	});

	it('chat_template_kwargs 拼写被白名单拒绝 → 识别', () => {
		expect(
			isReasoningEffortUnsupportedError(
				'HTTP 400: Extra inputs are not permitted: chat_template_kwargs.reasoning_effort'
			)
		).toBe(true);
	});

	it('无关错误（温度不支持/限流）→ 不识别', () => {
		expect(
			isReasoningEffortUnsupportedError(
				"Unsupported parameter: 'temperature' is not supported with this model."
			)
		).toBe(false);
		expect(isReasoningEffortUnsupportedError('rate limit exceeded')).toBe(false);
	});
});

describe('demoteReasoningEffort（档位降级）', () => {
	it('max → high → medium → low → minimal 逐级降级', () => {
		expect(demoteReasoningEffort('max')).toBe('high');
		expect(demoteReasoningEffort('high')).toBe('medium');
		expect(demoteReasoningEffort('medium')).toBe('low');
		expect(demoteReasoningEffort('low')).toBe('minimal');
	});

	it('none 已是最低档 → null（无可降级，停止重试）；minimal 降为 none', () => {
		expect(demoteReasoningEffort('none')).toBeNull();
		expect(demoteReasoningEffort('minimal')).toBe('none');
	});

	it('未知档位 → 按 medium 秩降级到 low（保守链路）', () => {
		expect(demoteReasoningEffort('bogus')).toBe('low');
	});
});

describe('buildReasoningEffortRetryBody（重试体构造）', () => {
	it('值降级 → reasoning.effort 换为降级档', () => {
		const body = buildReasoningEffortRetryBody(
			{ model: 'gpt-6-luna', input: [], reasoning: { effort: 'high' } },
			'medium'
		);
		expect(body.reasoning).toEqual({ effort: 'medium' });
		expect(body.model).toBe('gpt-6-luna');
	});

	it('拼写变体剥离（StripTemplateKwargReasoningEffort）→ 顶层 reasoning_effort 生效', () => {
		const body = buildReasoningEffortRetryBody(
			{
				model: 'qwen3',
				input: [],
				chat_template_kwargs: { reasoning_effort: 'high' },
			},
			StripTemplateKwargReasoningEffort
		);
		expect(body).not.toHaveProperty('chat_template_kwargs');
		expect(body).toHaveProperty('reasoning_effort', 'high');
		expect(body).not.toHaveProperty('reasoning');
	});
});

describe('resolveReasoningEffortFallbackDecision（降级决策）', () => {
	it('值被拒 → 按当前档位降一级', () => {
		const decision = resolveReasoningEffortFallbackDecision(
			{ reasoning: { effort: 'high' } },
			"Unsupported value: 'reasoning_effort' is not supported for this model."
		);
		expect(decision).toEqual({
			fallback: 'medium',
			templateKwargRejected: false,
			currentEffort: 'high',
		});
	});

	it('拼写变体被拒 → 剥离 chat_template_kwargs', () => {
		const decision = resolveReasoningEffortFallbackDecision(
			{ chat_template_kwargs: { reasoning_effort: 'high' } },
			'Extra inputs are not permitted: chat_template_kwargs.reasoning_effort'
		);
		expect(decision?.fallback).toBe(StripTemplateKwargReasoningEffort);
		expect(decision?.templateKwargRejected).toBe(true);
	});

	it('非 reasoning 拒绝或已最低档 → null', () => {
		expect(
			resolveReasoningEffortFallbackDecision(
				{ reasoning: { effort: 'high' } },
				"Unsupported parameter: 'temperature' is not supported."
			)
		).toBeNull();
		expect(
			resolveReasoningEffortFallbackDecision(
				{ reasoning: { effort: 'none' } },
				"Unsupported value: 'reasoning_effort' is not supported."
			)
		).toBeNull();
	});
});

describe('rememberReasoningEffortFallback（会话级降级记忆）', () => {
	it('记住降级后同一模型后续请求直接使用降级档（不再踩 400）', () => {
		const state: ReasoningEffortFallbackState = { fallbacks: new Map() };
		rememberReasoningEffortFallback(state, 'openai/gpt-6-luna', 'low');
		expect(state.fallbacks.get('openai/gpt-6-luna')).toBe('low');
	});

	it('拼写变体记忆可查询（StripTemplateKwargReasoningEffort 哨兵）', () => {
		const state: ReasoningEffortFallbackState = { fallbacks: new Map() };
		rememberReasoningEffortFallback(state, 'qwen3', StripTemplateKwargReasoningEffort);
		expect(state.fallbacks.get('qwen3')).toBe(StripTemplateKwargReasoningEffort);
	});

	it('EFFORT_RANK 覆盖六档且单调', () => {
		expect(EFFORT_RANK.none).toBeLessThan(EFFORT_RANK.minimal);
		expect(EFFORT_RANK.minimal).toBeLessThan(EFFORT_RANK.low);
		expect(EFFORT_RANK.low).toBeLessThan(EFFORT_RANK.medium);
		expect(EFFORT_RANK.medium).toBeLessThan(EFFORT_RANK.high);
		expect(EFFORT_RANK.high).toBeLessThan(EFFORT_RANK.max);
	});
});
