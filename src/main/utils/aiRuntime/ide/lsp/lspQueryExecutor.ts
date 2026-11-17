/**
 * lspQueryExecutor — 语义查询到协议请求的换算。
 *
 * 位置统一换算为 0 起始；查询一律发往文档主服务器（linter 只承担诊断）。
 * 无归属或会话不可用时返回 null，由调用方静默降级。
 */
import type { RequestParam, RequestType } from 'vscode-jsonrpc/node';
import {
	CodeActionRequest,
	CompletionRequest,
	DefinitionRequest,
	DocumentFormattingRequest,
	DocumentSymbolRequest,
	ExecuteCommandRequest,
	HoverRequest,
	ImplementationRequest,
	ReferencesRequest,
	RenameRequest,
	TypeDefinitionRequest,
} from 'vscode-languageserver-protocol';
import { requestCodeActions } from './lspCodeActions';
import { resolveFormattingOptions } from './lspFormatOptions';
import type { LspQueryInput } from './lspQueryTypes';
import { fileUriOf } from './lspPathUtils';

/** 会话管理器需具备的最小请求能力 */
export interface LspQuerySession {
	/** 向文档主会话发送请求 */
	requestForDocument<P, R, E>(
		uri: string,
		type: RequestType<P, R, E>,
		params: RequestParam<P>,
		timeoutMs?: number
	): Promise<R | null>;
}

/** 执行服务器命令（代码操作等以 command 形式返回时使用） */
export function executeLspCommand(
	manager: LspQuerySession,
	filePath: string,
	command: string,
	args: unknown[]
): Promise<unknown> {
	return manager.requestForDocument(fileUriOf(filePath), ExecuteCommandRequest.type, {
		command,
		arguments: args,
	});
}

/** 执行语义查询；无归属 server 或会话不可用时返回 null */
export async function executeLspQuery(manager: LspQuerySession, input: LspQueryInput): Promise<unknown> {
	const uri = fileUriOf(input.filePath);
	const position = { line: Math.max(0, input.line - 1), character: Math.max(0, input.character - 1) };
	const params = { textDocument: { uri }, position };
	switch (input.kind) {
		case 'completion':
			return manager.requestForDocument(uri, CompletionRequest.type, params);
		case 'hover':
			return manager.requestForDocument(uri, HoverRequest.type, params);
		case 'definition':
			return manager.requestForDocument(uri, DefinitionRequest.type, params);
		case 'typeDefinition':
			return manager.requestForDocument(uri, TypeDefinitionRequest.type, params);
		case 'implementation':
			return manager.requestForDocument(uri, ImplementationRequest.type, params);
		case 'references':
			return manager.requestForDocument(uri, ReferencesRequest.type, {
				...params,
				context: { includeDeclaration: true },
			});
		case 'rename':
			// info 重命名：交给服务器产出跨文件 WorkspaceEdit，落盘由编辑器侧应用
			return manager.requestForDocument(uri, RenameRequest.type, {
				...params,
				newName: input.newName ?? '',
			});
		case 'codeAction':
			// info 代码操作：默认补取 source 类（整理导入等），显式 kind 时按其过滤
			return requestCodeActions(
				(requestParams) => manager.requestForDocument(uri, CodeActionRequest.type, requestParams),
				{
					uri,
					range: {
						start: position,
						end: {
							line: Math.max(0, (input.endLine ?? input.line) - 1),
							character: Math.max(0, (input.endCharacter ?? input.character) - 1),
						},
					},
					...(input.only ? { only: input.only } : {}),
				}
			);
		case 'formatting':
			// info 缩进参数按 .editorconfig 与文件既有缩进推导，未命中时回落两空格
			return manager.requestForDocument(uri, DocumentFormattingRequest.type, {
				textDocument: { uri },
				options: await resolveFormattingOptions(input.filePath, input.content),
			});
		case 'documentSymbol':
			// info 文件内符号树（面包屑符号段数据源；无需光标位置）
			return manager.requestForDocument(uri, DocumentSymbolRequest.type, {
				textDocument: { uri },
			});
		default:
			return null;
	}
}
