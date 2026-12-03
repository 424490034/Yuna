/**
 * lspDiagnosticsLedger — 跨轮诊断增量去重。
 *
 * 同一文件多轮拉取诊断时，已报告过的消息不再重复返回；消息身份取文本
 * 并裁掉行号列号前缀，位置变化但根因相同的诊断仍视为同一条。文件诊断
 * 清空时移除记录，后续同文本重新出现时仍会再次报告。
 */
import type { Diagnostic } from 'vscode-languageserver-protocol';
import { canonicalLspPath } from './lspPathUtils';

/** 诊断文本开头的行号列号前缀（如 `src/a.ts:1:2 `） */
const LOCATION_PREFIX_RE = /^.*?:\d+:\d+\s+/;

/** 诊断消息文本（兼容 MarkupContent） */
export function diagnosticMessageText(message: Diagnostic['message']): string {
	if (typeof message === 'string') {
		return message;
	}
	return typeof message?.value === 'string' ? message.value : '';
}

/**
 * 诊断身份：裁掉定位前缀后的消息文本。
 * @param diagnostic 协议诊断
 * @returns 去重身份
 */
export function diagnosticIdentity(diagnostic: Diagnostic): string {
	return diagnosticMessageText(diagnostic.message).replace(LOCATION_PREFIX_RE, '');
}

/** 规范化文件缓存键（realpath + 平台大小写，保证同一物理文件共用账本） */
function fileKey(filePath: string): string {
	return canonicalLspPath(filePath);
}

/** 跨轮诊断增量账本 */
export class LspDiagnosticsLedger {
	/** 文件 → 已报告过的诊断身份 */
	private readonly seen = new Map<string, Set<string>>();

	/**
	 * 只返回本文件新增的诊断，并更新账本。
	 * @param filePath 文件绝对路径
	 * @param diagnostics 本轮合并后的全部诊断
	 * @returns 新增诊断（保持原顺序）
	 */
	reduce(filePath: string, diagnostics: readonly Diagnostic[]): Diagnostic[] {
		const key = fileKey(filePath);
		const previous = this.seen.get(key);
		const current = new Set<string>();
		const fresh: Diagnostic[] = [];
		for (const diagnostic of diagnostics) {
			const identity = diagnosticIdentity(diagnostic);
			current.add(identity);
			if (!previous?.has(identity)) {
				fresh.push(diagnostic);
			}
		}
		if (current.size === 0) {
			this.seen.delete(key);
		} else {
			this.seen.set(key, current);
		}
		return fresh;
	}

	/** 清空某文件记录；不传文件时清空全部 */
	clear(filePath?: string): void {
		if (filePath === undefined) {
			this.seen.clear();
			return;
		}
		this.seen.delete(fileKey(filePath));
	}
}
