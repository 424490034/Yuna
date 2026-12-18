/**
 * 智能体行为设置数值字段校验核。
 *
 * 集中定义各数值字段的 min/max/default 与整数约束，并提供纯函数校验、
 * 取值归一与落盘前清洗；面板输入与选择器统一走本模块，避免各处手写
 * `Number(raw) || fallback` 造成 NaN 静默落盘或越界值被保存。
 */

import type { AgentCustomization } from '../types/agentSettingsTypes';

/** 受管的行为设置数值字段键 */
export type AgentNumericFieldKey =
	| 'maxToolRounds'
	| 'serviceRegistryLimit'
	| 'roundHardTimeoutMs'
	| 'toolApprovalIdleTimeoutMs'
	| 'askTimeoutSeconds'
	| 'workpoolMaxConcurrency'
	| 'providerMaxConcurrency';

/** 单个数值字段的约束定义 */
export interface AgentNumericFieldSpec {
	/** 允许的最小值（含） */
	readonly min: number;
	/** 允许的最大值（含） */
	readonly max: number;
	/** 字段未设置或非法时展示/恢复的默认值 */
	readonly defaultValue: number;
	/** 是否要求整数 */
	readonly integer: boolean;
}

/** 各字段约束（与主进程读取与设置目录的语义一致） */
export const AGENT_NUMERIC_FIELD_SPECS: Readonly<Record<AgentNumericFieldKey, AgentNumericFieldSpec>> = {
	/** 单轮最大工具步数：0=不限制，未设置由后端按 50 处理 */
	maxToolRounds: { min: 0, max: 10000, defaultValue: 50, integer: true },
	/** 常驻服务注册表条目上限：1-64，默认 16 */
	serviceRegistryLimit: { min: 1, max: 64, defaultValue: 16, integer: true },
	/** 单轮硬超时（ms）：0=不限制，默认 4 小时 */
	roundHardTimeoutMs: { min: 0, max: 86_400_000, defaultValue: 14_400_000, integer: true },
	/** 工具审批空闲超时（ms）：0=关闭，默认关闭 */
	toolApprovalIdleTimeoutMs: { min: 0, max: 3_600_000, defaultValue: 0, integer: true },
	/** ask 表单超时（秒）：0=关闭，默认关闭，主进程上限 3600 */
	askTimeoutSeconds: { min: 0, max: 3600, defaultValue: 0, integer: true },
	/** workpool 并发上限：至少 1，默认 4 */
	workpoolMaxConcurrency: { min: 1, max: 32, defaultValue: 4, integer: true },
	/** provider 并发上限：0=不限，默认 4 */
	providerMaxConcurrency: { min: 0, max: 32, defaultValue: 4, integer: true },
};

/** 校验失败原因 */
export type AgentNumericValidationError = 'empty' | 'not-number' | 'not-integer' | 'out-of-range';

/** 校验结果（成功时携带归一后的数值） */
export interface AgentNumericValidationResult {
	/** 是否通过校验 */
	ok: boolean;
	/** 通过时的数值 */
	value?: number;
	/** 失败原因 */
	error?: AgentNumericValidationError;
}

/** 取值来源：有效值 / 未设置走默认 / 非法值回退默认 */
export interface AgentNumericResolvedValue {
	/** 展示值 */
	value: number;
	/** 取值来源 */
	source: 'value' | 'default' | 'invalid';
}

/** 把原始输入解析为有限数字（空串与非数字返回 NaN） */
function parseNumericRaw(raw: unknown): number {
	if (typeof raw === 'number') {
		return raw;
	}
	if (typeof raw === 'string') {
		const trimmed = raw.trim();
		return trimmed === '' ? Number.NaN : Number(trimmed);
	}
	return Number.NaN;
}

/** 校验一个已解析的数值是否满足字段约束 */
export function validateAgentNumericValue(
	raw: unknown,
	spec: AgentNumericFieldSpec,
): AgentNumericValidationResult {
	const parsed = parseNumericRaw(raw);
	if (!Number.isFinite(parsed)) {
		return { ok: false, error: 'not-number' };
	}
	if (spec.integer && !Number.isInteger(parsed)) {
		return { ok: false, error: 'not-integer' };
	}
	if (parsed < spec.min || parsed > spec.max) {
		return { ok: false, error: 'out-of-range' };
	}
	return { ok: true, value: parsed };
}

/** 校验原始字符串输入（空串单独归类，便于提示用户补全） */
export function validateAgentNumericInput(
	raw: string,
	spec: AgentNumericFieldSpec,
): AgentNumericValidationResult {
	if (raw.trim() === '') {
		return { ok: false, error: 'empty' };
	}
	return validateAgentNumericValue(raw, spec);
}

/** 解析字段当前展示值：未设置走默认，非法值也回退默认并标记来源 */
export function resolveAgentNumericFieldValue(
	raw: unknown,
	spec: AgentNumericFieldSpec,
): AgentNumericResolvedValue {
	if (raw === undefined || raw === null) {
		return { value: spec.defaultValue, source: 'default' };
	}
	const result = validateAgentNumericValue(raw, spec);
	if (result.ok && result.value !== undefined) {
		return { value: result.value, source: 'value' };
	}
	return { value: spec.defaultValue, source: 'invalid' };
}

/** 落盘前清洗：保留未设置态，非法值返回 undefined 交由后端默认处理 */
export function sanitizeAgentNumericFieldValue(
	raw: unknown,
	spec: AgentNumericFieldSpec,
): number | undefined {
	if (raw === undefined || raw === null) {
		return undefined;
	}
	const result = validateAgentNumericValue(raw, spec);
	return result.ok ? result.value : undefined;
}

/** 受管数值字段键清单（顺序与面板展示一致，供整包清洗复用） */
const AGENT_NUMERIC_FIELD_KEYS: readonly AgentNumericFieldKey[] = [
	'maxToolRounds',
	'serviceRegistryLimit',
	'roundHardTimeoutMs',
	'toolApprovalIdleTimeoutMs',
	'askTimeoutSeconds',
	'workpoolMaxConcurrency',
	'providerMaxConcurrency',
];

/** 整包清洗行为设置数值字段：非法值归一为未设置，合法值与缺省态原样保留 */
export function sanitizeAgentNumericFields(value: AgentCustomization): AgentCustomization {
	// info 逐字段清洗，非法值落 undefined 交由后端默认兜底
	const next: AgentCustomization = { ...value };
	for (const key of AGENT_NUMERIC_FIELD_KEYS) {
		next[key] = sanitizeAgentNumericFieldValue(value[key], AGENT_NUMERIC_FIELD_SPECS[key]);
	}
	return next;
}
