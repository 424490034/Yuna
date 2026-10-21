/**
 * persistentServiceRunner — 常驻服务的注册入口（主进程侧）。
 *
 * 负责把「模型提交的服务注册参数」翻译成守护进程协议操作：
 * 组装启动规格 → 拉起守护进程客户端 → 注册服务 → 回显注册结果。
 * 守护进程不可用时降级为「服务状态不可用 + 错误原因」。
 */

import path from 'node:path';

import { createDaemonClient } from './daemonClient';
import { resolveBrokerScriptPath } from './brokerPath';
import { validateServiceRegistration } from './serviceRegistry';
import type { DaemonLifecycleMode, DaemonSpec } from './protocolTypes';

/** 注册服务参数 */
export type PersistentServiceRequest = {
	/** 服务名 */
	name: string;
	/** 命令文本 */
	command: string;
	/** 工作目录 */
	cwd?: string;
	/** 就绪握手条件 */
	ready?: { log?: string; port?: number; host?: string; timeout?: number };
	/** 生命周期模式 */
	mode?: DaemonLifecycleMode;
	/** 来源归属（完成通知回流用） */
	owner?: string;
	/** 注册表条目上限 */
	limit?: number;
	/** 工作区根 */
	workspaceRoot?: string;
	/** 用户数据目录 */
	userDataDir?: string;
	/** 诊断输出 */
	log?: (message: string) => void;
};

/** 注册结果 */
export type PersistentServiceResult = {
	/** 是否成功 */
	ok: boolean;
	/** 面向模型的回显文本 */
	text: string;
};

/**
 * 把命令文本拆成可执行程序与参数。
 *
 * 策略：命令整体交给 shell 执行（跨平台一致），因此用平台的 shell 作为
 * 可执行程序、命令文本作为单个参数。
 *
 * @param command 命令文本
 * @param platform 目标平台
 * @returns 启动规格的可执行程序与参数
 */
export function resolveServiceCommand(
	command: string,
	platform: NodeJS.Platform = process.platform,
): { application: string; args: string[] } {
	if (platform === 'win32') {
		const comspec = process.env.ComSpec ?? 'cmd.exe';
		return { application: comspec, args: ['/d', '/s', '/c', command] };
	}
	return { application: 'bash', args: ['-lc', command] };
}

/**
 * 就绪握手条件归一化：缺省超时 30 秒，秒转毫秒。
 * @param ready 模型提交的就绪条件
 * @returns 归一化后的就绪条件
 */
export function normalizeReadySpec(ready?: {
	log?: string;
	port?: number;
	host?: string;
	timeout?: number;
}): DaemonSpec['ready'] {
	if (!ready) {
		return undefined;
	}
	const timeoutSec = Math.max(0.05, Math.min(3600, ready.timeout ?? 30));
	const normalized: NonNullable<DaemonSpec['ready']> = { timeoutMs: Math.round(timeoutSec * 1000) };
	if (ready.log) {
		normalized.log = ready.log;
	}
	if (typeof ready.port === 'number') {
		normalized.port = ready.port;
	}
	if (ready.host) {
		normalized.host = ready.host;
	}
	return normalized;
}

/**
 * 注册常驻服务。
 * @param request 注册参数
 * @returns 注册结果
 */
export async function startPersistentService(
	request: PersistentServiceRequest,
): Promise<string> {
	const invalid = validateServiceRegistration(request.name);
	if (invalid) {
		return `error: ${invalid}`;
	}
	if (!request.workspaceRoot) {
		return 'error: persistent service requires an open workspace';
	}
	const userDataDir = request.userDataDir ?? process.cwd();
	const brokerScriptPath = resolveBrokerScriptPath();
	const { application, args } = resolveServiceCommand(request.command);
	const mode = request.mode ?? 'session';
	const spec: DaemonSpec = {
		name: request.name.trim(),
		application,
		args,
		env: {},
		cwd: request.cwd ?? request.workspaceRoot,
		pty: false,
		restart: 'no',
		persist: mode === 'persist' || mode === 'detached',
		detached: mode === 'detached',
	};
	const ready = normalizeReadySpec(request.ready);
	if (ready) {
		spec.ready = ready;
	}
	let client;
	try {
		client = await createDaemonClient({
			userDataDir,
			projectDir: request.workspaceRoot,
			brokerScriptPath,
			...(request.log ? { log: request.log } : {}),
		});
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		return `error: service status unavailable: ${message}`;
	}
	try {
		const result = (await client.request({
			op: 'start',
			spec,
			owner: request.owner,
			replace: true,
			awaitReady: true,
		})) as { daemon: { name: string; state: string; pid?: number }; readyTimedOut: boolean };
		const lines = [
			`registered persistent service "${result.daemon.name}" (state=${result.daemon.state}${result.daemon.pid ? `, pid=${result.daemon.pid}` : ''}, mode=${mode})`,
		];
		if (result.readyTimedOut) {
			lines.push(
				'readiness timed out; the service is still running — read its log to decide what to do next',
			);
		}
		lines.push(
			'the service survives conversation boundaries; list / stop / restart it with the service tools, and wait for it with the wait tool',
		);
		return lines.join('\n');
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		return `error: service status unavailable: ${message}`;
	} finally {
		client.close();
	}
}

/**
 * 拼接服务日志的可读路径（供模型定位日志文件）。
 * @param runtimeDir 作用域运行时目录
 * @param serviceName 服务名
 * @returns 日志路径
 */
export function serviceLogLocation(runtimeDir: string, serviceName: string): string {
	return path.join(runtimeDir, 'daemons', serviceName, 'output.log');
}
