/**
 * runCommandSchemaCore — run_command 工具的输入 schema 构建。
 *
 * 能力门控：pty 通道能力与后台化命令能力关闭时，对应参数不进入 schema
 * （模型看不到该能力）；显式传入时由执行侧报错，不静默忽略。
 *
 * schema 用 catchall 保留未知键：能力关闭时模型若仍显式传入该参数，
 * 执行侧能读到并给出明确报错（而非被静默丢弃）。
 */

import { z } from 'zod';

/** 通道能力开关 */
export interface RunCommandCapabilities {
	/** pty 通道能力（关闭时不暴露 pty 参数） */
	ptyEnabled: boolean;
	/** 后台化命令能力（关闭时不暴露 async 参数） */
	backgroundEnabled: boolean;
}

/**
 * run_command 输入 schema 的基础 shape 类型（恒存字段）。
 *
 * async / pty 为能力门控字段：开启时才写入 shape（运行时决定），
 * 因此不属于基础 shape；对外的输入类型见 RunCommandInput。
 */
export type RunCommandInputShape = {
	command: z.ZodString;
	timeout: z.ZodOptional<z.ZodNumber>;
	cwd: z.ZodOptional<z.ZodString>;
};

/** 能力门控字段的 shape 形态（写入基础 shape 时用） */
type GatedShape = RunCommandInputShape & {
	async?: z.ZodOptional<z.ZodBoolean>;
	pty?: z.ZodOptional<z.ZodBoolean>;
};

/** run_command 输入（能力门控下 async / pty 可缺省） */
export type RunCommandInput = {
	command: string;
	timeout?: number;
	cwd?: string;
	async?: boolean;
	pty?: boolean;
};

/**
 * 构建 run_command 输入 schema。
 * @param capabilities 通道能力开关
 * @returns 输入 schema
 */
export function buildRunCommandInputSchema(capabilities: RunCommandCapabilities) {
	const shape: RunCommandInputShape = {
		command: z.string().min(1).describe('Shell command to execute'),
		timeout: z
			.number()
			.optional()
			.describe(
				'Timeout in seconds for the command deadline; 0 disables the deadline; ' +
					'nonzero values are clamped to 1-3600',
			),
		cwd: z
			.string()
			.optional()
			.describe(
				'Working directory inside the workspace (relative or absolute). ' +
					'Use it instead of a leading `cd` in the command; a `cd` inside the command still applies on top of it.',
			),
	};
	const gated = shape as GatedShape;
	if (capabilities.backgroundEnabled) {
		// info 能力开启：async 参数进入 schema，模型可见
		gated.async = z
			.boolean()
			.optional()
			.describe('Background immediately without foreground waiting');
	}
	if (capabilities.ptyEnabled) {
		// info 能力开启：pty 参数进入 schema，模型可见
		gated.pty = z
			.boolean()
			.optional()
			.describe('Run in a persistent terminal session: the command keeps running and the session id is returned immediately');
	}
	// info catchall 保留未知键：能力关闭时显式传入能被执行侧识别并报错
	return z.object(shape).catchall(z.unknown());
}
