/**
 * lspDocumentLifecycleCore — 文档空闲关闭与磁盘对账的纯判定。
 *
 * 只做决策不做 I/O：空闲阈值判定、在途写入保护、磁盘文本与缓冲文本比对，
 * 由生命周期编排层按判定结果投递 didClose / didChange。
 */

/** 空闲关闭判定入参 */
export interface IdleCloseCheck {
	/** 最近使用时间戳 */
	lastUsedAt: number;
	/** 当前时间戳 */
	now: number;
	/** 空闲阈值（毫秒） */
	idleMs: number;
	/** 是否存在在途磁盘写入 */
	pendingDiskWrite: boolean;
}

/**
 * 文档是否应因空闲而关闭。
 * @param check 判定入参
 * @returns 应关闭时 true
 */
export function shouldCloseIdleDocument(check: IdleCloseCheck): boolean {
	if (check.pendingDiskWrite) {
		return false;
	}
	return check.now - check.lastUsedAt >= check.idleMs;
}

/** 磁盘读取结果（缺失与不可读分离，避免把权限问题当成删除） */
export type DiskReadResult =
	| { kind: 'text'; text: string }
	| { kind: 'missing' }
	| { kind: 'unreadable'; error: string };

/** 磁盘对账动作 */
export type DiskReconcileAction = 'none' | 'didChange' | 'didClose';

/** 磁盘对账判定入参 */
export interface DiskReconcileInput {
	/** 是否存在在途磁盘写入 */
	pendingDiskWrite: boolean;
	/** 磁盘读取结果 */
	disk: DiskReadResult;
	/** 缓冲当前全文 */
	overlayText: string;
	/** 磁盘缺失时是否关闭文档 */
	closeOnMissing: boolean;
}

/**
 * 判定磁盘对账动作。
 * 在途写入时缓冲领先磁盘，跳过；不可读时保持服务器副本不变。
 * @param input 判定入参
 * @returns 对账动作
 */
export function decideDiskReconcile(input: DiskReconcileInput): DiskReconcileAction {
	if (input.pendingDiskWrite) {
		return 'none';
	}
	if (input.disk.kind === 'missing') {
		return input.closeOnMissing ? 'didClose' : 'none';
	}
	if (input.disk.kind === 'unreadable') {
		return 'none';
	}
	return input.disk.text === input.overlayText ? 'none' : 'didChange';
}

/**
 * 文本签名（FNV-1a 32 位，跨平台稳定，便于观测与去重）。
 * @param text 文档全文
 * @returns 十六进制签名
 */
export function documentTextSignature(text: string): string {
	let hash = 0x811c9dc5;
	for (let index = 0; index < text.length; index += 1) {
		hash ^= text.charCodeAt(index);
		hash = Math.imul(hash, 0x01000193);
	}
	return (hash >>> 0).toString(16);
}
