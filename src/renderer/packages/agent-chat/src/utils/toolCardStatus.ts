/** 工具卡状态点解析：把结果、退出码、超时归一为成功/失败/超时三态。 */

/** 状态点语义 */
export type ToolCardStatusKind = 'success' | 'error' | 'timeout';

/** 状态点输入 */
export interface ToolCardStatusInput {
	/** 是否已有结果 */
	hasResult: boolean;
	/** 工具成功标记 */
	success?: boolean;
	/** 命令退出码（0 为合法成功值） */
	exitCode?: number;
	/** 是否超时 */
	timedOut?: boolean;
}

/**
 * 解析工具卡状态点。
 * 优先级：超时 > 退出码非零 > 显式失败 > 成功；无结果且未超时返回 null。
 * @param input 状态输入
 * @returns 状态语义；等待中返回 null
 */
export function resolveToolCardStatus(input: ToolCardStatusInput): ToolCardStatusKind | null {
	if (!input.hasResult && input.timedOut !== true) {
		return null;
	}
	if (input.timedOut === true) {
		return 'timeout';
	}
	if (typeof input.exitCode === 'number' && Number.isFinite(input.exitCode) && input.exitCode !== 0) {
		return 'error';
	}
	if (input.success === false) {
		return 'error';
	}
	return 'success';
}

/**
 * 状态点 CSS 修饰名。
 * @param kind 状态语义
 * @returns 对应的修饰名
 */
export function toolCardStatusModifier(kind: ToolCardStatusKind): 'ok' | 'err' | 'timeout' {
	if (kind === 'timeout') {
		return 'timeout';
	}
	return kind === 'error' ? 'err' : 'ok';
}

/**
 * 状态点文案键。
 * @param kind 状态语义
 * @returns i18n 文案键
 */
export function toolCardStatusLabelKey(kind: ToolCardStatusKind): string {
	if (kind === 'timeout') {
		return 'agent.toolCard.footer.timedOut';
	}
	return kind === 'error' ? 'agent.toolCard.footer.failed' : 'agent.toolCard.footer.success';
}
