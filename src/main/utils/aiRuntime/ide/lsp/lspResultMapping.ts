/**
 * lspResultMapping — LSP 响应载荷 → 编辑器可消费形状的换算。
 *
 * 职责边界：本模块只做纯函数换算（位置口径、字段归一、补全种类数值直传），不做 IO 与状态。
 * 位置统一换算为 1 起始（Monaco 口径），渲染层拿到后可直接构造 Monaco 对象。
 */
import type {
	CompletionItem,
	CompletionList,
	Diagnostic,
	Hover,
	Location,
	LocationLink,
	TextEdit,
} from 'vscode-languageserver-protocol';
import { markupToMarkdown, toMonacoRange } from './lspProtocolMapping';
import type { LspRange, MonacoRange } from './lspProtocolMapping';

/** LSP InsertTextFormat.Snippet 值 */
const LSP_INSERT_TEXT_FORMAT_SNIPPET = 2;
/** Monaco CompletionItemInsertTextRule.InsertAsSnippet 值 */
const MONACO_INSERT_AS_SNIPPET = 4;

/** 归一化后的文本编辑 */
export interface MonacoTextEditDto {
	/** Monaco 区间（1 起始） */
	range: MonacoRange;
	/** 替换文本 */
	newText: string;
}

/** 归一化后的补全项 */
export interface MonacoCompletionItemDto {
	/** 展示标签 */
	label: string;
	/** 补全种类（LSP 与 Monaco 枚举数值一致，可直传） */
	kind?: number;
	/** 补充说明 */
	detail?: string;
	/** 文档（Markdown 文本） */
	documentation?: string;
	/** 插入文本（缺省时渲染层回落 label） */
	insertText?: string;
	/** 插入规则（Monaco 位标志；代码片段为 4） */
	insertTextRules?: number;
	/** 过滤文本 */
	filterText?: string;
	/** 排序文本 */
	sortText?: string;
	/** 提交字符 */
	commitCharacters?: string[];
	/** 主编辑 */
	textEdit?: MonacoTextEditDto;
	/** 附带编辑（如自动导入） */
	additionalTextEdits?: MonacoTextEditDto[];
}

/** 归一化后的位置（uri + Monaco 区间） */
export interface MonacoLocationDto {
	/** 目标文档 uri */
	uri: string;
	/** Monaco 区间（1 起始） */
	range: MonacoRange;
}

/** 归一化后的诊断 */
export interface MonacoDiagnosticDto {
	/** 起始行（1 起始） */
	line: number;
	/** 起始列（1 起始） */
	character: number;
	/** 结束行（1 起始） */
	endLine: number;
	/** 结束列（1 起始） */
	endCharacter: number;
	/** 诊断消息 */
	message: string;
	/** 严重级别（error / warning / info） */
	severity: 'error' | 'warning' | 'info';
}

/** 单个文本编辑 → DTO（输入可能为空） */
export function toMonacoTextEdit(edit: TextEdit | null | undefined): MonacoTextEditDto | null {
	if (!edit?.range) {
		return null;
	}
	return { range: toMonacoRange(edit.range as LspRange), newText: edit.newText ?? '' };
}

/** 文本编辑数组 → DTO 数组（过滤空项） */
export function toMonacoTextEdits(edits: TextEdit[] | null | undefined): MonacoTextEditDto[] {
	return (edits ?? []).map((edit) => toMonacoTextEdit(edit)).filter((edit): edit is MonacoTextEditDto => edit !== null);
}

/** 补全项 → DTO */
export function toMonacoCompletionItem(item: CompletionItem): MonacoCompletionItemDto {
	const documentation = item.documentation
		? typeof item.documentation === 'string'
			? item.documentation
			: markupToMarkdown(item.documentation)
		: undefined;
	const dto: MonacoCompletionItemDto = {
		label: item.label,
		...(item.kind !== undefined ? { kind: item.kind } : {}),
		...(item.detail ? { detail: item.detail } : {}),
		...(documentation ? { documentation } : {}),
		...(item.filterText ? { filterText: item.filterText } : {}),
		...(item.sortText ? { sortText: item.sortText } : {}),
		...(item.commitCharacters ? { commitCharacters: item.commitCharacters } : {}),
	};
	// info 插入文本：显式给定时透传；未给定时由渲染层回落 label，避免空串覆盖默认行为
	if (typeof item.insertText === 'string' && item.insertText.length > 0) {
		dto.insertText = item.insertText;
	}
	if (item.insertTextFormat === LSP_INSERT_TEXT_FORMAT_SNIPPET) {
		dto.insertTextRules = MONACO_INSERT_AS_SNIPPET;
	}
	const textEdit = 'textEdit' in item && item.textEdit ? toMonacoTextEdit(item.textEdit as TextEdit) : null;
	if (textEdit) {
		dto.textEdit = textEdit;
	}
	const additional = toMonacoTextEdits(item.additionalTextEdits);
	if (additional.length > 0) {
		dto.additionalTextEdits = additional;
	}
	return dto;
}

