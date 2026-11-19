/**
 * lspSessionDocuments — 会话管理器的文档操作门面。
 *
 * 把打开/变更/关闭、空闲关闭、磁盘对账与在途写入标记收敛到一处，
 * 让会话管理器只保留路由、请求与生命周期编排。
 */
import type { LspDocumentState } from './lspDocumentState';
import type { LspSessionPool } from './lspSessionPool';
import type { RoutedLspServer } from './lspDocumentRouting';
import type { LspDocumentNotifier } from './lspSessionDocumentSync';
import {
	changeSessionDocument,
	closeSessionDocument,
	openSessionDocument,
} from './lspSessionDocumentSync';
import { closeIdleDocuments, reconcileDocumentFromDisk, sweepOpenDocumentsFromDisk } from './lspDocumentLifecycle';
import type {
	DiskReconcileAction,
	DiskReadResult,
	SweepReconcileResult,
} from './lspDocumentLifecycle';
import type { DiskReconcileOptions } from './lspDocumentLifecycle';

/** 文档门面构造参数 */
export interface LspSessionDocumentsOptions {
	/** 文档真值 */
	state: LspDocumentState;
	/** 会话池 */
	pool: LspSessionPool;
	/** 按 uri 路由 */
	routesFor: (uri: string) => RoutedLspServer[];
	/** 通知发送器 */
	notify: LspDocumentNotifier;
	/** 磁盘读取 */
	readDiskText: (absPath: string) => Promise<DiskReadResult>;
	/** 当前时间 */
	now: () => number;
	/** 空闲关闭阈值 */
	idleMs: number;
}

/** 文档操作门面 */
export class LspSessionDocuments {
	/** 构造参数 */
	private readonly options: LspSessionDocumentsOptions;

	constructor(options: LspSessionDocumentsOptions) {
		this.options = options;
	}

	/** 打开文档并同步到全部归属会话 */
	open(uri: string, text: string): Promise<boolean> {
		return openSessionDocument(this.options, uri, text);
	}

	/** 同步文档变更 */
	change(uri: string, text: string): Promise<boolean> {
		return changeSessionDocument(this.options, uri, text);
	}

	/** 关闭文档并通知归属会话 */
	close(uri: string): Promise<boolean> {
		return closeSessionDocument(this.options, uri);
	}

	/** 记录文档被使用 */
	markUsed(uri: string): void {
		this.options.state.markUsed(uri, this.options.now());
	}

	/** 关闭空闲文档，返回关闭的 uri */
	closeIdle(now?: number): Promise<string[]> {
		return closeIdleDocuments(this.options, now);
	}

	/** 按磁盘对账单个文档 */
	reconcile(uri: string, absPath: string, options?: DiskReconcileOptions): Promise<DiskReconcileAction> {
		return reconcileDocumentFromDisk(this.options, uri, absPath, options);
	}

	/** 巡检全部已打开文档 */
	sweep(): Promise<SweepReconcileResult> {
		return sweepOpenDocumentsFromDisk(this.options);
	}

	/** 登记在途磁盘写入 */
	beginPendingDiskWrite(uri: string): void {
		this.options.state.beginPendingDiskWrite(uri);
	}

	/** 解除在途磁盘写入 */
	endPendingDiskWrite(uri: string): void {
		this.options.state.endPendingDiskWrite(uri);
	}
}
