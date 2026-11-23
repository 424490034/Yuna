/**
 * terminalOutputSanitizeCore — 终端通道输出投喂模型前的净化核心。
 *
 * 固定顺序：剥离 ANSI 控制序列 → 输出压缩（复用既有 minimizer）→ 超限裁剪。
 * 会话自身的输出缓冲保持原始内容不变，净化只作用于返回给模型的副本。
 *
 * 压缩仅适用于**单条命令的输出**（一次性 run / exec / 会话内执行）；
 * 读取整个会话缓冲（terminal read）是多命令混合的记录，压缩会误删内容，因此不参与压缩。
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
	/** 退出码（未取得时为 null，表示压缩策略不按成功分支处理） */
	exitCode: number | null;
	/** 工作区根（压缩时落盘原文用） */
	workspaceRoot?: string;
	/** 是否参与压缩（整段会话记录传 false） */
	compress?: boolean;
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
	// info 无 ESC 字节时跳过三遍正则替换，避免对大输出做无收益全文扫描
	const stripped = input.output.includes('\u001b')
		? stripAnsiControlSequences(input.output)
		: input.output;
	// info 退出码未知时不压缩：minimizer 的成功分支会按退出码选过滤策略，退出码缺失时按失败处理会误删内容
	const compress = input.compress !== false && input.exitCode !== null;
	const minimized = compress
		? minimizeShellOutput({
				command: input.command,
				output: stripped,
				exitCode: input.exitCode as number,
				workspaceRoot: input.workspaceRoot,
			})
		: { text: stripped, notice: '' };
	const truncated = truncateCommandOutput(minimized.text);
	return { text: truncated, notice: minimized.notice };
}