/** 补全响应（列表或数组）→ DTO 数组 */
export function toMonacoCompletionItems(
	result: CompletionList | CompletionItem[] | null | undefined
): MonacoCompletionItemDto[] {
	if (!result) {
		return [];
	}
	const items = Array.isArray(result) ? result : result.items ?? [];
	return items.map((item) => toMonacoCompletionItem(item));
}

/**
 * 补全响应 → 条目数组 + 「是否还有更多」标记。
 *
 * 为什么必须透传 `isIncomplete`：部分服务器单次只返回结果的一个窗口并置该标记
 * （实测 JDT LS 对 `String.` 只回 50 项且 `isIncomplete: true`，按名称排序）。
 * 若渲染层丢掉该标记，Monaco 只会在窗口内做客户端过滤——用户继续输入
 * `substring` 之类落在窗口外的成员时，将永远拿不到建议。
 */
export function toMonacoCompletionList(result: CompletionList | CompletionItem[] | null | undefined): {
	/** 补全条目 */
	items: MonacoCompletionItemDto[];
	/** 服务器是否声明结果不完整（Monaco 据此继续请求） */
	isIncomplete: boolean;
} {
	return {
		items: toMonacoCompletionItems(result),
		// info 仅 CompletionList 形态带该标记；数组形态视为完整
		isIncomplete: !Array.isArray(result) && result?.isIncomplete === true,
	};
}

/** 悬停响应 → Markdown 文本（无内容返回空串） */
export function toMonacoHoverMarkdown(hover: Hover | null | undefined): string {
	return hover?.contents ? markupToMarkdown(hover.contents as Parameters<typeof markupToMarkdown>[0]) : '';
}

/** 位置去重键（目标 uri + 1 起始区间） */
function locationKey(location: MonacoLocationDto): string {
	const { range } = location;
	return `${location.uri}\u0000${range.startLineNumber}:${range.startColumn}:${range.endLineNumber}:${range.endColumn}`;
}

/** 稳定比较两个位置（uri → 起始行 → 起始列 → 结束行 → 结束列） */
function compareLocations(a: MonacoLocationDto, b: MonacoLocationDto): number {
	if (a.uri !== b.uri) {
		return a.uri < b.uri ? -1 : 1;
	}
	if (a.range.startLineNumber !== b.range.startLineNumber) {
		return a.range.startLineNumber - b.range.startLineNumber;
	}
	if (a.range.startColumn !== b.range.startColumn) {
		return a.range.startColumn - b.range.startColumn;
	}
	if (a.range.endLineNumber !== b.range.endLineNumber) {
		return a.range.endLineNumber - b.range.endLineNumber;
	}
	return a.range.endColumn - b.range.endColumn;
}

/** 条目是否为 LocationLink 形状（含 targetUri） */
function isLocationLink(entry: Location | LocationLink): entry is LocationLink {
	return typeof (entry as LocationLink).targetUri === 'string' && Boolean((entry as LocationLink).targetUri);
}

/** 协议区间 → Monaco 区间（缺端点/非数值时返回 null，避免脏数据抛错） */
function toSafeMonacoRange(range: unknown): MonacoRange | null {
	if (!range || typeof range !== 'object') {
		return null;
	}
	const start = (range as { start?: { line?: unknown; character?: unknown } }).start;
	const end = (range as { end?: { line?: unknown; character?: unknown } }).end;
	if (
		typeof start?.line !== 'number' ||
		typeof start?.character !== 'number' ||
		typeof end?.line !== 'number' ||
		typeof end?.character !== 'number'
	) {
		return null;
	}
	return toMonacoRange(range as LspRange);
}

/** LocationLink → 位置 DTO（优先选区，回落 targetRange；缺字段返回 null） */
function fromLocationLink(link: LocationLink): MonacoLocationDto | null {
	const range = toSafeMonacoRange(link.targetSelectionRange ?? link.targetRange);
	if (!link.targetUri || !range) {
		return null;
	}
	return { uri: link.targetUri, range };
}

/**
 * 跳转/引用响应 → 去重排序后的位置 DTO 数组（兼容 Location / Location[] / LocationLink[]）。
 *
 * info 多定义完全保留：按目标 uri + 区间去重后稳定排序，供编辑器列出全部候选；
 * info 单定义仍为单元素数组，调用方据此直接跳转。
 */
