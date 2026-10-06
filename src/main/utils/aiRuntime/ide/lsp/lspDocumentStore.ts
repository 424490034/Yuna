/**
 * lspDocumentStore — 主进程侧已打开文档的真值仓库。
 *
 * 设计前提（见 design 决策 7）：编辑器内容真值由主进程持有，渲染层每次变更上报全文，
 * 主进程据此构造 textDocument/didOpen|didChange|didClose 参数并维护单调递增的版本号。
 * 文档内容与版本管理委托 vscode-languageserver-textdocument，本模块只负责生命周期。
 */
import { TextDocument } from 'vscode-languageserver-textdocument';
import type {
	DidChangeTextDocumentParams,
	DidCloseTextDocumentParams,
	DidOpenTextDocumentParams,
} from 'vscode-languageserver-protocol';

/** 已打开文档的快照（server 崩溃重启后需据此重新 didOpen） */
export interface LspOpenDocumentSnapshot {
	/** 文档 uri */
	uri: string;
	/** 语言标识（server 侧理解的语言 id） */
	languageId: string;
	/** 当前全文 */
	text: string;
}

/** LSP 文档仓库（按 uri 索引，一个 uri 至多一份） */
export class LspDocumentStore {
	/** 已打开文档（uri → 文档实例） */
	private readonly documents = new Map<string, TextDocument>();

	/** 打开文档并返回 didOpen 参数；同 uri 重复打开视为重新打开（版本重置为 1） */
	open(uri: string, languageId: string, text: string): DidOpenTextDocumentParams {
		const document = TextDocument.create(uri, languageId, 1, text);
		this.documents.set(uri, document);
		return {
			textDocument: {
				uri,
				languageId,
				version: document.version,
				text: document.getText(),
			},
		};
	}

	/** 以全文替换更新文档并递增版本；uri 未打开时返回 null，调用方据此跳过同步 */
	update(uri: string, text: string): DidChangeTextDocumentParams | null {
		const current = this.documents.get(uri);
		if (!current) {
			return null;
		}
		const updated = TextDocument.update(current, [{ text }], current.version + 1);
		this.documents.set(uri, updated);
		return {
			textDocument: { uri, version: updated.version },
			contentChanges: [{ text: updated.getText() }],
		};
	}

	/** 关闭文档并返回 didClose 参数；uri 未打开时返回 null */
	close(uri: string): DidCloseTextDocumentParams | null {
		if (!this.documents.delete(uri)) {
			return null;
		}
		return { textDocument: { uri } };
	}

	/** 文档是否处于打开状态 */
	isOpen(uri: string): boolean {
		return this.documents.has(uri);
	}

	/** 取文档当前版本号；未打开返回 null */
	getVersion(uri: string): number | null {
		return this.documents.get(uri)?.version ?? null;
	}

	/** 取文档当前全文；未打开返回 null */
	getText(uri: string): string | null {
		return this.documents.get(uri)?.getText() ?? null;
	}

	/** 全部已打开文档的 uri（按打开顺序稳定返回） */
	listUris(): string[] {
		return [...this.documents.keys()];
	}

	/** 已打开文档快照（用于 server 重启后按原语言与内容重新打开） */
	snapshot(): LspOpenDocumentSnapshot[] {
		return [...this.documents.values()].map((document) => ({
			uri: document.uri,
			languageId: document.languageId,
			text: document.getText(),
		}));
	}

	/** 清空全部文档（切换工作区或整体关闭会话时使用） */
	clear(): void {
		this.documents.clear();
	}
}
