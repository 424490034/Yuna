/**
 * lspDocumentState — 文档真值、归属与已投递状态。
 *
 * 一个文档可归属多个服务器（主服务器 + linter）；这里记录文本版本、归属集合
 * 以及哪些服务器已收到 didOpen，供补发与精确投递使用。
 */
import type { DidChangeTextDocumentParams, DidCloseTextDocumentParams, DidOpenTextDocumentParams } from 'vscode-languageserver-protocol';
import { LspDocumentStore } from './lspDocumentStore';
import type { LspOpenDocumentSnapshot } from './lspDocumentStore';
import type { LspSessionHandle } from './lspSessionTypes';
import type { RoutedLspServer } from './lspDocumentRouting';
import type { OpenDocumentSnapshot } from './lspWorkspaceEditApply';

/** 文档打开/更新结果 */
export interface LspDocumentSyncParams {
	/** 首次打开时的 didOpen 参数（已打开时为 null） */
	openParams: DidOpenTextDocumentParams | null;
	/** 已打开时的 didChange 参数（首次打开时为 null） */
	changeParams: DidChangeTextDocumentParams | null;
}

/** 文档状态容器 */
export class LspDocumentState {
	/** 文本真值 */
	private readonly documents = new LspDocumentStore();
	/** 归属服务器集合 */
	private readonly owners = new Map<string, Set<string>>();
	/** 已投递 didOpen 的服务器集合 */
	private readonly opened = new Map<string, Set<string>>();
	/** 最近使用时间（空闲关闭判定） */
	private readonly lastUsed = new Map<string, number>();
	/** 在途磁盘写入标记（写入期间缓冲领先磁盘） */
	private readonly pendingWrites = new Set<string>();

	/** 文档是否已打开 */
	isOpen(uri: string): boolean {
		return this.documents.isOpen(uri);
	}

	/** 打开或更新文档，返回应投递的参数 */
	openOrUpdate(uri: string, languageId: string, text: string): LspDocumentSyncParams {
		if (this.documents.isOpen(uri)) {
			return { openParams: null, changeParams: this.documents.update(uri, text) };
		}
		return { openParams: this.documents.open(uri, languageId, text), changeParams: null };
	}

	/** 更新已打开文档；未打开返回 null */
	update(uri: string, text: string): DidChangeTextDocumentParams | null {
		return this.documents.isOpen(uri) ? this.documents.update(uri, text) : null;
	}

	/** 关闭文档 */
	close(uri: string): DidCloseTextDocumentParams | null {
		this.owners.delete(uri);
		this.opened.delete(uri);
		this.lastUsed.delete(uri);
		return this.documents.close(uri);
	}

	/** 记录文档最近使用时间 */
	markUsed(uri: string, now: number): void {
		if (this.documents.isOpen(uri)) {
			this.lastUsed.set(uri, now);
		}
	}

	/** 取文档最近使用时间（未记录返回 null） */
	getLastUsedAt(uri: string): number | null {
		return this.lastUsed.get(uri) ?? null;
	}

	/** 列出空闲达到阈值的已打开文档 */
	idleUris(now: number, idleMs: number, isPending: (uri: string) => boolean): string[] {
		const idle: string[] = [];
		for (const [uri, lastUsedAt] of this.lastUsed) {
			if (!this.documents.isOpen(uri) || isPending(uri)) {
				continue;
			}
			if (now - lastUsedAt >= idleMs) {
				idle.push(uri);
			}
		}
		return idle;
	}

	/** 登记在途磁盘写入 */
	beginPendingDiskWrite(uri: string): void {
		this.pendingWrites.add(uri);
	}

	/** 解除在途磁盘写入 */
	endPendingDiskWrite(uri: string): void {
		this.pendingWrites.delete(uri);
	}

	/** 是否存在在途磁盘写入 */
	isPendingDiskWrite(uri: string): boolean {
		return this.pendingWrites.has(uri);
	}

