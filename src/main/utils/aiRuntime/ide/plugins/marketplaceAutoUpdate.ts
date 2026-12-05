/**
 * marketplaceAutoUpdate — 市场自动更新编排（off/notify/auto 三档可配）
 *
 * 职责：
 *   1. 选中超过时效的市场（默认 24 小时）用于启动刷新
 *   2. 按模式执行：off 不检查；notify 只报告可用更新；auto 逐条升级
 *   3. 单条失败不阻断其余条目，刷新失败不阻断检查
 *
 * 副作用由调用方注入（刷新/列更新/升级），便于独立测试。
 */

import { decidePluginAutoUpdate, type AutoUpdateSkipReason } from './pluginUpgradeCore';

/** 自动更新模式 */
export type MarketplaceAutoUpdateMode = 'off' | 'notify' | 'auto';

/** 一条可升级的市场插件记录 */
export interface MarketplaceUpdateRow {
	/** 市场名 */
	marketplaceName: string;
	/** 插件名 */
	pluginName: string;
	/** 安装域 */
	scope: 'user' | 'project';
	/** 当前版本 */
	from: string;
	/** 目标版本 */
	to: string;
}

/** 自动更新结果 */
export interface MarketplaceAutoUpdateResult {
	/** 本次执行模式 */
	mode: MarketplaceAutoUpdateMode;
	/** 关闭时的跳过原因 */
	skipped?: 'disabled';
	/** 探测到的可用更新 */
	updates: MarketplaceUpdateRow[];
	/** 已升级条目 */
	upgraded: MarketplaceUpdateRow[];
	/** 升级失败条目与原因 */
	failed: Array<{ row: MarketplaceUpdateRow; error: string }>;
	/** 因来源未受信任而跳过的条目 */
	blocked: Array<{ row: MarketplaceUpdateRow; reason: 'untrusted-marketplace-source' }>;
	/** 因版本守卫跳过的条目与可读原因 */
	versionSkipped: Array<{ row: MarketplaceUpdateRow; reason: AutoUpdateSkipReason }>;
}

/** 自动更新依赖（由服务层注入真实实现） */
export interface MarketplaceAutoUpdateDeps {
	/** 刷新超过时效的市场，返回刷新数量 */
	refreshStale: () => Promise<number>;
	/** 列出当前可用更新 */
	listUpdates: () => Promise<MarketplaceUpdateRow[]>;
	/** 升级单条记录 */
	upgrade: (row: MarketplaceUpdateRow) => Promise<void>;
	/** 判断更新行所属市场来源是否可信（缺省全部可信，兼容既有注入） */
	isTrustedSource?: (row: MarketplaceUpdateRow) => boolean;
}

/** 默认时效：24 小时 */
export const DEFAULT_STALE_MS = 24 * 60 * 60 * 1000;

/** 安全解析时间戳（非法返回 NaN） */
function parseTime(value: string): number {
	return Date.parse(value);
}

/**
 * 选出超过时效的市场名。
 * 时间戳缺失/非法的条目按“需要刷新”处理，避免坏数据永久滞留。
 * @param entries 市场条目（name + lastSyncedAt）
 * @param options 当前时间与时效窗口
 * @returns 需要刷新的市场名（保持输入顺序）
 */
export function selectStaleMarketplaceNames(
	entries: ReadonlyArray<{ name: string; lastSyncedAt?: string }>,
	options: { now?: number; staleMs?: number } = {},
): string[] {
	const now = options.now ?? Date.now();
	const staleMs = options.staleMs ?? DEFAULT_STALE_MS;
	const names: string[] = [];
	for (const entry of entries) {
		const syncedAt = typeof entry.lastSyncedAt === 'string' ? parseTime(entry.lastSyncedAt) : Number.NaN;
		if (!Number.isFinite(syncedAt) || now - syncedAt >= staleMs) {
			names.push(entry.name);
		}
	}
	return names;
}

/**
 * 执行一次市场自动更新流程。
 * @param input 模式、依赖与未信任来源开关
 * @returns 探测/升级结果（失败项不抛出）
 */
export async function runMarketplaceAutoUpdate(input: {
	mode: MarketplaceAutoUpdateMode;
	deps: MarketplaceAutoUpdateDeps;
	/** 显式开启未信任来源自动升级（缺省仅升级可信/已登记来源） */
	allowUntrustedSources?: boolean;
}): Promise<MarketplaceAutoUpdateResult> {
	const { mode, deps, allowUntrustedSources = false } = input;
	// info 关闭模式不产生任何网络请求
	if (mode === 'off') {
		return { mode, skipped: 'disabled', updates: [], upgraded: [], failed: [], blocked: [], versionSkipped: [] };
	}
	// info 过期刷新失败按离线处理，不阻断后续检查
	try {
		await deps.refreshStale();
	} catch {
		// info 刷新失败静默
	}
	let updates: MarketplaceUpdateRow[];
	try {
		updates = await deps.listUpdates();
	} catch {
		updates = [];
	}
	if (updates.length === 0) {
		return { mode, updates: [], upgraded: [], failed: [], blocked: [], versionSkipped: [] };
	}
	// info notify 模式只报告，不落盘
	if (mode === 'notify') {
		return { mode, updates, upgraded: [], failed: [], blocked: [], versionSkipped: [] };
	}
	const upgraded: MarketplaceUpdateRow[] = [];
	const failed: Array<{ row: MarketplaceUpdateRow; error: string }> = [];
	const blocked: Array<{ row: MarketplaceUpdateRow; reason: 'untrusted-marketplace-source' }> = [];
	const versionSkipped: Array<{ row: MarketplaceUpdateRow; reason: AutoUpdateSkipReason }> = [];
	for (const row of updates) {
		// info 自动升级默认拒绝未登记/来源非法的市场，须显式开启才放行（优先于版本守卫）
		const trusted = allowUntrustedSources || !deps.isTrustedSource || deps.isTrustedSource(row);
		if (!trusted) {
			blocked.push({ row, reason: 'untrusted-marketplace-source' });
			continue;
		}
		// info 执行前再次守卫：即使调用方注入了非升级行也不会降级/重复同版本
		const decision = decidePluginAutoUpdate({ from: row.from, to: row.to, targetDeclared: true });
		if (decision.action !== 'upgrade') {
			versionSkipped.push({ row, reason: decision.reason });
			continue;
		}
		try {
			await deps.upgrade(row);
			upgraded.push(row);
		} catch (error) {
			failed.push({ row, error: error instanceof Error ? error.message : String(error) });
		}
	}
	return { mode, updates, upgraded, failed, blocked, versionSkipped };
}
