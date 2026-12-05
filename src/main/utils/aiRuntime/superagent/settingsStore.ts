// info Super-agent 设置与提示词的唯一读写源：面板路由与工具集共用同一组 KV 键
// info 读写同源是乐观锁成立的前提，任一处改键都会让另一端永远对不上修订号

import type { PromptConfigDto, PromptsDto, SettingsDto, SettingsGroupDto, SettingsFieldDto } from '../../../../shared/ide/superagent/dto';
import { SETTINGS_GROUPS } from '../../../../shared/ide/superagent/constants';
import type { SuperAgentDomainStore } from './domainStore';

/** 设置块 KV 前缀 */
export const SETTINGS_KEY_PREFIX = 'settings.';

/** 设置修订号 KV 键 */
export const SETTINGS_REVISION_KEY = `${SETTINGS_KEY_PREFIX}revision`;

/** 提示词修订号 KV 键 */
export const PROMPTS_REVISION_KEY = 'prompts.config';

/** 提示词配置体 KV 键 */
export const PROMPTS_CONFIG_KEY = 'prompts.config.body';

/** 策略版本 KV 键 */
export const POLICY_VERSION_KEY = 'policy.version';

/** 默认策略版本 */
export const DEFAULT_POLICY_VERSION = 'mandate-v1';

/**
 * 读取执行组默认模型（未设置或非法时返回空串）。
 * @param domain 领域存储
 * @returns 默认模型 id
 */
export function readExecutionDefaultModelOf(domain: SuperAgentDomainStore): string {
  const block = readSettingsBlockOf(domain, 'execution');
  const value = block.defaultModel;
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * 读取单个设置块（未保存或损坏时回落空对象）。
 * @param domain 领域存储
 * @param group 分组名
 * @returns 分组值
 */
export function readSettingsBlockOf(domain: SuperAgentDomainStore, group: string): Record<string, unknown> {
	const raw = domain.getValue(`${SETTINGS_KEY_PREFIX}${group}`);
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

/**
 * 读取设置修订号。
 * @param domain 领域存储
 * @returns 修订号
 */
export function readSettingsRevisionOf(domain: SuperAgentDomainStore): number {
	const raw = domain.getValue(SETTINGS_REVISION_KEY);
	const parsed = raw === undefined ? Number.NaN : Number(raw);
	return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * 保存一个设置块（乐观锁）。
 * @param domain 领域存储
 * @param group 分组名
 * @param value 分组值
 * @param baseRevision 基准修订号
 * @returns 新修订号
 * @throws Error 基准与当前不一致时（调用方转成契约错误码）
 */
export function saveSettingsBlockOf(
	domain: SuperAgentDomainStore,
	group: string,
	value: unknown,
	baseRevision: number,
): { revision: number } {
	const current = readSettingsRevisionOf(domain);
	if (!Number.isFinite(baseRevision) || baseRevision !== current) {
		throw new Error(`Revision conflict: expected ${current}, received ${String(baseRevision)}`);
	}
	const next = current + 1;
	domain.setValue(`${SETTINGS_KEY_PREFIX}${group}`, JSON.stringify(value));
	domain.setValue(SETTINGS_REVISION_KEY, String(next));
	return { revision: next };
}

/**
 * 读取提示词（修订号与配置体同源）。
 * @param domain 领域存储
 * @returns 提示词 DTO
 */
export function readPromptsOf(domain: SuperAgentDomainStore): PromptsDto {
	const raw = domain.getValue(PROMPTS_REVISION_KEY);
	const parsedRevision = raw === undefined ? Number.NaN : Number(raw);
	const body = domain.getValue(PROMPTS_CONFIG_KEY);
	let config: PromptConfigDto = { sections: {}, overrides: {}, skills: [] };
	if (body) {
		try {
			const parsed = JSON.parse(body) as Partial<PromptConfigDto>;
			config = {
				sections: parsed.sections ?? {},
				overrides: parsed.overrides ?? {},
				skills: parsed.skills ?? [],
			};
		} catch {
			// info 配置损坏时回落空配置，不阻断读取
		}
	}
	return { revision: Number.isFinite(parsedRevision) ? parsedRevision : 0, config, history: [] };
}

/**
 * 保存提示词（乐观锁）。
 * @param domain 领域存储
 * @param config 配置体
 * @param baseRevision 基准修订号
 * @returns 新修订号
 * @throws Error 基准与当前不一致时
 */
export function savePromptsOf(
	domain: SuperAgentDomainStore,
	config: unknown,
	baseRevision: number,
): { revision: number } {
	const raw = domain.getValue(PROMPTS_REVISION_KEY);
	const parsed = raw === undefined ? 0 : Number(raw);
	const current = Number.isFinite(parsed) ? parsed : 0;
	if (!Number.isFinite(baseRevision) || baseRevision !== current) {
		throw new Error(`Revision conflict: expected ${current}, received ${String(baseRevision)}`);
	}
	const next = current + 1;
	domain.setValue(PROMPTS_REVISION_KEY, String(next));
	domain.setValue(PROMPTS_CONFIG_KEY, JSON.stringify(config));
	return { revision: next };
}

/**
 * 读取策略版本。
 * @param domain 领域存储
 * @returns 策略版本
 */
export function readPolicyVersionOf(domain: SuperAgentDomainStore): string {
	return domain.getValue(POLICY_VERSION_KEY) ?? DEFAULT_POLICY_VERSION;
}

/**
 * 按值推断设置字段类型。
 * @param value 字段值
 * @returns 字段类型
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
		...(Array.isArray(item)
			? { options: item.filter((entry): entry is string => typeof entry === 'string') }
			: {}),
		// info 执行环境与部署类字段属于高危配置，仅面板可改
		...(group === 'execution' || group === 'deployment' ? { panelOnly: true } : {}),
	}));
}

/**
 * 读取全部设置（五分组）。
 * @param domain 领域存储
 * @returns 设置 DTO
 */
export function readSettingsDtoOf(domain: SuperAgentDomainStore): SettingsDto {
	const groups: SettingsGroupDto[] = SETTINGS_GROUPS.map((group) => ({
		group,
		fields: fieldsOf(group, readSettingsBlockOf(domain, group)),
		history: [],
	}));
	const acceptMode = readSettingsBlockOf(domain, 'eval').acceptMode;
	return {
		revision: readSettingsRevisionOf(domain),
		groups,
		acceptMode: acceptMode === 'off' || acceptMode === 'auto' ? acceptMode : 'observe',
		policyVersion: readPolicyVersionOf(domain),
	};
}
