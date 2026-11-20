/**
 * @jest-environment node
 */
// info M8 advisor 真实模型调用验收：需要本机已配置模型，未提供时明确跳过
import type { AIAssistantRuntimeConfig } from '../../core/types';
import { resetAdvisorRuntimeGuards, runAdvisorReview } from '../chat/advisorRunner';

/** 本机模型配置（JSON 通过环境变量提供，禁止提交密钥） */
const MODEL_JSON = process.env.YUNA_ADVISOR_MODEL_JSON ?? '';

/** 是否启用真实调用 */
const ENABLED = process.env.YUNA_ADVISOR_E2E === '1' && MODEL_JSON.trim().length > 0;

(ENABLED ? describe : describe.skip)('M8 advisor 真实模型调用', () => {
	it('使用本机已配置模型完成一次审阅调用', async () => {
		const modelConfig = JSON.parse(MODEL_JSON) as AIAssistantRuntimeConfig;
		const threadId = `m8-advisor-${Date.now()}`;
		try {
			const notes = await runAdvisorReview({
				modelConfig,
				systemPrompt: '你是代码审阅旁路模型，只输出 <severity>: <正文> 格式的旁注。',
				transcript: 'user: 请审阅一个空改动\nassistant: 没有文件改动。',
				threadId,
				maxOutputTokens: 256,
				timeoutMs: 90_000,
				failureMaxRetries: 0,
				rateLimitMaxRetries: 0,
			});
			expect(Array.isArray(notes)).toBe(true);
		} finally {
			resetAdvisorRuntimeGuards(threadId);
		}
	}, 120_000);
});
