/**
 * serviceRegistryCore — 常驻服务注册表的纯逻辑。
 *
 * 注册表管「服务在作用域内的唯一性与上限」，守护进程管「进程与状态」。
 * 本模块只做名称合法性、条目结构、同名替换语义与分区列举。
 */

import type { DaemonSnapshot, DaemonState } from './protocolTypes';

/** 服务名合法字符集（首字符为字母或数字，其余可含字母数字、点、下划线、连字符） */
const SERVICE_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,47}$/;

/** 注册表条目数量上限（缺省） */
export const SERVICE_REGISTRY_DEFAULT_LIMIT = 16;

/** 注册表条目 */
export type ServiceRegistryEntry = {
	/** 服务名（作用域内唯一） */
	name: string;
	/** 当前快照 */
	snapshot: DaemonSnapshot;
	/** 来源归属（完成通知回流用） */
	owner?: string;
	/** 注册时刻 */
	registeredAt: number;
};

/** 注册表 */
export type ServiceRegistry = {
	/** 当前条目数 */
	size: () => number;
	/** 按名取条目 */
	get: (name: string) => ServiceRegistryEntry | undefined;
	/** 登记条目（同名即替换；达到上限时拒绝新条目） */
	put: (entry: ServiceRegistryEntry) => { replaced: boolean; rejected: boolean };
	/** 移除条目 */
	remove: (name: string) => boolean;
	/** 列举全部条目 */
	list: () => ServiceRegistryEntry[];
	/** 列举按状态分组的条目 */
	listByState: (state: DaemonState) => ServiceRegistryEntry[];
};

/**
 * 判定服务名是否合法。
 * @param name 服务名
 * @returns 是否合法
 */
export function isValidServiceName(name: string): boolean {
	return SERVICE_NAME_PATTERN.test(name);
}

/**
 * 判定空白服务名的处理方式：视为未声明。
 * @param name 服务名
 * @returns 是否视为未声明
 */
export function isBlankServiceName(name: string | undefined): boolean {
	return (name ?? '').trim() === '';
}

/**
 * 创建服务注册表。
 * @param limit 条目数量上限
 * @returns 注册表实例
 */
export function createServiceRegistry(limit: number = SERVICE_REGISTRY_DEFAULT_LIMIT): ServiceRegistry {
	const entries = new Map<string, ServiceRegistryEntry>();
	const maxEntries = Math.max(1, limit);
	return {
		size: () => entries.size,
		get: (name: string) => entries.get(name),
		put: (entry: ServiceRegistryEntry) => {
			const replaced = entries.has(entry.name);
			if (!replaced && entries.size >= maxEntries) {
				return { replaced: false, rejected: true };
			}
			entries.set(entry.name, entry);
			return { replaced, rejected: false };
		},
		remove: (name: string) => entries.delete(name),
		list: () => [...entries.values()],
		listByState: (state: DaemonState) =>
			[...entries.values()].filter((entry) => entry.snapshot.state === state),
	};
}

/**
 * 判定注册是否超出条目上限。
 * @param currentSize 当前条目数
 * @param limit 上限
 * @returns 是否超限
 */
export function exceedsRegistryLimit(currentSize: number, limit: number): boolean {
	return currentSize >= limit;
}

/**
 * 生成服务状态文案。
 * @param snapshot 服务快照
 * @param now 当前时刻（毫秒）
 * @returns 状态文案
 */
export function formatServiceStatus(snapshot: DaemonSnapshot, now: number): string {
	const uptimeMs = Math.max(0, now - snapshot.startedAt);
	const seconds = Math.floor(uptimeMs / 1000);
	const parts = [snapshot.name, snapshot.state, `up ${seconds}s`];
	if (snapshot.pid) {
		parts.push(`pid ${snapshot.pid}`);
	}
	parts.push(snapshot.detached ? 'detached' : snapshot.persist ? 'persist' : 'session');
	return parts.join(' — ');
}