export function toMonacoLocations(result: Location | Location[] | LocationLink[] | null | undefined): MonacoLocationDto[] {
	if (!result) {
		return [];
	}
	const list = Array.isArray(result) ? result : [result];
	const seen = new Set<string>();
	const out: MonacoLocationDto[] = [];
	for (const entry of list) {
		// info 协议越界/缺字段条目一律跳过，避免脏数据中断整个结果集
		if (!entry || typeof entry !== 'object') {
			continue;
		}
		let mapped: MonacoLocationDto | null = null;
		if (isLocationLink(entry)) {
			mapped = fromLocationLink(entry);
		} else if (typeof entry.uri === 'string' && entry.uri) {
			const range = toSafeMonacoRange(entry.range);
			if (range) {
				mapped = { uri: entry.uri, range };
			}
		}
		if (!mapped) {
			continue;
		}
		const key = locationKey(mapped);
		if (seen.has(key)) {
			continue;
		}
		seen.add(key);
		out.push(mapped);
	}
	// info 稳定排序：相同键保留原顺序（sort 已稳定，索引兜底防实现差异）
	return out
		.map((location, index) => ({ location, index }))
		.sort((a, b) => compareLocations(a.location, b.location) || a.index - b.index)
		.map((entry) => entry.location);
}

/** LSP 严重级别 → 编辑器级别（Hint / Information 归 info） */
export function toDiagnosticSeverity(severity: Diagnostic['severity']): 'error' | 'warning' | 'info' {
	if (severity === 1) {
		return 'error';
	}
	if (severity === 2) {
		return 'warning';
	}
	return 'info';
}

/** 诊断数组 → DTO 数组（行列为 0 起始 → 1 起始） */
export function toMonacoDiagnostics(diagnostics: Diagnostic[] | null | undefined): MonacoDiagnosticDto[] {
	return (diagnostics ?? []).map((item) => ({
		line: (item.range?.start.line ?? 0) + 1,
		character: (item.range?.start.character ?? 0) + 1,
		endLine: (item.range?.end.line ?? 0) + 1,
		endCharacter: (item.range?.end.character ?? 0) + 1,
		message: typeof item.message === 'string' ? item.message : '',
		severity: toDiagnosticSeverity(item.severity),
	}));
}

/** 单文件编辑组（跨文件编辑载荷的一项） */
export interface MonacoFileEditsDto {
	/** 目标文档 uri */
	uri: string;
	/** 文本编辑列表 */
	edits: MonacoTextEditDto[];
}

/** 资源操作（新建 / 重命名 / 删除文件） */
export interface MonacoResourceEditDto {
	/** 新建文件 uri 列表 */
	create: string[];
	/** 重命名映射列表 */
	rename: Array<{ from: string; to: string }>;
	/** 删除文件 uri 列表 */
	delete: string[];
}

/** 跨文件编辑载荷（重命名 / 代码操作共用） */
export interface MonacoWorkspaceEditDto {
	/** 各文件的文本编辑 */
	files: MonacoFileEditsDto[];
	/** 资源操作 */
	resource: MonacoResourceEditDto;
}

/** 文本编辑数组 → DTO 数组（兼容 AnnotatedTextEdit 结构） */
function editsOf(raw: unknown): MonacoTextEditDto[] {
	if (!Array.isArray(raw)) {
		return [];
	}
	return toMonacoTextEdits(raw as TextEdit[]);
}

/** WorkspaceEdit 响应 → 跨文件编辑载荷（无内容时返回空载荷） */
export function toMonacoWorkspaceEdit(result: unknown): MonacoWorkspaceEditDto {
	const payload: MonacoWorkspaceEditDto = {
		files: [],
		resource: { create: [], rename: [], delete: [] },
	};
	if (!result || typeof result !== 'object') {
		return payload;
	}
	const edit = result as {
		changes?: Record<string, TextEdit[]>;
		documentChanges?: unknown[];
	};
	// info changes 形态：uri → 编辑数组
	for (const [uri, changes] of Object.entries(edit.changes ?? {})) {
		const edits = editsOf(changes);
		if (edits.length > 0) {
			payload.files.push({ uri, edits });
		}
	}
	// info documentChanges 形态：文本编辑与资源操作混排
	for (const change of edit.documentChanges ?? []) {
		if (!change || typeof change !== 'object') {
			continue;
		}
		const entry = change as {
			kind?: string;
			textDocument?: { uri?: string };
			edits?: unknown;
			uri?: string;
			oldUri?: string;
			newUri?: string;
		};
		if (entry.kind === 'create' && entry.uri) {
			payload.resource.create.push(entry.uri);
			continue;
		}
		if (entry.kind === 'rename' && entry.oldUri && entry.newUri) {
			payload.resource.rename.push({ from: entry.oldUri, to: entry.newUri });
			continue;
		}
		if (entry.kind === 'delete' && entry.uri) {
			payload.resource.delete.push(entry.uri);
			continue;
		}
		const uri = entry.textDocument?.uri;
		const edits = editsOf(entry.edits);
		if (uri && edits.length > 0) {
			payload.files.push({ uri, edits });
		}
	}
	return payload;
}

