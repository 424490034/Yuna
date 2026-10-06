/**
 * lspProviders — 通用 LSP 的 Monaco provider 注册。
 *
 * 五个 provider 均以 `*` 注册，归属判定统一交给 lspDocumentSync（按扩展名 + 保留语言让位）；
 * 无语言服务器接管的文件一律返回 null，编辑器行为与未接入时完全一致。
 */
import type * as Monaco from 'monaco-editor';
import type { YunaShellAPI } from '../../types/yunaShell';
import type { YunaFolder } from '../../utils/workspaceFolders';
import { attachDocumentSync, detachDocumentSync, invokeGenericLsp, modelTargetOf } from './lspDocumentSync';

/** provider 注册参数 */
export interface LspProvidersOptions {
	/** shell 通道 */
	shell: YunaShellAPI;
	/** Monaco 命名空间 */
	monaco: typeof Monaco;
	/** 主工作区根获取器 */
	getWorkspaceRoot: () => string;
	/** 多根 folder 获取器 */
	getFolders: () => YunaFolder[];
}

/** 区间 DTO（1 起始） */
interface MonacoRangeDto {
	startLineNumber: number;
	startColumn: number;
	endLineNumber: number;
	endColumn: number;
}

/** 补全项 DTO */
interface CompletionItemDto {
	label?: string;
	kind?: number;
	detail?: string;
	documentation?: string;
	insertText?: string;
	insertTextRules?: number;
	filterText?: string;
	sortText?: string;
	commitCharacters?: string[];
	textEdit?: { range?: MonacoRangeDto; newText?: string };
	additionalTextEdits?: Array<{ range?: MonacoRangeDto; newText?: string }>;
}

/** 位置 DTO */
interface LocationDto {
	uri?: string;
	range?: MonacoRangeDto;
}

/** 文本编辑 DTO */
interface TextEditDto {
	range?: MonacoRangeDto;
	newText?: string;
}

/** 已注册 provider 句柄 */
let registered: Monaco.IDisposable[] = [];

/** 注册通用 LSP provider（幂等：重复调用仅更新同步上下文） */
export function ensureLspProviders(options: LspProvidersOptions): void {
	attachDocumentSync({
		shell: options.shell,
		monaco: options.monaco,
		getWorkspaceRoot: options.getWorkspaceRoot,
		getFolders: options.getFolders,
	});
	if (registered.length > 0) {
		return;
	}
	const { monaco } = options;
	const toRange = (range: MonacoRangeDto): Monaco.Range =>
		new monaco.Range(range.startLineNumber, range.startColumn, range.endLineNumber, range.endColumn);

	/** 查询补全并映射为 Monaco 建议 */
	const provideCompletionItems: Monaco.languages.CompletionItemProvider['provideCompletionItems'] = async (
		model,
		position
	) => {
		const target = modelTargetOf(model);
		if (!target) {
			return null;
		}
		const resp = await invokeGenericLsp({
			op: 'completion',
			relPath: target.rel,
			line: position.lineNumber,
			character: position.column,
			rootKey: target.rootKey,
		});
		const items = Array.isArray(resp?.items) ? (resp.items as CompletionItemDto[]) : [];
		if (items.length === 0) {
			return null;
		}
		const fallback: MonacoRangeDto = {
			startLineNumber: position.lineNumber,
			startColumn: position.column,
			endLineNumber: position.lineNumber,
			endColumn: position.column,
		};
		return {
			// info 透传服务器的「结果不完整」声明：Monaco 会据此在用户继续输入时重新请求，
			// info 否则超出单次窗口的成员（如 JDT LS 50 项之外的 substring）永远无法出现
			incomplete: resp?.isIncomplete === true,
			suggestions: items.map((item) => ({
				label: item.label ?? '',
				kind: item.kind ?? monaco.languages.CompletionItemKind.Text,
				detail: item.detail,
				documentation: item.documentation,
				insertText: item.insertText ?? item.label ?? '',
				insertTextRules: item.insertTextRules as Monaco.languages.CompletionItemInsertTextRule | undefined,
				filterText: item.filterText,
				sortText: item.sortText,
				commitCharacters: item.commitCharacters,
				range: toRange(item.textEdit?.range ?? fallback),
				additionalTextEdits: item.additionalTextEdits?.map((edit) => ({
					range: toRange(edit.range ?? fallback),
					text: edit.newText ?? '',
				})),
			})),
		};
	};

	/** 查询位置类结果（定义 / 引用共用） */
	const queryLocations = async (
		model: Monaco.editor.ITextModel,
		position: Monaco.Position,
		op: 'definition' | 'references'
	): Promise<Monaco.languages.Location[] | null> => {
		const target = modelTargetOf(model);
		if (!target) {
			return null;
		}
		const resp = await invokeGenericLsp({
			op,
			relPath: target.rel,
			line: position.lineNumber,
			character: position.column,
			rootKey: target.rootKey,
		});
		const locations = Array.isArray(resp?.locations) ? (resp.locations as LocationDto[]) : [];
		const mapped = locations
			.filter((item): item is LocationDto & { uri: string; range: MonacoRangeDto } => Boolean(item.uri && item.range))
			.map((item) => ({ uri: monaco.Uri.parse(item.uri), range: toRange(item.range) }));
		return mapped.length > 0 ? mapped : null;
	};

	registered.push(
		monaco.languages.registerCompletionItemProvider('*', { provideCompletionItems }),
		monaco.languages.registerHoverProvider('*', {
			provideHover: async (model, position) => {
				const target = modelTargetOf(model);
				if (!target) {
					return null;
				}
				const resp = await invokeGenericLsp({
					op: 'hover',
					relPath: target.rel,
					line: position.lineNumber,
					character: position.column,
					rootKey: target.rootKey,
				});
				const contents = resp?.contents;
				if (typeof contents !== 'string' || contents.length === 0) {
					return null;
				}
				return { contents: [{ value: contents }] };
			},
		}),
		monaco.languages.registerDefinitionProvider('*', {
			provideDefinition: (model, position) => queryLocations(model, position, 'definition'),
		}),
		monaco.languages.registerReferenceProvider('*', {
			provideReferences: (model, position) => queryLocations(model, position, 'references'),
		}),
		monaco.languages.registerDocumentFormattingEditProvider('*', {
			provideDocumentFormattingEdits: async (model) => {
				const target = modelTargetOf(model);
				if (!target) {
					return null;
				}
				const resp = await invokeGenericLsp({ op: 'formatting', relPath: target.rel, rootKey: target.rootKey });
				const edits = Array.isArray(resp?.edits) ? (resp.edits as TextEditDto[]) : [];
				const mapped = edits
					.filter((edit): edit is TextEditDto & { range: MonacoRangeDto } => Boolean(edit.range))
					.map((edit) => ({ range: toRange(edit.range), text: edit.newText ?? '' }));
				return mapped.length > 0 ? mapped : null;
			},
		})
	);
}

/** 注销全部 provider 与文档同步（设置开关关闭 / 窗口销毁时调用） */
export function disposeLspProviders(): void {
	registered.forEach((disposable) => disposable.dispose());
	registered = [];
	detachDocumentSync();
}
