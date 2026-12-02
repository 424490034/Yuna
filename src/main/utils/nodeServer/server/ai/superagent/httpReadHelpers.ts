// info Super-agent 设置与来源读取：把设置域与渠道列表投影为契约 DTO
// info 设置读写统一委托 settingsStore，保证面板与工具集共用同一组 KV 键

import type { SettingsDto, SourceDto } from '../../../../../../shared/ide/superagent/dto';
import { getSuperAgentRuntime } from '../../../../aiRuntime/superagent/runtime';
import { sourceDtoOf, type SourceChannelShape } from './sourceProjection';
import {
	PROMPTS_CONFIG_KEY,
	PROMPTS_REVISION_KEY,
	readPromptsOf,
	readSettingsBlockOf,
	readSettingsDtoOf,
	readSettingsRevisionOf,
} from '../../../../aiRuntime/superagent/settingsStore';

export { PROMPTS_CONFIG_KEY, PROMPTS_REVISION_KEY };

/**
 * 读取单个设置块（未保存时回落空对象）。
 * @param group 分组名
 * @returns 分组值
 */
export function readSettingsBlock(group: string): Record<string, unknown> {
	return readSettingsBlockOf(getSuperAgentRuntime().domain, group);
}

/**
 * 读修订号。
 * @returns 修订号
 */
export function readSettingsRevision(): number {
	return readSettingsRevisionOf(getSuperAgentRuntime().domain);
}

/**
 * 读取全部设置（五分组）。
 * @returns 设置 DTO
 */
export function readSettingsDto(): SettingsDto {
	return readSettingsDtoOf(getSuperAgentRuntime().domain);
}

/**
 * 读取提示词（修订号与配置体同源）。
 * @returns 提示词 DTO
 */
export function readPromptsDto() {
	return readPromptsOf(getSuperAgentRuntime().domain);
}

/**
 * 读取来源列表（来自现有渠道服务；失败时回空列表并标注不可用）。
 * @returns 来源 DTO 列表
 */
export async function readSourcesDto(): Promise<SourceDto[]> {
	try {
		// info 惰性导入：渠道服务依赖数据层，避免启动期拉入
		const { agentChannelService } = await import('../../../../../data/services/AgentChannelService');
		const channels = await agentChannelService.listChannels();
		const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
		const runtime = getSuperAgentRuntime();
		const totals = runtime.store.countTriggersSince(since);
		return (channels as unknown as SourceChannelShape[]).map((channel) => {
			const dto = sourceDtoOf(channel);
			// info 24 小时计数按来源整体统计（单实例下不分区），三项非零才带上
			return totals.received > 0
				? {
						...dto,
						counts: {
							received: totals.received,
							filtered: totals.filtered,
							delivered: totals.received - totals.filtered - totals.dropped,
							dropped: totals.dropped,
						},
					}
				: dto;
		});
	} catch {
		// info 数据层未就绪时返回空列表：页面据此显示「没有启用的来源」，不伪造数据
		return [];
	}
}