	/** 设置文档归属 */
	setOwners(uri: string, owners: Set<string>): void {
		this.owners.set(uri, owners);
	}

	/** 取文档归属 */
	ownersOf(uri: string): Set<string> | undefined {
		return this.owners.get(uri);
	}

	/** 全部归属集合（热重载预热用） */
	ownerSets(): Iterable<Set<string>> {
		return this.owners.values();
	}

	/** 取打开缓冲快照 */
	getOpenDocument(uri: string): OpenDocumentSnapshot | null {
		const version = this.documents.getVersion(uri);
		const text = this.documents.getText(uri);
		return version === null || text === null ? null : { version, text };
	}

	/** 取文档版本 */
	getVersion(uri: string): number | null {
		return this.documents.getVersion(uri);
	}

	/** 取文档全文 */
	getText(uri: string): string | null {
		return this.documents.getText(uri);
	}

	/** 全部已打开文档快照 */
	snapshot(): LspOpenDocumentSnapshot[] {
		return this.documents.snapshot();
	}

	/** 标记已向某服务器投递 didOpen */
	markOpened(uri: string, serverId: string): void {
		const opened = this.opened.get(uri) ?? new Set<string>();
		opened.add(serverId);
		this.opened.set(uri, opened);
	}

	/** 判断是否已向某服务器投递 didOpen */
	hasOpened(uri: string, serverId: string): boolean {
		return this.opened.get(uri)?.has(serverId) === true;
	}

	/** 移除某服务器的已投递标记（补发 didClose 后调用） */
	unmarkOpened(uri: string, serverId: string): void {
		this.opened.get(uri)?.delete(serverId);
	}

	/** 清空已投递记录（会话重建后需要重新 didOpen） */
	clearOpened(): void {
		this.opened.clear();
	}

	/** 仅清除某服务器的已投递记录（单服务器重启后按需补发） */
	clearOpenedFor(serverId: string): void {
		for (const opened of this.opened.values()) {
			opened.delete(serverId);
		}
	}

	/** 清空全部文档与归属 */
	clear(): void {
		this.documents.clear();
		this.owners.clear();
		this.opened.clear();
		this.lastUsed.clear();
		this.pendingWrites.clear();
	}
}

/** 新会话建立后按归属补发 didOpen */
export async function replaySessionDocuments(input: {
	serverId: string;
	session: LspSessionHandle;
	state: LspDocumentState;
	getRoutes: (uri: string) => RoutedLspServer[];
	notify: (session: LspSessionHandle, params: DidOpenTextDocumentParams) => Promise<boolean>;
}): Promise<void> {
	const { serverId, session, state, getRoutes, notify } = input;
	for (const doc of state.snapshot()) {
		if (state.ownersOf(doc.uri)?.has(serverId) !== true) {
			continue;
		}
		const languageId = getRoutes(doc.uri).find((route) => route.serverId === serverId)?.languageId ?? doc.languageId;
		const sent = await notify(session, {
			textDocument: {
				uri: doc.uri,
				languageId,
				version: state.getVersion(doc.uri) ?? 1,
				text: doc.text,
			},
		});
		if (sent) {
			state.markOpened(doc.uri, serverId);
		}
	}
}

/** 对已不属于新路由集合的会话补发 didClose */
export async function closeRemovedOwners(input: {
	uri: string;
	nextOwners: Set<string>;
	state: LspDocumentState;
	getSession: (serverId: string) => LspSessionHandle | undefined;
	notify: (session: LspSessionHandle) => Promise<boolean>;
}): Promise<void> {
	const { uri, nextOwners, state, getSession, notify } = input;
	for (const serverId of state.ownersOf(uri) ?? []) {
		if (nextOwners.has(serverId)) {
			continue;
		}
		const session = getSession(serverId);
		if (session?.isRunning()) {
			await notify(session);
		}
		state.unmarkOpened(uri, serverId);
	}
}
