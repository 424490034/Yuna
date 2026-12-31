/**
 * 智能体设置落盘载荷构建器。
 *
 * 即时保存与关闭设置页的全量保存共用同一份完整载荷，避免两处手写字段白名单漂移。
 * 未设置的可选字段显式写为 null，确保主进程能移除旧值而不是被 JSON 丢弃后保留陈旧配置。
 */

import type { AgentCustomization } from '../types/agentSettingsTypes';
import { dedupeToolPermissionRules } from './toolPermissionRules';

/** 智能体设置域的完整字段清单（新增字段时类型检查会提醒同步） */
export const AGENT_SETTINGS_PERSIST_KEYS = [
	'importThirdPartyConfigs',
	'rules',
	'skills',
	'manualSkills',
	'subagents',
	'commands',
	'shellPermissionMode',
	'confirmShellCommands',
	'confirmWritesBeforeExecute',
	'referencesEditable',
	'skipSafeShellCommandsConfirm',
	'maxConsecutiveMistakes',
	'mistakeLimitEnabled',
	'backgroundForkAgent',
	'ptyChannelEnabled',
	'backgroundCommandEnabled',
	'serviceChannelEnabled',
	'serviceRegistryLimit',
	'xdevTools',
	'xdevDocs',
	'xdevInlineDevices',
	'streamIdleTimeoutMs',
	'streamIdleWatchdogEnabled',
	'cacheWarmingMode',
	'promptCacheTtl',
	'roundHardTimeoutMs',
	'toolApprovalIdleTimeoutMs',
	'askTimeoutSeconds',
	'askNotifyEnabled',
	'askReadAloud',
	'maxToolRounds',
	'autoContinuation',
	'unexpectedStopDetection',
	'subagentCompletionProbe',
	'subagentPerCallModel',
	'subagentExcludeAgentsMd',
	'workpoolMaxConcurrency',
	'providerMaxConcurrency',
	'hooksEnabled',
	'hideSecrets',
	'backgroundTaskRevive',
	'retryFallbackModel',
	'retryFallbackOn',
	'costGate',
	'blob',
	'blobBroker',
	'stableKnowledge',
	'restrictedFolders',
	'compactionModelThresholds',
	'modelPromptTemplates',
	'modelDelegationTiers',
	'compactionDisplay',
	'toolPermissionRules',
	'shouldAvoidPermissionPrompts',
	'autoReviewEnabled',
	'memoryExtraction',
	'autolearn',
	'diskSkillEnabledOverrides',
	'inheritedSkillOverrides',
	'capabilitySourceOverrides',
	'skillProviderOverrides',
	'responsesWebSocket',
	'anthropicMessageThreads',
	'subagentWorker',
	'prewalkImplementation',
	'accountPools',
] as const satisfies readonly (keyof AgentCustomization)[];

/** 编译期穷举断言：智能体设置类型新增字段而载荷清单未同步时直接报错 */
type MissingAgentSettingKey = Exclude<
	keyof AgentCustomization,
	(typeof AGENT_SETTINGS_PERSIST_KEYS)[number]
>;
const ASSERT_ALL_AGENT_SETTINGS_LISTED: MissingAgentSettingKey extends never ? true : never = true;
void ASSERT_ALL_AGENT_SETTINGS_LISTED;

/**
 * 构建 agent 设置域的完整持久化载荷。
 *
 * @param agent 已归一且完成用户/项目切片的行为设置
 * @returns 可直接写入 settings:set 的 agent 载荷
 */
export function buildAgentSettingsPayload(agent: AgentCustomization): Record<string, unknown> {
	// info 只取 AgentCustomization 自有字段：状态里夹带的独立保存域（如 auxiliaryModelPolicy）不随整包回写
	const owned: Partial<AgentCustomization> = {};
	for (const key of AGENT_SETTINGS_PERSIST_KEYS) {
		if (Object.prototype.hasOwnProperty.call(agent, key)) {
			(owned as Record<string, unknown>)[key] = agent[key];
		}
	}
	const payload: Record<string, unknown> = {
		...owned,
		importThirdPartyConfigs: true,
		rules: agent.rules ?? [],
		skills: agent.skills ?? [],
		manualSkills: agent.manualSkills ?? [],
		subagents: agent.subagents ?? [],
		commands: agent.commands ?? [],
		toolPermissionRules: dedupeToolPermissionRules(agent.toolPermissionRules ?? []),
		restrictedFolders: agent.restrictedFolders ?? [],
	};
	// info JSON 会丢弃 undefined 属性：显式转成 null 才能把恢复默认/清空操作送达主进程
	for (const key of Object.keys(owned) as Array<keyof AgentCustomization>) {
		if (owned[key] === undefined) {
			payload[key] = null;
		}
	}
	return payload;
}
