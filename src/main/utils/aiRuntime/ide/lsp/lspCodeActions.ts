/**
 * lspCodeActions — 代码操作请求的 kind 过滤与响应合并。
 *
 * 多数语言服务器只在 `context.only` 显式声明 `source` 类时才返回整理导入、全部修复等操作，
 * 因此默认（未指定 kind 过滤）时额外补取一次 source 类响应，再按结构去重合并；
 * 调用方显式给出 kind 过滤时只按该过滤请求一次。合并仅追加新增项，不影响原有响应顺序。
 */
import type { CodeAction, CodeActionParams, Command, Range } from 'vscode-languageserver-protocol';

/** 代码操作响应项（编辑型或命令型） */
export type LspCodeActionItem = CodeAction | Command;

/** 代码操作发送器（由调用方桥接会话路由） */
export type LspCodeActionSender = (params: CodeActionParams) => Promise<LspCodeActionItem[] | null>;

/** 合并基础响应与补充响应：仅追加在基础响应中结构不存在的新操作 */
export function mergeCodeActions(
	base: LspCodeActionItem[] | null,
	extra: LspCodeActionItem[] | null
): LspCodeActionItem[] {
	/** 基础响应（保持原有顺序与重复项） */
	const merged = base ?? [];
	/** 基础响应中已出现的结构快照 */
	const seen = new Set(merged.map((action) => JSON.stringify(action)));
	/** 仅在基础响应中不存在的新增项 */
	const appended = (extra ?? []).filter((action) => !seen.has(JSON.stringify(action)));
	return [...merged, ...appended];
}

/** 代码操作请求参数（文档 uri + 选中区间 + 可选 kind 过滤） */
export interface LspCodeActionQuery {
	/** 文档 uri */
	uri: string;
	/** 选中区间（0 起始） */
	range: Range;
	/** kind 过滤（如 source / source.organizeImports / quickfix） */
	only?: string[];
}

/** 请求代码操作：显式 kind 时按其过滤，否则补取 source 类并合并 */
export async function requestCodeActions(
	send: LspCodeActionSender,
	query: LspCodeActionQuery
): Promise<LspCodeActionItem[] | null> {
	/** 按可选 kind 过滤发起一次请求 */
	const request = (only?: string[]): Promise<LspCodeActionItem[] | null> =>
		send({
			textDocument: { uri: query.uri },
			range: query.range,
			context: { diagnostics: [], ...(only ? { only } : {}) },
		});
	if (query.only && query.only.length > 0) {
		return request(query.only);
	}
	/** 默认响应与 source 类响应并行获取 */
	const [base, source] = await Promise.all([request(), request(['source'])]);
	return mergeCodeActions(base, source);
}
