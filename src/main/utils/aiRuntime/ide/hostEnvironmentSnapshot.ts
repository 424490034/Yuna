/**
 * 宿主静态环境快照：复用系统事实，避免并发设置读取反复查询 CPU 与内存。
 */

import os from 'node:os';
import {
	collectEnvironment,
	environmentTelemetryFields,
	type EnvironmentAttributes,
} from '@deepseek-ai/dsh-host-environment';

/** 同步宿主资源事实 */
export interface HostResourceFacts {
	/** 逻辑 CPU 数 */
	cpuLogicalCount: number;
	/** 系统内存总量（字节） */
	totalMemoryBytes: number;
	/** 平台名 */
	platform: string;
	/** 应用架构 */
	architecture: string;
}

/** 同步读取的缓存资源事实 */
let cachedResourceFacts: HostResourceFacts | null = null;

/** 异步完整环境快照 */
let cachedEnvironment: EnvironmentAttributes | null = null;

/** 共享异步采集任务（只允许一个在途） */
let environmentLoad: Promise<EnvironmentAttributes> | null = null;

/** 读取并缓存基础宿主资源事实；只在首次调用时查询系统 */
export function getHostResourceFacts(): HostResourceFacts {
	if (cachedResourceFacts) {
		return cachedResourceFacts;
	}
	let cpuLogicalCount = 1;
	try {
		cpuLogicalCount = typeof os.availableParallelism === 'function'
			? os.availableParallelism()
			: os.cpus().length;
	} catch {
		// info 极端环境下 CPU 信息不可用时保留最小并发数
	}
	let totalMemoryBytes = 0;
	try {
		totalMemoryBytes = os.totalmem();
	} catch {
		// info 内存信息不可用时保留 0，调用方按最保守预算处理
	}
	cachedResourceFacts = {
		cpuLogicalCount: Math.max(1, cpuLogicalCount),
		totalMemoryBytes: Math.max(0, totalMemoryBytes),
		platform: process.platform,
		architecture: process.arch,
	};
	return cachedResourceFacts;
}

/** 加载一次完整宿主环境元数据；并发调用共享同一任务并缓存结果 */
export async function loadHostEnvironmentSnapshot(): Promise<EnvironmentAttributes> {
	if (cachedEnvironment) {
		return cachedEnvironment;
	}
	if (!environmentLoad) {
		const controller = new AbortController();
		const timeout = setTimeout(() => controller.abort(), 3000);
		timeout.unref?.();
		environmentLoad = collectEnvironment({
			timeoutMillis: 2500,
			maxOutputBytes: 64 * 1024,
			signal: controller.signal,
		}).then((snapshot) => {
			cachedEnvironment = snapshot;
			return snapshot;
		}).finally(() => {
			clearTimeout(timeout);
			environmentLoad = null;
		});
	}
	return environmentLoad;
}

/** 生成调试包可序列化的环境摘要 */
export async function loadHostEnvironmentTelemetry(): Promise<Record<string, string>> {
	const snapshot = await loadHostEnvironmentSnapshot();
	return Object.fromEntries(
		Object.entries(environmentTelemetryFields(snapshot)).map(([key, value]) => [key, String(value)]),
	);
}

/** 复位缓存（测试隔离用） */
export function resetHostEnvironmentSnapshotForTest(): void {
	cachedResourceFacts = null;
	cachedEnvironment = null;
	environmentLoad = null;
}
