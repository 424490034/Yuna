/**
 * MCP 添加向导的阶段与审查摘要纯函数。
 * 只负责阶段推进判定、密钥掩码与审查行构建，不触碰 UI 或后端契约。
 */

import type { McpServerConfig } from '../../types/mcpTypes';
import { formatMcpCommandPreview } from '../../utils/mcpFormUtils';

/** 向导阶段顺序：名称 → 传输 → 连接 → 鉴权 → 范围 → 审查 */
export const MCP_WIZARD_PHASES = ['name', 'transport', 'connection', 'auth', 'scope', 'review'] as const;

/** 向导阶段标识 */
export type McpWizardPhase = (typeof MCP_WIZARD_PHASES)[number];

/** 阶段展示状态：当前 / 已完成 / 未开始 */
export type McpWizardPhaseState = 'current' | 'completed' | 'pending';

/** 审查摘要字段键（对应 i18n 标签） */
export type McpWizardReviewKey = 'name' | 'transport' | 'command' | 'url' | 'auth' | 'scope';

/** 审查摘要单行 */
export interface McpWizardReviewRow {
	/** 字段键 */
	key: McpWizardReviewKey;
	/** 真实表单值（已格式化 / 已掩码） */
	value: string;
}

/**
 * 依据当前步计算各阶段展示状态。
 * 早于当前步为已完成，等于当前步为当前，其余为未开始。
 */
export function resolveMcpWizardPhaseStates(stepIndex: number): McpWizardPhaseState[] {
	return MCP_WIZARD_PHASES.map((_, index) => {
		if (index < stepIndex) {
			return 'completed';
		}
		if (index === stepIndex) {
			return 'current';
		}
		return 'pending';
	});
}

/**
 * 判断指定步是否满足进入下一步的条件。
 * 名称步要求名称非空；连接步按传输方式要求命令或 URL 非空；其余步默认放行。
 */
export function isMcpWizardStepValid(stepIndex: number, config: McpServerConfig): boolean {
	switch (MCP_WIZARD_PHASES[stepIndex]) {
		case 'name':
			return config.name.trim().length > 0;
		case 'connection':
			return config.transport === 'stdio'
				? (config.command ?? '').trim().length > 0
				: (config.url ?? '').trim().length > 0;
		default:
			return true;
	}
}

/** 密钥掩码：非空统一返回固定掩码点，绝不回显明文 */
export function maskMcpSecret(value: string | undefined): string {
	return value && value.trim().length > 0 ? '••••••' : '';
}

/** 构建鉴权摘要：逐项输出 "KEY=掩码"，空键跳过 */
function buildAuthSummary(entries: Record<string, string> | undefined): string {
	return Object.entries(entries ?? {})
		.filter(([key, value]) => key.trim().length > 0 && value.trim().length > 0)
		.map(([key, value]) => `${key}=${maskMcpSecret(value)}`)
		.join('\n');
}

/**
 * 构建保存前审查摘要：所有值均来自真实表单配置。
 * 命令仅 stdio 展示，URL 仅远程展示，鉴权按传输方式取 env 或 headers。
 */
export function buildMcpWizardReviewRows(config: McpServerConfig): McpWizardReviewRow[] {
	const isStdio = config.transport === 'stdio';
	return [
		{ key: 'name', value: config.name.trim() },
		{ key: 'transport', value: config.transport },
		{ key: 'command', value: isStdio ? formatMcpCommandPreview(config.command, config.args) : '' },
		{ key: 'url', value: isStdio ? '' : (config.url ?? '').trim() },
		{ key: 'auth', value: buildAuthSummary(isStdio ? config.env : config.headers) },
		{ key: 'scope', value: 'ide' },
	];
}
