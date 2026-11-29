// info Super-agent 设置与来源读取：把设置域与渠道列表投影为契约 DTO
// info 只做读取与形状归一，不写状态

import type {
  SettingsDto,
  SettingsGroupDto,
  SourceDto,
  SettingsFieldDto,
} from '../../../../../../shared/ide/superagent/dto';
import { SETTINGS_GROUPS } from '../../../../../../shared/ide/superagent/constants';
import { getSuperAgentRuntime } from '../../../../aiRuntime/superagent/runtime';

/** 设置块 KV 前缀 */
const SETTINGS_KEY_PREFIX = 'settings.';

/** 提示词修订号 KV 键（读写共用同一键，使乐观锁可正确校验） */
export const PROMPTS_REVISION_KEY = 'prompts.config';

/** 提示词配置体 KV 键 */
export const PROMPTS_CONFIG_KEY = 'prompts.config.body';

/** 读取单个设置块（未保存时回落空对象） */
export function readSettingsBlock(group: string): Record<string, unknown> {
  const runtime = getSuperAgentRuntime();
  const raw = runtime.domain.getValue(`${SETTINGS_KEY_PREFIX}${group}`);
  if (!raw) {
    return {};
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** 读修订号 */
export function readSettingsRevision(): number {
  const runtime = getSuperAgentRuntime();
  const raw = runtime.domain.getValue(`${SETTINGS_KEY_PREFIX}revision`);
  const parsed = raw === undefined ? Number.NaN : Number(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * 把某分组的值转成字段列表。
 * @param group 分组名
 * @param value 分组值
 * @returns 字段列表
 */
function fieldsOf(group: string, value: Record<string, unknown>): SettingsFieldDto[] {
  return Object.entries(value).map(([key, item]) => ({
    key,
    type: fieldTypeOf(item),
    value: item,
    ...(Array.isArray(item) ? { options: item.filter((entry): entry is string => typeof entry === 'string') } : {}),
    // info 执行环境与部署类字段属于高危配置，仅面板可改
    ...(group === 'execution' || group === 'deployment' ? { panelOnly: true } : {}),
  }));
}

/**
 * 按值推断字段类型。
 * @param value 字段值
 * @returns 类型
 */
function fieldTypeOf(value: unknown): SettingsFieldDto['type'] {
  if (typeof value === 'boolean') {
    return 'switch';
  }
  if (typeof value === 'number') {
    return 'number';
  }
  if (Array.isArray(value)) {
    return value.every((item) => typeof item === 'string') ? 'select' : 'rows';
  }
  if (value && typeof value === 'object') {
    return 'rules';
  }
  return 'text';
}

/**
 * 读取全部设置（五分组）。
 * @returns 设置 DTO
 */
export function readSettingsDto(): SettingsDto {
  const revision = readSettingsRevision();
  const groups: SettingsGroupDto[] = SETTINGS_GROUPS.map((group) => {
    const value = readSettingsBlock(group);
    return {
      group,
      fields: fieldsOf(group, value),
      history: [],
    };
  });
  const acceptMode = readSettingsBlock('eval').acceptMode;
  return {
    revision,
    groups,
    acceptMode: acceptMode === 'off' || acceptMode === 'auto' ? acceptMode : 'observe',
    policyVersion: getSuperAgentRuntime().domain.getValue('policy.version') ?? 'mandate-v1',
  };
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
    return channels.map((channel) => ({
      id: channel.id,
      kind: channel.type,
      title: channel.name || channel.id,
      enabled: channel.isActive,
      health: { state: channel.isActive ? 'ready' : 'starting' },
      facts: [],
      fields: [],
    }));
  } catch {
    // info 数据层未就绪时返回空列表：页面据此显示「没有启用的来源」，不伪造数据
    return [];
  }
}