/** 代码操作 DTO（编辑型与命令型两类） */
export interface MonacoCodeActionDto {
	/** 操作标题 */
	title: string;
	/** 操作类别（如 quickfix / refactor） */
	kind?: string;
	/** 是否优先展示 */
	isPreferred?: boolean;
	/** 跨文件编辑（存在时优先应用） */
	edit?: MonacoWorkspaceEditDto;
	/** 服务器命令（命令型操作） */
	command?: { title: string; command: string; arguments?: unknown[] };
	/** 不可用原因（存在时置灰） */
	disabledReason?: string;
}

/** CodeAction 响应 → DTO 数组（过滤无可执行载体的项） */
export function toMonacoCodeActions(result: unknown): MonacoCodeActionDto[] {
	if (!Array.isArray(result)) {
		return [];
	}
	const actions: MonacoCodeActionDto[] = [];
	for (const raw of result) {
		if (!raw || typeof raw !== 'object') {
			continue;
		}
		const item = raw as {
			title?: string;
			kind?: string;
			isPreferred?: boolean;
			edit?: unknown;
			disabled?: { reason?: string };
			command?: string | { title?: string; command?: string; arguments?: unknown[] };
			arguments?: unknown[];
		};
		if (!item.title) {
			continue;
		}
		const dto: MonacoCodeActionDto = { title: item.title };
		if (item.kind) {
			dto.kind = item.kind;
		}
		if (item.isPreferred === true) {
			dto.isPreferred = true;
		}
		if (item.disabled?.reason) {
			dto.disabledReason = item.disabled.reason;
		}
		if (item.edit) {
			dto.edit = toMonacoWorkspaceEdit(item.edit);
		}
		// info 命令型：字符串 command 为独立 Command，对象形态为 CodeAction 附带命令
		if (typeof item.command === 'string') {
			dto.command = {
				title: item.title,
				command: item.command,
				...(Array.isArray(item.arguments) ? { arguments: item.arguments } : {}),
			};
		} else if (item.command && typeof item.command.command === 'string') {
			dto.command = {
				title: item.command.title ?? item.title,
				command: item.command.command,
				...(Array.isArray(item.command.arguments) ? { arguments: item.command.arguments } : {}),
			};
		}
		if (dto.edit || dto.command) {
			actions.push(dto);
		}
	}
	return actions;
}

/** 文件内符号 DTO（层级树） */
export interface MonacoDocumentSymbolDto {
	/** 符号名 */
	name: string;
	/** 补充说明 */
	detail?: string;
	/** 符号种类（LSP 与 Monaco 枚举数值一致，可直传） */
	kind: number;
	/** 符号整体区间 */
	range: MonacoRange;
	/** 选中区间（跳转定位） */
	selectionRange: MonacoRange;
	/** 子符号 */
	children?: MonacoDocumentSymbolDto[];
}

/** documentSymbol 响应 → 层级 DTO（兼容扁平 SymbolInformation 形态） */
export function toMonacoDocumentSymbols(result: unknown): MonacoDocumentSymbolDto[] {
	if (!Array.isArray(result)) {
		return [];
	}
	const out: MonacoDocumentSymbolDto[] = [];
	for (const raw of result) {
		if (!raw || typeof raw !== 'object') {
			continue;
		}
		const item = raw as {
			name?: string;
			detail?: string;
			kind?: number;
			range?: unknown;
			selectionRange?: unknown;
			location?: { range?: unknown };
			children?: unknown[];
		};
		const name = item.name;
		const range = (item.range ?? item.location?.range) as LspRange | undefined;
		if (!name || !range) {
			continue;
		}
		const selection = (item.selectionRange ?? item.range ?? item.location?.range) as LspRange;
		const dto: MonacoDocumentSymbolDto = {
			name,
			kind: item.kind ?? 0,
			range: toMonacoRange(range),
			selectionRange: toMonacoRange(selection),
		};
		if (item.detail) {
			dto.detail = item.detail;
		}
		if (Array.isArray(item.children) && item.children.length > 0) {
			const children = toMonacoDocumentSymbols(item.children);
			if (children.length > 0) {
				dto.children = children;
			}
		}
		out.push(dto);
	}
	return out;
}
