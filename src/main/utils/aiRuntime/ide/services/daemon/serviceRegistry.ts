/**
 * serviceRegistry — 常驻服务注册表（客户端侧装配）。
 *
 * 注册表是「工具动作 → 守护进程」的装配层：把模型的抽象操作
 * （列举 / 停止 / 重启 / 读日志 / 等待 / 输入 / 改模式）翻译成协议操作，
 * 并把守护进程不可用的情况降级为「服务状态不可用 + 错误原因」，
 * 而不是抛异常中断整轮对话。
 */

import { createDaemonClient, type DaemonClient } from './daemonClient';
import type {
	DaemonLifecycleMode,
	DaemonOperation,
	DaemonSnapshot,
} from './protocolTypes';
import {
	createServiceRegistry,
	exceedsRegistryLimit,
	formatServiceStatus,
	isBlankServiceName,
	isValidServiceName,
	SERVICE_REGISTRY_DEFAULT_LIMIT,
	type ServiceRegistry,
} from './serviceRegistryCore';

/** 服务操作面 */
export type ServiceOperations = {
	/** 列举作用域内全部服务 */
	list: () => Promise<DaemonSnapshot[]>;
	/** 按名查询 */
	find: (name: string) => Promise<DaemonSnapshot | undefined>;
	/** 状态文案 */
	statusText: (snapshot: DaemonSnapshot) => string;
	/** 读取日志 */
	logs: (name: string, options?: { lines?: number; head?: boolean; grep?: string }) => Promise<string>;
	/** 停止服务 */
	stop: (name: string) => Promise<DaemonSnapshot>;
	/** 重启服务 */
	restart: (name: string) => Promise<DaemonSnapshot>;
	/** 发送输入 */
	send: (name: string, data: string) => Promise<DaemonSnapshot>;
	/** 切换生命周期模式 */
	mode: (name: string, mode: DaemonLifecycleMode) => Promise<DaemonSnapshot>;
	/** 等待服务就绪或退出 */
	wait: (
		name: string,
		target: 'ready' | 'exit',
		options?: { timeoutMs?: number },
	) => Promise<{ snapshot: DaemonSnapshot; timedOut: boolean }>;
};

/** 服务注册表 */
export type ServiceRegistryService = {
	/** 操作面 */
	operations: ServiceOperations;
	/** 长驻守护进程客户端（调用方复用，避免短生命周期客户端触发守护进程空闲退出） */
	client: DaemonClient;
	/** 当前服务条目数 */
	size: () => number;
	/** 释放资源 */
	dispose: () => void;
};

/** 注册表选项 */
export type ServiceRegistryOptions = {
	/** 守护进程客户端 */
	client: DaemonClient;
	/** 条目数量上限 */
	limit?: number;
	/** 来源归属（完成通知回流用） */
	owner?: string;
	/** 诊断输出 */
	log?: (message: string) => void;
};

/** 停止服务的等待上界（毫秒） */
const STOP_TIMEOUT_MS = 5000;

/** 等待就绪的缺省上界（毫秒） */
const WAIT_DEFAULT_TIMEOUT_MS = 30_000;

/**
 * 创建常驻服务注册表。
 * @param options 注册表选项
 * @returns 注册表实例
 */
