/**
 * runCommandSchemaCore — run_command 工具的输入 schema 构建。
 *
 * 能力门控：pty 通道能力、后台化命令能力与常驻服务能力关闭时，对应参数
 * 不进入 schema（模型看不到该能力）；显式传入时由执行侧报错，不静默忽略。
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
	/** 常驻服务能力（关闭时不暴露 name / ready / mode 参数） */
	serviceEnabled?: boolean;
}

/**
 * run_command 输入 schema 的基础 shape 类型（恒存字段）。
 *
 * async / pty / name / ready / mode 为能力门控字段：开启时才写入 shape
 * （运行时决定），因此不属于基础 shape；对外的输入类型见 RunCommandInput。
 */
export type RunCommandInputShape = {
	command: z.ZodString;
	timeout: z.ZodOptional<z.ZodNumber>;
	cwd: z.ZodOptional<z.ZodString>;
	notify: z.ZodOptional<z.ZodString>;
};

/** 生命周期模式的枚举取值 */
const LIFECYCLE_MODE_VALUES = ['session', 'persist', 'detached'] as const;

/** 能力门控字段的 shape 形态（写入基础 shape 时用） */
type GatedShape = RunCommandInputShape & {
	async?: z.ZodOptional<z.ZodBoolean>;
	pty?: z.ZodOptional<z.ZodBoolean>;
	name?: z.ZodOptional<z.ZodString>;
	ready?: z.ZodOptional<z.ZodObject<DaemonReadyShape>>;
	mode?: z.ZodOptional<z.ZodEnum<{ session: 'session'; persist: 'persist'; detached: 'detached' }>>;
};

/** 就绪握手条件的 shape */
type DaemonReadyShape = {
	log: z.ZodOptional<z.ZodString>;
	port: z.ZodOptional<z.ZodNumber>;
	host: z.ZodOptional<z.ZodString>;
	timeout: z.ZodOptional<z.ZodNumber>;
};

/** run_command 输入（能力门控下 async / pty / 服务参数可缺省） */
export type RunCommandInput = {
	command: string;
	timeout?: number;
	cwd?: string;
	notify?: string;
	async?: boolean;
	pty?: boolean;
	name?: string;
	ready?: { log?: string; port?: number; host?: string; timeout?: number };
	mode?: 'session' | 'persist' | 'detached';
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
		notify: z
			.string()
			.optional()
			.describe(
				'Regex for background output lines worth reporting while the command still runs. ' +
					'Matching lines are delivered as system notices (batched); the command keeps running. ' +
					'Use it for watches/servers (e.g. "ERROR|WARN|listening").',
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
	if (capabilities.serviceEnabled) {
		// info 能力开启：常驻服务参数进入 schema，模型可见
		gated.name = z
			.string()
			.optional()
			.describe(
				'Persistent service name (1-48 chars: letters, digits, dot, underscore, hyphen). ' +
					'Providing it registers the command as a persistent service that survives conversation boundaries.',
			);
		gated.ready = z
			.object({
				log: z.string().optional().describe('Regex matched against the service log to detect readiness'),
				port: z.number().optional().describe('TCP port that must accept connections for readiness'),
				host: z.string().optional().describe('Host to probe for port readiness (default 127.0.0.1)'),
				timeout: z.number().optional().describe('Readiness wait limit in seconds (default 30)'),
			})
			.optional()
			.describe('Readiness handshake for a persistent service; give a log regex, a port, or both');
		gated.mode = z
			.enum(LIFECYCLE_MODE_VALUES)
			.optional()
			.describe(
				'Lifecycle mode: session (dies with the app), persist (survives app restarts), ' +
					'detached (runs independently of the app). Fixed at registration time.',
			);
	}
	// info catchall 保留未知键：能力关闭时显式传入能被执行侧识别并报错
	return z.object(shape).catchall(z.unknown());
}
