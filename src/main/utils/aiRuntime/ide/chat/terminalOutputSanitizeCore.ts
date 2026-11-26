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
import { COMMAND_MAX_OUTPUT_CHARS, truncateCommandOutput } from './shellCommandCore';
import { createShellOutputSpillWriter } from './commandOutputSpill';

/** 终端输出溢出落盘选项（会话身份与工件目录；缺省不落盘） */
export interface TerminalOutputSpillOptions {
	/** 稳定会话 id（local:// 根派生源） */
	sessionId: string;
	/** 会话工件目录（local:// 根首选父目录） */
	artifactsDir?: string;
}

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
	/** 超限输出落盘选项（命中时把完整输出写入 local:// 根并提示回读路径） */
	spill?: TerminalOutputSpillOptions;
}

/** 净化结果 */
export interface TerminalOutputSanitizeResult {
	/** 投喂模型的文本 */
	text: string;
	/** 附加说明（压缩提示） */
	notice: string;
	/** 完整输出回读地址（未落盘时为空串） */
	artifactPath: string;
}

/** 超限输出落盘：完整原文写入会话 local:// 根，返回回读地址与提示 */
function spillOverflowOutput(
	output: string,
	options: TerminalOutputSpillOptions | undefined,
): { artifactPath: string; notice: string } {
	if (!options || output.length <= COMMAND_MAX_OUTPUT_CHARS) {
		return { artifactPath: '', notice: '' };
	}
	const writer = createShellOutputSpillWriter({
		sessionId: options.sessionId,
		...(options.artifactsDir ? { artifactsDir: options.artifactsDir } : {}),
	});
	if (!writer) {
		return { artifactPath: '', notice: '' };
	}
	writer.append(Buffer.from(output, 'utf8'));
	const result = writer.finalize();
	if (!result.spilled) {
		return { artifactPath: '', notice: '' };
	}
	return {
		artifactPath: result.logRelPath,
		notice: `\n[full output written to ${result.logRelPath} (${result.totalBytes} bytes); use read/grep on it for earlier output]`,
	};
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
	// info 完整输出优先落盘（在截断前写原文），截断提示因此可给出可回读地址而非仅说明未持久化
	const spill = spillOverflowOutput(stripped, input.spill);
	const truncated = truncateCommandOutput(
		minimized.text,
		spill.artifactPath ? { artifactPath: spill.artifactPath } : undefined,
	);
	return {
		text: truncated,
		notice: `${minimized.notice}${spill.notice}`,
		artifactPath: spill.artifactPath,
	};
}
