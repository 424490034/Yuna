/**
 * lspProviders — 通用 LSP 的 Monaco provider 注册。
 *
 * 五个 provider 均以 `*` 注册，归属判定统一交给 lspDocumentSync（按扩展名 + 保留语言让位）；
 * 无语言服务器接管的文件一律返回 null，编辑器行为与未接入时完全一致。
 */
import type * as Monaco from 'monaco-editor';
import type { YunaShellAPI } from '../../../../../../agent-chat/src/types/yunaShell';
import type { YunaFolder } from '../../../../../../agent-chat/src/utils/workspaceFolders';
import { attachDocumentSync, detachDocumentSync, invokeGenericLsp, modelTargetOf } from './lspDocumentSync';
import { LspRequestCoordinator, lspRequestKey } from './lspRequestCoordinator';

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

/** 单文件编辑组 DTO */
interface FileEditsDto {
	uri?: string;
	edits?: TextEditDto[];
}

/** 资源操作 DTO */
interface ResourceEditDto {
	create?: string[];
	rename?: Array<{ from?: string; to?: string }>;
	delete?: string[];
}

/** 跨文件编辑 DTO（重命名 / 代码操作） */
interface WorkspaceEditDto {
	files?: FileEditsDto[];
	resource?: ResourceEditDto;
}

/** 代码操作 DTO */
interface CodeActionDto {
	title?: string;
	kind?: string;
	isPreferred?: boolean;
	edit?: WorkspaceEditDto;
	command?: { title?: string; command?: string; arguments?: unknown[] };
	disabledReason?: string;
}

/** 已注册 provider 句柄 */
let registered: Monaco.IDisposable[] = [];

/** 服务器命令执行动作 id（代码操作的命令型分支） */
const EXECUTE_COMMAND_ID = 'yuna.lsp.executeCommand';

/** 补全 / 悬停请求取消协调器（同 uri + 位置只保留最新结果） */
const requestCoordinator = new LspRequestCoordinator();

