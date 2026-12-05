/**
 * 宿主 shell 进程：把一条命令作为独立进程启动、跟踪退出并支持超时与取消。
 *
 * 进程启动复用启动代理的真实进程句柄（启动/退出/超时/优雅停止），
 * 环境复用终端的非交互默认值，安全边界复用子进程守卫；命令文本可先经
 * URL 改写，前置脚本按 shell 语法族加载。守护进程进程规格与本地执行共用
 * 同一套调用形态。
 */
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import * as path from 'node:path';

import { getShellConfig, translateCommandForShell } from '../../../ai/tools/basics/executeCommandShell';
import { spawnLaunchProcess } from '../launch/launchProcessSpawn';
import type { NormalizedLaunchRequest } from '../launch/launchTypes';
import type { ProcSpec } from '../services/daemon/unified/protocol';
import { buildNonInteractiveEnv } from '../terminal/nonInteractiveEnvCore';
import { detectShellFamily, type TerminalShellFamily } from '../terminal/terminalCommandRunnerCore';
import type { RunCommandInput } from '../chat/runCommandSchemaCore';
import { hostCommandUrls } from './hostUrlsCore';
import { renderShellBuiltins } from './shellBuiltinCore';
import { ShellProcessHandleImpl } from './shellProcessHandle';
import type { ShellProcessSpec } from './shellProcessProtocol';
import { ShellOutputStream } from './shellStreamCore';
import type {
	ShellProcessHandle,
	ShellProcessInvocation,
	ShellProcessOptions,
	ShellProcessResult,
} from './shellProcessTypes';

/** 缺省命令截止时间（毫秒） */
const DEFAULT_TIMEOUT_MS = 300_000;

/**
 * 按 shell 语法族给路径加引号。
 * @param value 路径文本
 * @param family shell 语法族
 * @returns 可安全嵌入命令的路径
 */
