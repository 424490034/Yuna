/**
 * terminalOutputSanitizeCore — 终端通道输出投喂模型前的净化核心。
 *
 * 固定顺序：剥离 ANSI 控制序列 → 输出压缩（复用既有 minimizer）→ 超限裁剪。
 * 会话自身的输出缓冲保持原始内容不变，净化只作用于返回给模型的副本。
 */

import { stripAnsiControlSequences } from '../terminal/ansiStripCore';
import { minimizeShellOutput } from './tools/shellIntegration';
import { truncateCommandOutput } from './shellCommandCore';

/** 净化输入 */
export interface TerminalOutputSanitizeInput {
	/** 执行的命令（压缩策略按命令形态判定） */
	command: string;
	/** 原始输出 */
	output: string;
	/** 退出码 */
	exitCode: number;
	/** 工作区根（压缩时落盘原文用） */
	workspaceRoot?: string;
}

/** 净化结果 */
export interface TerminalOutputSanitizeResult {
	/** 投喂模型的文本 */
	text: string;
	/** 附加说明（压缩提示） */
	notice: string;
}

/** 净化终端通道输出（ANSI 剥离 → 压缩 → 裁剪） */
export function sanitizeTerminalOutputForModel(input: TerminalOutputSanitizeInput): TerminalOutputSanitizeResult {
	const stripped = stripAnsiControlSequences(input.output);
	const minimized = minimizeShellOutput({
		command: input.command,
		output: stripped,
		exitCode: input.exitCode,
		workspaceRoot: input.workspaceRoot,
	});
	const truncated = truncateCommandOutput(minimized.text);
	return { text: truncated, notice: minimized.notice };
}