export function createServiceRegistryService(options: ServiceRegistryOptions): ServiceRegistryService {
	const registry: ServiceRegistry = createServiceRegistry(
		options.limit ?? SERVICE_REGISTRY_DEFAULT_LIMIT,
	);
	const log = options.log ?? ((): void => undefined);

	/** 执行协议操作；守护进程不可用时降级为「服务状态不可用 + 错误原因」 */
	const run = async (operation: DaemonOperation): Promise<unknown> => {
		try {
			return await options.client.request(operation);
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			log(`daemon operation ${operation.op} failed: ${message}`);
			throw new Error(`service status unavailable: ${message}`);
		}
	};

	/** 把快照登记进本地注册表 */
	const track = (snapshot: DaemonSnapshot): void => {
		if (!registry.get(snapshot.name)) {
			if (exceedsRegistryLimit(registry.size(), options.limit ?? SERVICE_REGISTRY_DEFAULT_LIMIT)) {
				log(`service registry is at its limit; ${snapshot.name} was not tracked locally`);
				return;
			}
		}
		registry.put({
			name: snapshot.name,
			snapshot,
			owner: options.owner,
			registeredAt: Date.now(),
		});
	};

	const operations: ServiceOperations = {
		list: async () => {
			const result = (await run({ op: 'list' })) as { daemons: DaemonSnapshot[] };
			for (const snapshot of result.daemons) {
				track(snapshot);
			}
			return result.daemons;
		},
		find: async (name: string) => {
			const result = (await run({ op: 'describe', name })) as { daemon: DaemonSnapshot };
			track(result.daemon);
			return result.daemon;
		},
		statusText: (snapshot: DaemonSnapshot) => formatServiceStatus(snapshot, Date.now()),
		logs: async (name, logOptions) => {
			const result = (await run({
				op: 'logs',
				name,
				lines: logOptions?.lines ?? 200,
				head: logOptions?.head ?? false,
				follow: false,
				timeoutMs: 1000,
				...(logOptions?.grep ? { grep: logOptions.grep } : {}),
			})) as { text: string };
			return result.text;
		},
		stop: async (name: string) => {
			const result = (await run({ op: 'stop', name, timeoutMs: STOP_TIMEOUT_MS })) as {
				daemon: DaemonSnapshot;
			};
			track(result.daemon);
			return result.daemon;
		},
		restart: async (name: string) => {
			const result = (await run({ op: 'restart', name })) as { daemon: DaemonSnapshot };
			track(result.daemon);
			return result.daemon;
		},
		send: async (name: string, data: string) => {
			const result = (await run({ op: 'send', name, data })) as { daemon: DaemonSnapshot };
			track(result.daemon);
			return result.daemon;
		},
		mode: async (name: string, mode: DaemonLifecycleMode) => {
			const result = (await run({ op: 'mode', name, mode })) as { daemon: DaemonSnapshot };
			track(result.daemon);
			return result.daemon;
		},
		wait: async (name, target, waitOptions) => {
			const result = (await run({
				op: 'wait',
				name,
				for: target,
				timeoutMs: waitOptions?.timeoutMs ?? WAIT_DEFAULT_TIMEOUT_MS,
			})) as { daemon: DaemonSnapshot; timedOut: boolean };
			track(result.daemon);
			return { snapshot: result.daemon, timedOut: result.timedOut };
		},
	};

	return {
		operations,
		client: options.client,
		size: () => registry.size(),
		dispose: () => {
			registry.list().forEach((entry) => registry.remove(entry.name));
		},
	};
}

/**
 * 校验模型提交的服务注册参数。
 * @param name 服务名
 * @returns 错误说明；参数合法时为 null
 */
export function validateServiceRegistration(name: string | undefined): string | null {
	if (isBlankServiceName(name)) {
		return 'service name is required when registering a persistent service';
	}
	if (!isValidServiceName(name as string)) {
		return `invalid service name "${name as string}": use 1-48 characters from letters, digits, dot, underscore or hyphen`;
	}
	return null;
}

/**
 * 按项目根创建守护进程客户端（便捷入口）。
 * @param input 输入
 * @returns 客户端实例
 */
export async function createProjectDaemonClient(input: {
	userDataDir: string;
	projectDir: string;
	brokerScriptPath: string;
	log?: (message: string) => void;
}): Promise<DaemonClient> {
	return createDaemonClient({
		userDataDir: input.userDataDir,
		projectDir: input.projectDir,
		brokerScriptPath: input.brokerScriptPath,
		...(input.log ? { log: input.log } : {}),
	});
}
