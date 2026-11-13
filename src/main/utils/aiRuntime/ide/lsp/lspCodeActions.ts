/**
 * lspCodeActions — 代码操作请求的 kind 过滤与响应合并。
 *
 * 自动灯泡（未指定 kind 过滤）只请求默认响应，避免补取会被编辑器过滤掉的 source 类；
 * 显式 Source Action 菜单（only 恰为 source）才并行补取 source 类响应，并按结构去重合并。
 * 合并仅追加基础响应中不存在的新项，不影响原有响应顺序。
 */
import type { CodeAction, CodeActionParams, Command, Range } from 'vscode-languageserver-protocol';

/** 代码操作响应项（编辑型或命令型） */
export type LspCodeActionItem = CodeAction | Command;

/** 代码操作发送器（由调用方桥接会话路由） */
export type LspCodeActionSender = (params: CodeActionParams) => Promise<LspCodeActionItem[] | null>;

/** 递归按键排序序列化，抹平对象键序差异后作为结构去重键 */
function canonicalStringify(value: unknown): string {
	if (Array.isArray(value)) {
		return `[${value.map((item) => canonicalStringify(item)).join(',')}]`;
	}
	if (value !== null && typeof value === 'object') {
		const record = value as Record<string, unknown>;
		const entries = Object.keys(record)
			.sort()
			.map((key) => `${JSON.stringify(key)}:${canonicalStringify(record[key])}`);
		return `{${entries.join(',')}}`;
	}
	const serialized = JSON.stringify(value);
	return serialized === undefined ? 'null' : serialized;
}

/** 合并基础响应与补充响应：仅追加在基础响应中结构不存在的新操作 */
export function mergeCodeActions(
	base: LspCodeActionItem[] | null,
	extra: LspCodeActionItem[] | null
): LspCodeActionItem[] {
	/** 基础响应（保持原有顺序与重复项） */
	const merged = base ?? [];
	/** 基础响应中已出现的结构快照 */
	const seen = new Set(merged.map((action) => canonicalStringify(action)));
	/** 仅在基础响应中不存在的新增项 */
	const appended = (extra ?? []).filter((action) => !seen.has(canonicalStringify(action)));
	return [...merged, ...appended];
}

/** 合并并行请求结果：仅取成功响应，两路都失败时返回空数组 */
function mergeSettledCodeActions(
	results: [
		PromiseSettledResult<LspCodeActionItem[] | null>,
		PromiseSettledResult<LspCodeActionItem[] | null>,
	]
): LspCodeActionItem[] {
	/** 成功的响应（失败项直接跳过，避免单路故障拖垮全部结果） */
	const fulfilled = results.filter(
		(result): result is PromiseFulfilledResult<LspCodeActionItem[] | null> => result.status === 'fulfilled'
	);
	return fulfilled.reduce<LspCodeActionItem[]>((merged, result) => mergeCodeActions(merged, result.value), []);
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

/** 是否为显式 Source Action 菜单过滤（编辑器该菜单固定传 source） */
function isSourceMenuOnly(only?: string[]): boolean {
	return only?.length === 1 && only[0] === 'source';
}

/** 请求代码操作：自动灯泡单请求，显式 kind 单请求，source 菜单补取并合并 */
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
	if (isSourceMenuOnly(query.only)) {
		/** 显式 source 菜单：默认响应与 source 类响应并行获取，单路失败不丢弃另一路 */
		const results = await Promise.allSettled([request(), request(['source'])]);
		return mergeSettledCodeActions(results);
	}
	if (query.only && query.only.length > 0) {
		return request(query.only);
	}
	/** 自动灯泡：只请求默认响应，source 类由显式菜单单独触发 */
	return request();
}