/** 命令执行动作是否已注册（Monaco 命令注册无句柄，进程内只需一次） */
let commandRegistered = false;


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

	/** 跨文件编辑 DTO → Monaco 工作区编辑（无有效内容返回 null） */
	const toWorkspaceEdit = (dto: WorkspaceEditDto | undefined): Monaco.languages.WorkspaceEdit | null => {
		const edits: Monaco.languages.IWorkspaceTextEdit[] = [];
		for (const file of dto?.files ?? []) {
			if (!file.uri) {
				continue;
			}
			const resource = monaco.Uri.parse(file.uri);
			for (const edit of file.edits ?? []) {
				if (!edit.range) {
					continue;
				}
				edits.push({ resource, versionId: undefined, textEdit: { range: toRange(edit.range), text: edit.newText ?? '' } });
			}
		}
		const resource = dto?.resource;
		const create = (resource?.create ?? []).map((uri) => ({ uri: monaco.Uri.parse(uri) }));
		const rename = (resource?.rename ?? [])
			.filter((item): item is { from: string; to: string } => Boolean(item.from && item.to))
			.map((item) => ({ oldUri: monaco.Uri.parse(item.from), newUri: monaco.Uri.parse(item.to) }));
		const remove = (resource?.delete ?? []).map((uri) => ({ uri: monaco.Uri.parse(uri) }));
		if (edits.length === 0 && create.length === 0 && rename.length === 0 && remove.length === 0) {
			return null;
		}
		return {
			edits,
			...(create.length > 0 ? { create } : {}),
			...(rename.length > 0 ? { rename } : {}),
			...(remove.length > 0 ? { delete: remove } : {}),
		};
	};

	/** 查询补全并映射为 Monaco 建议 */
	const provideCompletionItems: Monaco.languages.CompletionItemProvider['provideCompletionItems'] = async (
		model,
		position
	) => {
		const target = modelTargetOf(model);
		if (!target) {
			return null;
		}
		const token = requestCoordinator.begin(
			lspRequestKey(model.uri.toString(), 'completion', position.lineNumber, position.column)
		);
		try {
			const resp = await invokeGenericLsp({
				op: 'completion',
				relPath: target.rel,
				line: position.lineNumber,
				character: position.column,
				rootKey: target.rootKey,
			});
			// info 同一位置已有更新的补全请求：丢弃晚到的旧响应
			if (!requestCoordinator.isLatest(token)) {
				return null;
			}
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
		} finally {
			requestCoordinator.complete(token);
		}
	};

	/** 查询位置类结果（定义 / 类型定义 / 实现 / 引用共用） */
	const queryLocations = async (
		model: Monaco.editor.ITextModel,
		position: Monaco.Position,
		op: 'definition' | 'typeDefinition' | 'implementation' | 'references'
	): Promise<Monaco.languages.Location[] | null> => {
		const target = modelTargetOf(model);
		if (!target) {
			return null;
		}
		// info 同 uri + 位置 + 动作只保留最新一次结果：早发晚到的旧定义响应作废
		const token = requestCoordinator.begin(
			lspRequestKey(model.uri.toString(), op, position.lineNumber, position.column)
		);
		try {
			const resp = await invokeGenericLsp({
				op,
				relPath: target.rel,
				line: position.lineNumber,
				character: position.column,
				rootKey: target.rootKey,
			});
			// info 被更新请求取代后不再回填，返回 null 交由 Monaco 丢弃
			if (!requestCoordinator.isLatest(token)) {
				return null;
			}
			const locations = Array.isArray(resp?.locations) ? (resp.locations as LocationDto[]) : [];
			const mapped = locations
				.filter((item): item is LocationDto & { uri: string; range: MonacoRangeDto } =>
					Boolean(item.uri && item.range)
				)
				.map((item) => ({ uri: monaco.Uri.parse(item.uri), range: toRange(item.range) }));
			// info 全部位置原样交给 Monaco：单定义直跳、多定义由内置选择器列出
			return mapped.length > 0 ? mapped : null;
		} finally {
			requestCoordinator.complete(token);
		}
	};

	// info 命令型代码操作经 nodeServer 转交服务器 executeCommand（Monaco 命令注册无句柄，进程内一次）
	if (!commandRegistered) {
		monaco.editor.registerCommand(
			EXECUTE_COMMAND_ID,
			(_accessor, relPath: string, rootKey: string, command: string, args: unknown[]) => {
				void invokeGenericLsp({ op: 'executeCommand', relPath, rootKey, command, arguments: args });
			}
		);
		commandRegistered = true;
	}

	registered.push(
		monaco.languages.registerCompletionItemProvider('*', { provideCompletionItems }),
		monaco.languages.registerHoverProvider('*', {
			provideHover: async (model, position) => {
				const target = modelTargetOf(model);
				if (!target) {
					return null;
				}
				const token = requestCoordinator.begin(
					lspRequestKey(model.uri.toString(), 'hover', position.lineNumber, position.column)
				);
				try {
					const resp = await invokeGenericLsp({
						op: 'hover',
						relPath: target.rel,
						line: position.lineNumber,
						character: position.column,
						rootKey: target.rootKey,
					});
					// info 同一位置已有更新的悬停请求：丢弃晚到的旧响应
					if (!requestCoordinator.isLatest(token)) {
						return null;
					}
					const contents = resp?.contents;
					if (typeof contents !== 'string' || contents.length === 0) {
						return null;
					}
					return { contents: [{ value: contents }] };
				} finally {
					requestCoordinator.complete(token);
				}
			},
		}),
		monaco.languages.registerDefinitionProvider('*', {
			provideDefinition: (model, position) => queryLocations(model, position, 'definition'),
		}),
		monaco.languages.registerTypeDefinitionProvider('*', {
			provideTypeDefinition: (model, position) => queryLocations(model, position, 'typeDefinition'),
		}),
		monaco.languages.registerImplementationProvider('*', {
			provideImplementation: (model, position) => queryLocations(model, position, 'implementation'),
		}),
		monaco.languages.registerReferenceProvider('*', {
			provideReferences: (model, position) => queryLocations(model, position, 'references'),
		}),
		monaco.languages.registerRenameProvider('*', {
			provideRenameEdits: async (model, position, newName) => {
				const target = modelTargetOf(model);
				if (!target) {
					return null;
				}
				const resp = await invokeGenericLsp({
					op: 'rename',
					relPath: target.rel,
					line: position.lineNumber,
					character: position.column,
					newName,
					rootKey: target.rootKey,
				});
				return toWorkspaceEdit(resp?.edit as WorkspaceEditDto | undefined);
			},
		}),
		monaco.languages.registerCodeActionProvider('*', {
			provideCodeActions: async (model, range, context) => {
				const target = modelTargetOf(model);
				if (!target) {
					return null;
				}
				// info 编辑器显式请求某类操作（如 Source Action 菜单）时透传 kind 过滤
				const only = context.only;
				const resp = await invokeGenericLsp({
					op: 'codeAction',
					relPath: target.rel,
					line: range.startLineNumber,
					character: range.startColumn,
					endLine: range.endLineNumber,
					endCharacter: range.endColumn,
					rootKey: target.rootKey,
					...(only ? { only: [only] } : {}),
				});
				const list = Array.isArray(resp?.actions) ? (resp.actions as CodeActionDto[]) : [];
				// info 仅保留可执行载体（编辑或命令）；诊断上下文直接透传编辑器 markers
				const actions: Monaco.languages.CodeAction[] = [];
				for (const action of list) {
					if (!action.title) {
						continue;
					}
					const edit = toWorkspaceEdit(action.edit);
					const command = action.command?.command
						? {
								id: EXECUTE_COMMAND_ID,
								title: action.command.title ?? action.title,
								arguments: [
									target.rel,
									target.rootKey ?? '',
									action.command.command,
									action.command.arguments ?? [],
								],
							}
						: undefined;
					if (!edit && !command) {
						continue;
					}
					actions.push({
						title: action.title,
						...(action.kind ? { kind: action.kind } : {}),
						...(action.isPreferred ? { isPreferred: true } : {}),
						...(edit ? { edit } : {}),
						...(command ? { command } : {}),
						diagnostics: context.markers,
						...(action.disabledReason ? { disabled: action.disabledReason } : {}),
					});
				}
				return actions.length > 0 ? { actions, dispose: () => undefined } : null;
			},
		}),
		monaco.languages.registerDocumentFormattingEditProvider('*', {
			provideDocumentFormattingEdits: async (model) => {
				const target = modelTargetOf(model);
				if (!target) {
					return null;
				}
				const resp = await invokeGenericLsp({
					op: 'formatting',
					relPath: target.rel,
					rootKey: target.rootKey,
					text: model.getValue(),
				});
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
	requestCoordinator.reset();
	detachDocumentSync();
}