function quoteForShell(value: string, family: TerminalShellFamily): string {
	if (family === 'powershell') return `'${value.replaceAll("'", "''")}'`;
	if (family === 'cmd') return `"${value.replaceAll('"', '""')}"`;
	// info POSIX 单引号内无转义：闭合后接转义单引号再重新打开
	return `'${value.replaceAll("'", `'\\''`)}'`;
}

/**
 * 构造前置脚本加载片段。
 * @param source 脚本路径
 * @param family shell 语法族
 * @returns 加载片段；未知语法族为空串
 */
function sourcePrefix(source: string, family: TerminalShellFamily): string {
	const quoted = quoteForShell(source, family);
	if (family === 'posix') return `. ${quoted} && `;
	if (family === 'powershell') return `. ${quoted}; `;
	if (family === 'cmd') return `call ${quoted} & `;
	return '';
}

/**
 * 归一化截止时间。
 * @param value 输入值
 * @returns 正整数毫秒
 */
function normalizeTimeout(value: number | undefined): number {
	if (value === undefined || !Number.isFinite(value) || value <= 0) return DEFAULT_TIMEOUT_MS;
	return Math.max(1, Math.floor(value));
}

/**
 * 解析 shell 进程的工作目录。
 * @param spec 命令规格
 * @param options 执行选项
 * @returns 绝对工作目录
 */
function resolveCwd(spec: ShellProcessSpec, options: ShellProcessOptions): string {
	return path.resolve(options.cwd ?? spec.cwd ?? process.cwd());
}

/**
 * 构造 shell 进程环境：智能体环境走终端非交互默认值，其余按原值复制。
 * @param options 执行选项
 * @returns 完整环境（值均为字符串）
 */
function resolveEnv(options: ShellProcessOptions): Record<string, string> {
	const base = options.env ?? process.env;
	if (options.agentEnv) {
		return buildNonInteractiveEnv({
			baseEnv: base,
			overrides: options.agentEnv,
			platform: process.platform,
			engineMarker: true,
		});
	}
	const env: Record<string, string> = {};
	for (const [key, value] of Object.entries(base)) {
		if (value !== undefined) env[key] = value;
	}
	return env;
}

/**
 * 解析 shell 调用形态（含 URL 改写、前置脚本与平台语法翻译）。
 * @param spec 命令规格
 * @param options 执行选项
 * @returns shell 可执行文件与参数
 */
export async function resolveShellProcessInvocation(
	spec: ShellProcessSpec,
	options: ShellProcessOptions = {},
): Promise<ShellProcessInvocation> {
	const config = getShellConfig();
	const family = detectShellFamily(config.shell);
	let command = options.urlBacking
		? await hostCommandUrls(spec.command, options.urlBacking, config.shell)
		: spec.command;
	// info 前置脚本只在进程启动时存在才加载，缺失时按普通命令执行
	if (spec.source !== undefined && existsSync(spec.source)) {
		command = sourcePrefix(spec.source, family) + command;
	}
	// info 内建命令定义放在最前；cmd 不支持非交互函数定义，保持原命令
	const builtinScript = options.builtins ? renderShellBuiltins(options.builtins) : '';
	if (builtinScript && family !== 'cmd') command = builtinScript + command;
	const translated = translateCommandForShell(command, config.shell);
	const args = family === 'cmd' ? ['/d', '/s', '/c', translated] : [...config.args, translated];
	return { application: config.shell, args, command: translated, family };
}

/**
 * 生成守护进程进程规格（与本地执行共用调用形态）。
 * @param spec 命令规格
 * @param options 执行选项
 * @returns 进程单位启动规格
 */
export async function buildShellProcessProcSpec(
	spec: ShellProcessSpec,
	options: ShellProcessOptions = {},
): Promise<ProcSpec> {
	const invocation = await resolveShellProcessInvocation(spec, options);
	return {
		application: invocation.application,
		args: invocation.args,
		env: resolveEnv(options),
		cwd: resolveCwd(spec, options),
		pty: false,
	};
}

/**
 * 启动 shell 进程。
 * @param spec 命令规格
 * @param options 执行选项
 * @returns 进程句柄
 */
export async function createShellProcess(
	spec: ShellProcessSpec,
	options: ShellProcessOptions = {},
): Promise<ShellProcessHandle> {
	const invocation = await resolveShellProcessInvocation(spec, options);
	const request: NormalizedLaunchRequest = {
		providerId: 'shell-process',
		kind: 'terminal',
		command: invocation.application,
		args: invocation.args,
		cwd: resolveCwd(spec, options),
		env: resolveEnv(options),
		timeoutMs: normalizeTimeout(options.timeoutMs),
	};
	// info 行缓冲增量流（配置了 onUpdate 才创建；stdout/stderr 各一条独立行缓冲）
	const stdoutStream = options.onUpdate
		? new ShellOutputStream({ stream: 'stdout', onUpdate: options.onUpdate })
		: undefined;
	const stderrStream = options.onUpdate
		? new ShellOutputStream({ stream: 'stderr', onUpdate: options.onUpdate })
		: undefined;
	const launch = spawnLaunchProcess(request, {
		id: options.id ?? randomUUID(),
		...(options.maxOutputChars !== undefined ? { maxOutputChars: options.maxOutputChars } : {}),
		...(options.stopGraceMs !== undefined ? { stopGraceMs: options.stopGraceMs } : {}),
		inheritEnv: false,
		...(stdoutStream || stderrStream
			? {
					onOutput: (channel: 'stdout' | 'stderr', chunk: string): void => {
						if (channel === 'stdout') {
							stdoutStream?.push(chunk);
						} else {
							stderrStream?.push(chunk);
						}
					},
				}
			: {}),
	});
	// info 进程结算时冲刷两条行缓冲，保证尾行（无换行结尾）也能投递
	const flushStreams = (): void => {
		stdoutStream?.flush();
		stderrStream?.flush();
	};
	return new ShellProcessHandleImpl({
		launch,
		command: invocation.command,
		traceCommand: spec.command,
		cwd: resolveCwd(spec, options),
		signal: options.signal,
		onSettled: flushStreams,
	});
}

/**
 * 启动并等待 shell 进程结束。
 * @param spec 命令规格
 * @param options 执行选项
 * @returns 执行结果
 */
export async function runShellProcess(
	spec: ShellProcessSpec,
	options: ShellProcessOptions = {},
): Promise<ShellProcessResult> {
	const handle = await createShellProcess(spec, options);
	return handle.wait();
}

/**
 * 把 run_command 输入映射为 shell 进程规格。
 * @param input run_command 参数
 * @returns 命令规格
 */
export function shellProcessSpecFromRunCommand(input: RunCommandInput): ShellProcessSpec {
	return input.cwd !== undefined ? { command: input.command, cwd: input.cwd } : { command: input.command };
}
