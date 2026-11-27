/**
 * lspInotifyBudget — Linux inotify 目录监听的进程级共享预算。
 *
 * 内核的 watch 上限按用户统计，一个进程用满会拖垮同一用户下的其他程序。
 * 本模块按 `fs.inotify.max_user_watches` 的一部分设置预算；目录树只领取
 * 预算内的 watch，树根强制保留；内核仍返回 ENOSPC 时预算减半，并按
 * 「最深最新」的顺序回收，让其他程序重新获得 watch。
 */
import fs from 'node:fs';

/** 默认份额：一个进程最多使用用户 watch 上限的四分之一 */
const INOTIFY_SHARE = 0.25;

/** 无法读取 procfs 时回退到 Linux 5.11 之前的内核默认值 */
const DEFAULT_MAX_USER_WATCHES = 8192;

/** 预算中一个目录树的持有者；shed 返回 false 表示该目录不可回收（树根） */
export interface LspInotifyWatchHolder {
	/** 回收某个目录的 watch；返回是否已释放 */
	shed(key: string): boolean;
}

/** 预算构造参数 */
export interface LspInotifyBudgetOptions {
	/** 直接指定预算（优先于份额换算） */
	limit?: number;
	/** 用户 watch 上限（缺省读取 procfs） */
	maxUserWatches?: number;
	/** 使用份额（缺省四分之一） */
	share?: number;
}

/** 读取内核的 `fs.inotify.max_user_watches`；不可用时返回缺省值 */
export function readMaxUserWatches(): number {
	try {
		const value = Number.parseInt(fs.readFileSync('/proc/sys/fs/inotify/max_user_watches', 'utf8'), 10);
		return value > 0 ? value : DEFAULT_MAX_USER_WATCHES;
	} catch {
		return DEFAULT_MAX_USER_WATCHES;
	}
}

/** 按显式预算 / 份额换算最终预算；结果不为负 */
export function resolveInotifyBudgetLimit(options: LspInotifyBudgetOptions = {}): number {
	if (options.limit !== undefined) {
		return Math.max(0, Math.floor(options.limit));
	}
	const maxUserWatches = options.maxUserWatches ?? readMaxUserWatches();
	const share = options.share ?? INOTIFY_SHARE;
	return Math.max(0, Math.floor(maxUserWatches * share));
}

/** 目录路径深度（用于「最深优先」回收）；忽略分隔符差异 */
function pathDepth(key: string): number {
	return key.split(/[\\/]/).filter(Boolean).length;
}

/** 进程内共享的 inotify 预算 */
export class LspInotifyBudget {
	/** 已持有的目录 → 持有者集合（按领取顺序） */
	private readonly held = new Map<string, Set<LspInotifyWatchHolder>>();
	/** 当前预算上限 */
	private limitValue: number;

	/** 创建预算；负数按 0 处理 */
	constructor(limit: number) {
		this.limitValue = Math.max(0, Math.floor(limit));
	}

	/** 当前预算上限 */
	get limit(): number {
		return this.limitValue;
	}

	/** 已持有的目录数（测试/观测用） */
	get heldCount(): number {
		return this.held.size;
	}

	/** 领取一个目录的 watch；预算用尽时非树根返回 false */
	claim(key: string, holder: LspInotifyWatchHolder, options: { force: boolean }): boolean {
		const holders = this.held.get(key);
		if (holders) {
			holders.add(holder);
			return true;
		}
		if (!options.force && this.held.size >= this.limitValue) {
			return false;
		}
		this.held.set(key, new Set([holder]));
		return true;
	}

	/** 释放某持有者对目录的领取；目录无持有者时归还预算 */
	release(key: string, holder: LspInotifyWatchHolder): void {
		const holders = this.held.get(key);
		if (holders?.delete(holder) && holders.size === 0) {
			this.held.delete(key);
		}
	}

	/**
	 * 内核拒绝 watch（ENOSPC）：预算减半，并按「最深最新」回收已持有的目录。
	 * 树根持有者拒绝回收时会保留下来，由调用方继续阻止新的领取。
	 */
	exhausted(): void {
		const held = this.held.size;
		this.limitValue = Math.min(this.limitValue, Math.floor(held / 2));
		if (this.held.size <= this.limitValue) {
			return;
		}
		const ordered = [...this.held.keys()]
			.map((key, index) => ({ key, index, depth: pathDepth(key) }))
			.sort((left, right) => right.depth - left.depth || right.index - left.index);
		for (const { key } of ordered) {
			if (this.held.size <= this.limitValue) {
				break;
			}
			const holders = this.held.get(key);
			if (!holders) {
				continue;
			}
			for (const holder of [...holders]) {
				if (holder.shed(key)) {
					holders.delete(holder);
				}
			}
			if (holders.size === 0) {
				this.held.delete(key);
			}
		}
	}
}

/** 共享预算实例与配置键 */
let sharedBudget: LspInotifyBudget | null = null;
let sharedBudgetKey = '';

/**
 * 取得进程共享预算；首次调用读取 procfs，配置变化时重建。
 * 显式传入 limit 的调用返回独立实例，便于调用方隔离配置。
 */
export function getSharedLspInotifyBudget(options: LspInotifyBudgetOptions = {}): LspInotifyBudget {
	if (options.limit !== undefined) {
		return new LspInotifyBudget(options.limit);
	}
	const key = `${options.maxUserWatches ?? 'auto'}:${options.share ?? INOTIFY_SHARE}`;
	if (!sharedBudget || sharedBudgetKey !== key) {
		sharedBudget = new LspInotifyBudget(resolveInotifyBudgetLimit(options));
		sharedBudgetKey = key;
	}
	return sharedBudget;
}
