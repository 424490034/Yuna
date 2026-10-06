/**
 * lspDiagnosticsSink — 通用 LSP 诊断写入 Monaco markers。
 *
 * 复用既有 `ide-lsp` marker 归属，保证与 TypeScript 通道视觉一致（同一问题面板来源）。
 */
import type * as Monaco from 'monaco-editor';

/** 诊断条目（主进程已换算为 1 起始坐标） */
export interface LspDiagnosticDto {
	/** 起始行（1 起始） */
	line?: number;
	/** 起始列（1 起始） */
	character?: number;
	/** 结束行（1 起始） */
	endLine?: number;
	/** 结束列（1 起始） */
	endCharacter?: number;
	/** 消息 */
	message?: string;
	/** 严重级别（error / warning / info） */
	severity?: string;
}

/** 诊断严重级别 → Monaco MarkerSeverity */
function markerSeverity(monaco: typeof Monaco, value?: string): number {
	if (value === 'error') {
		return monaco.MarkerSeverity.Error;
	}
	if (value === 'warning') {
		return monaco.MarkerSeverity.Warning;
	}
	return monaco.MarkerSeverity.Info;
}

/** 把诊断写入模型 markers（模型已销毁时静默忽略） */
export function applyLspDiagnostics(
	monaco: typeof Monaco,
	model: Monaco.editor.ITextModel,
	list: LspDiagnosticDto[]
): void {
	try {
		monaco.editor.setModelMarkers(
			model,
			'ide-lsp',
			list
				.filter((item) => typeof item.message === 'string' && item.message.length > 0)
				.map((item) => {
					const line = Math.max(1, Math.floor(item.line ?? 1));
					const character = Math.max(1, Math.floor(item.character ?? 1));
					const endLine = Math.max(line, Math.floor(item.endLine ?? line));
					const endCharacter = Math.max(character + 1, Math.floor(item.endCharacter ?? character + 1));
					return {
						message: item.message ?? '',
						severity: markerSeverity(monaco, item.severity),
						startLineNumber: line,
						startColumn: character,
						endLineNumber: endLine,
						endColumn: endCharacter,
					};
				})
		);
	} catch {
		// info 模型已随编辑器销毁，markers 写入无意义
	}
}
