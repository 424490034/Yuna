/**
 * @jest-environment node
 */

import { defaultAgentCustomization, type AgentCustomization } from '../../types/agentSettingsTypes';
import { buildAgentSettingsPayload } from '../agentSettingsPayload';

/** 构造包含全部关键可选开关的完整设置对象 */
function populatedAgent(): AgentCustomization {
	return {
		...defaultAgentCustomization(),
		confirmWritesBeforeExecute: true,
		xdevTools: false,
		xdevDocs: 'inline',
		xdevInlineDevices: ['device-a'],
		streamIdleTimeoutMs: 45_000,
		streamIdleWatchdogEnabled: false,
		promptCacheTtl: 'long',
		toolApprovalIdleTimeoutMs: 60_000,
		askNotifyEnabled: false,
		askReadAloud: true,
		autoContinuation: { enabled: false, maxRounds: 2 },
		subagentCompletionProbe: false,
		subagentPerCallModel: true,
		subagentExcludeAgentsMd: false,
		hooksEnabled: true,
		hideSecrets: true,
		backgroundTaskRevive: 'resume',
		retryFallbackModel: 'entry-fallback',
		retryFallbackOn: 'usage-limit',
		compactionDisplay: { showDivider: false, showSavings: false },
		autolearn: { enabled: true },
	};
}

describe('buildAgentSettingsPayload', () => {
	it('carries every agent setting instead of maintaining a lossy whitelist', () => {
		const agent = populatedAgent();
		const payload = buildAgentSettingsPayload(agent);
		for (const [key, value] of Object.entries(agent)) {
			expect(payload).toHaveProperty(key, value);
		}
	});

	it('sends explicit unset values so reset controls clear persisted settings', () => {
		const agent: AgentCustomization = {
			...defaultAgentCustomization(),
			maxToolRounds: undefined,
			retryFallbackModel: undefined,
			cacheWarmingMode: undefined,
		};
		const payload = buildAgentSettingsPayload(agent);
		expect(payload.maxToolRounds).toBeNull();
		expect(payload.retryFallbackModel).toBeNull();
		expect(payload.cacheWarmingMode).toBeNull();
	});

	it('不携带独立保存域，避免旧 debounce 载荷覆盖辅助策略', () => {
		const agent = {
			...defaultAgentCustomization(),
			auxiliaryModelPolicy: { judge: 'off', auxiliary: 'off' },
		} as AgentCustomization & { auxiliaryModelPolicy: unknown };
		expect(buildAgentSettingsPayload(agent)).not.toHaveProperty('auxiliaryModelPolicy');
	});
});
