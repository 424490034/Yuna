/**
 * lspDiagnosticsStore — 多服务器诊断缓存（推送与拉取分源保存）。
 *
 * 同一文件可能被主服务器与 linter 同时诊断；缓存按 serverId 分槽，读取时统一
 * 去重合并，避免后到的推送覆盖先到的服务器结论。拉取结果只覆盖对应 serverId
 * 的槽位，失败时保留既有推送内容。
 */
import type { Diagnostic } from 'vscode-languageserver-protocol';
import { canonicalLspPath } from './lspPathUtils';
import { mergeDiagnosticSources } from './lspPullDiagnostics';

/** 单文件诊断缓存（推送与拉取分源） */
interface FileDiagnosticsEntry {
	/** 推送诊断（serverId → 诊断） */
	push: Map<string, Diagnostic[]>;
	/** 拉取诊断（serverId → 诊断） */
	pull: Map<string, Diagnostic[]>;
}

/** 规范化缓存键（realpath + 平台大小写，避免跨 checkout 出现两个键） */
function normalizeKey(filePath: string): string {
	return canonicalLspPath(filePath);
}

/** 多服务器诊断缓存 */
export class LspDiagnosticsStore {
	/** 按文件索引的缓存 */
	private readonly files = new Map<string, FileDiagnosticsEntry>();

	/** 收录推送诊断并返回该文件的合并结果 */
	ingestPush(serverId: string, filePath: string, diagnostics: Diagnostic[]): Diagnostic[] {
		const entry = this.entryFor(filePath);
		entry.push.set(serverId, diagnostics);
		return this.mergedFor(filePath);
	}

	/** 收录拉取诊断并返回该文件的合并结果 */
	ingestPull(serverId: string, filePath: string, diagnostics: Diagnostic[]): Diagnostic[] {
		const entry = this.entryFor(filePath);
		entry.pull.set(serverId, diagnostics);
		return this.mergedFor(filePath);
	}

	/** 取某文件的合并诊断（无缓存返回空数组） */
	get(filePath: string): Diagnostic[] {
		return this.mergedFor(filePath);
	}

	/** 清空全部缓存 */
	clear(): void {
		this.files.clear();
	}

	/** 取或创建单文件缓存项 */
	private entryFor(filePath: string): FileDiagnosticsEntry {
		const key = normalizeKey(filePath);
		let entry = this.files.get(key);
		if (!entry) {
			entry = { push: new Map(), pull: new Map() };
			this.files.set(key, entry);
		}
		return entry;
	}

	/** 合并单文件全部来源（推送优先，拉取补充） */
	private mergedFor(filePath: string): Diagnostic[] {
		const entry = this.files.get(normalizeKey(filePath));
		if (!entry) {
			return [];
		}
		const sources = [
			...[...entry.push].map(([serverId, diagnostics]) => ({ serverId, diagnostics })),
			...[...entry.pull].map(([serverId, diagnostics]) => ({ serverId, diagnostics })),
		];
		return mergeDiagnosticSources(sources);
	}
}
