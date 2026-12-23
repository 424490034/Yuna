/** 工具执行结果 footer 的纯格式化逻辑（退出码/耗时/超时 → 展示计划）。 */

import type { TFunction } from '../i18n';

/** footer 语义色调 */
export type ToolFooterTone = 'success' | 'error' | 'timedOut' | 'muted';

/** footer 原始输入（来自工具渲染细节） */
export interface ToolFooterInput {
	/** 退出码（0 为合法成功值） */
	exitCode?: number;
	/** 执行耗时（毫秒） */
	durationMs?: number;
	/** 是否超时 */
	timedOut?: boolean;
}

/** footer 展示计划（各字段缺失时不产出对应文案） */
export interface ToolFooterPlan {
	/** 语义色调 */
	tone: ToolFooterTone;
	/** 成功/失败/超时状态文案 */
	statusLabel?: string;
	/** 人类可读耗时文案 */
	durationLabel?: string;
	/** 退出码文案 */
	exitCodeLabel?: string;
	/** 独立超时标记（与退出码同时存在时展示） */
	timedOutLabel?: string;
}

/** bash/shell 类命令工具名（footer 仅对这些工具展示） */
const SHELL_TOOL_NAMES = new Set(['bash', 'shell', 'execute_command', 'run_command', 'terminal']);

/**
 * 判定是否为 bash/shell 类命令工具。
 * @param name 工具名
 * @returns 命中返回 true
 */
export function isShellCommandTool(name: string): boolean {
	return SHELL_TOOL_NAMES.has(name.trim().toLowerCase());
}

/**
 * 毫秒时长格式化为人类可读文本（无效或负值返回 undefined）。
 * @param raw 毫秒数
 * @returns 形如 `250ms` / `1.5s` / `1m5s` / `1h` 的文本
 */
export function formatToolDurationMs(raw: number | undefined): string | undefined {
	if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) {
		return undefined;
	}
	if (raw < 1000) {
		return `${Math.floor(raw)}ms`;
	}
	if (raw < 60_000) {
		const tenths = Math.round(raw / 100);
		return tenths < 600 ? `${(tenths / 10).toFixed(1)}s` : '1m';
	}
	if (raw < 3_600_000) {
		const minutes = Math.floor(raw / 60_000);
		const seconds = Math.floor((raw % 60_000) / 1000);
		return seconds > 0 ? `${minutes}m${seconds}s` : `${minutes}m`;
	}
	const hours = Math.floor(raw / 3_600_000);
	const minutes = Math.floor((raw % 3_600_000) / 60_000);
	return minutes > 0 ? `${hours}h${minutes}m` : `${hours}h`;
}

/**
 * 构造工具卡执行结果 footer。
 * 仅在存在退出码、耗时或超时字段时返回；各条目独立按字段存在展示。
 * @param input 执行结果字段
 * @param t 翻译函数
 * @returns footer 计划；无任何字段返回 null
 */
export function buildToolCardFooter(
	input: ToolFooterInput,
	t: TFunction,
): ToolFooterPlan | null {
	const hasExitCode = typeof input.exitCode === 'number' && Number.isFinite(input.exitCode);
	const timedOut = input.timedOut === true;
	const durationLabel = formatToolDurationMs(input.durationMs);
	if (!hasExitCode && !timedOut && durationLabel === undefined) {
		return null;
	}
	const failed = hasExitCode && input.exitCode !== 0;
	const tone: ToolFooterTone = timedOut
		? 'timedOut'
		: !hasExitCode
			? 'muted'
			: failed
				? 'error'
				: 'success';
	const statusLabel = hasExitCode
		? failed
			? t('agent.toolCard.footer.failed')
			: t('agent.toolCard.footer.success')
		: timedOut
			? t('agent.toolCard.footer.timedOut')
			: undefined;
	return {
		tone,
		...(statusLabel ? { statusLabel } : {}),
		...(durationLabel
			? { durationLabel: t('agent.toolCard.footer.duration', { duration: durationLabel }) }
			: {}),
		...(hasExitCode
			? { exitCodeLabel: t('agent.toolCard.footer.exitCode', { code: String(input.exitCode) }) }
			: {}),
		...(timedOut && hasExitCode
			? { timedOutLabel: t('agent.toolCard.footer.timedOut') }
			: {}),
	};
}
