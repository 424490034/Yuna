/**
 * lspDocumentLifecycle — 文档空闲关闭与磁盘对账编排。
 *
 * 空闲文档关闭前先核对归属会话，投递 didClose 后清理文档真值；
 * 磁盘对账在语义查询前把外部改动补发为 didChange，删除则按调用方要求关闭。
 * 判定集中在 lspDocumentLifecycleCore，本模块只负责投递与状态更新。
 */
import { fileURLToPath } from 'node:url';
import { DidChangeTextDocumentNotification } from 'vscode-languageserver-protocol';
import type { NotificationType, RequestParam } from 'vscode-jsonrpc/node';
import type { LspDocumentState } from './lspDocumentState';
import type { LspSessionPool } from './lspSessionPool';
import { decideDiskReconcile } from './lspDocumentLifecycleCore';
import type { DiskReadResult, DiskReconcileAction } from './lspDocumentLifecycleCore';

// info 判定类型由纯核心维护，此处再导出给编排层与调用方复用
export type { DiskReadResult, DiskReconcileAction } from './lspDocumentLifecycleCore';
import { closeSessionDocument } from './lspSessionDocumentSync';
import type { LspDocumentNotifier, LspDocumentSyncHost } from './lspSessionDocumentSync';
import type { RoutedLspServer } from './lspDocumentRouting';

/** 生命周期宿主依赖 */
export interface LspDocumentLifecycleHost {
	/** 文档真值 */
	state: LspDocumentState;
	/** 会话池 */
	pool: LspSessionPool;
	/** 按 uri 路由 */
	routesFor: (uri: string) => RoutedLspServer[];
	/** 发送通知 */
	notify: LspDocumentNotifier;
	/** 读取磁盘文本（缺失与不可读分开上报） */
	readDiskText: (absPath: string) => Promise<DiskReadResult>;
	/** 当前时间 */
	now: () => number;
	/** 空闲关闭阈值（毫秒） */
	idleMs: number;
}

/** 磁盘对账选项 */
export interface DiskReconcileOptions {
	/** 磁盘缺失时是否关闭文档（查询路径不关闭，全量巡检关闭） */
	closeOnMissing?: boolean;
}

/** 全量对账结果 */
export interface SweepReconcileResult {
	/** 补发 didChange 的文档数 */
	changed: number;
	/** 因缺失关闭的文档数 */
	closed: number;
}

/** 构造文档同步宿主依赖（与文档同步共用路由与发送器） */
function syncHostOf(host: LspDocumentLifecycleHost): LspDocumentSyncHost {
	return {
		state: host.state,
		pool: host.pool,
		routesFor: host.routesFor,
		notify: host.notify,
	};
}

/**
 * 关闭空闲达到阈值的文档，返回实际关闭的 uri。
 * @param host 生命周期宿主
 * @param now 当前时间（缺省取宿主时钟）
 * @returns 已关闭文档 uri
 */
export async function closeIdleDocuments(host: LspDocumentLifecycleHost, now = host.now()): Promise<string[]> {
	const idle = host.state.idleUris(now, host.idleMs, (uri) => host.state.isPendingDiskWrite(uri));
	const closed: string[] = [];
	for (const uri of idle) {
		if (await closeSessionDocument(syncHostOf(host), uri)) {
			closed.push(uri);
		}
	}
	return closed;
}

/**
 * 按磁盘内容对账单个已打开文档。
 * @param host 生命周期宿主
 * @param uri 文档 uri
 * @param absPath 绝对路径
 * @param options 对账选项
 * @returns 对账动作
 */
export async function reconcileDocumentFromDisk(
	host: LspDocumentLifecycleHost,
	uri: string,
	absPath: string,
	options: DiskReconcileOptions = {}
): Promise<DiskReconcileAction> {
	const overlayText = host.state.getText(uri);
	if (overlayText === null) {
		return 'none';
	}
	const disk = await host.readDiskText(absPath);
	const action = decideDiskReconcile({
		pendingDiskWrite: host.state.isPendingDiskWrite(uri),
		disk,
		overlayText,
		closeOnMissing: options.closeOnMissing === true,
	});
	if (action === 'didClose') {
		await closeSessionDocument(syncHostOf(host), uri);
		return action;
	}
	if (action === 'didChange' && disk.kind === 'text') {
		const params = host.state.update(uri, disk.text);
		if (params) {
			await notifyOwners(host, uri, DidChangeTextDocumentNotification.type, params);
		}
	}
	return action;
}

/**
 * 巡检全部已打开文档的磁盘一致性（查询前的全量兜底）。
 * @param host 生命周期宿主
 * @returns 补发与关闭计数
 */
export async function sweepOpenDocumentsFromDisk(host: LspDocumentLifecycleHost): Promise<SweepReconcileResult> {
	const result: SweepReconcileResult = { changed: 0, closed: 0 };
	for (const document of host.state.snapshot()) {
		const action = await reconcileDocumentFromDisk(host, document.uri, absPathOf(document.uri), {
			closeOnMissing: true,
		});
		if (action === 'didChange') {
			result.changed += 1;
		} else if (action === 'didClose') {
			result.closed += 1;
		}
	}
	return result;
}

/** 向文档全部运行中归属会话投递通知 */
async function notifyOwners<P>(
	host: LspDocumentLifecycleHost,
	uri: string,
	type: NotificationType<P>,
	params: RequestParam<P>
): Promise<void> {
	for (const serverId of host.state.ownersOf(uri) ?? []) {
		const session = host.pool.getSession(serverId);
		if (!session?.isRunning()) {
			continue;
		}
		await host.notify(session, type, params);
	}
}

/** file uri 转绝对路径（非 file 协议返回空串，按缺失处理） */
function absPathOf(uri: string): string {
	if (!uri.startsWith('file:')) {
		return '';
	}
	try {
		return fileURLToPath(uri);
	} catch {
		return '';
	}
}
