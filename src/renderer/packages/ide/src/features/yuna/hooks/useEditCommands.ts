import { useCallback, type MutableRefObject } from 'react';
import type { editor as MonacoEditorNS } from 'monaco-editor';
import type { TFunction } from '../../../../../agent-chat/src/i18n';

export type EditActionKind = 'undo' | 'redo' | 'cut' | 'copy' | 'paste' | 'selectAll';

/**
 * 编辑命令到 Monaco 内置命令 id 的映射（实测 monaco-editor 0.52.2 源码）：
 *  - undo/redo 走全局 MultiCommand（编辑器聚焦时命中 code-editor 实现 → model.undo/redo）；
 *  - cut/copy 必须走 clipboard action id（execCommand 触发 textarea 剪贴板事件），
 *    直接 trigger('menu', 'cut') 命中 Handler.Cut 只删选区不写剪贴板；
 *  - selectAll 的内置 id 为 'editor.action.selectAll'（裸 'selectAll' 未注册）。
 */
const MONACO_EDIT_COMMAND_IDS: Record<Exclude<EditActionKind, 'paste'>, string> = {
	undo: 'undo',
	redo: 'redo',
	cut: 'editor.action.clipboardCutAction',
	copy: 'editor.action.clipboardCopyAction',
	selectAll: 'editor.action.selectAll',
};

export type UseEditCommandsParams = {
	shell: NonNullable<Window['yunaShell']> | undefined;
	t: TFunction;
	monacoEditorRef: MutableRefObject<MonacoEditorNS.IStandaloneCodeEditor | null>;
	flashComposerAttachErr: (msg: string) => void;
};

export type UseEditCommandsResult = {
	writeClipboardText: (text: string) => Promise<void>;
	readClipboardText: () => Promise<string>;
	runMonacoEditCommand: (kind: EditActionKind) => Promise<boolean>;
	runDomEditCommand: (kind: EditActionKind) => Promise<boolean>;
	executeEditAction: (kind: EditActionKind) => Promise<void>;
};

function isEditableDomTarget(target: EventTarget | null): boolean {
	if (!(target instanceof HTMLElement)) return false;
	const tag = target.tagName.toLowerCase();
	return tag === 'input' || tag === 'textarea' || target.isContentEditable;
}

/**
 * 全局编辑命令分发：依次尝试 Monaco → DOM 输入框 → 兜底 selection.copy。
 *
 * 行为说明：
 *  - Monaco 主编辑区聚焦时转发全部编辑命令（undo/redo/cut/copy/paste/selectAll）；
 *  - paste 显式携带剪贴板文本走 Handler.Paste（Electron 下 execCommand('paste') 不可靠）；
 *  - DOM 路径手动处理 `paste`（execCommand 在 input/textarea 不可靠）；
 *  - 任何步骤抛错都通过 `flashComposerAttachErr` 反馈给用户。
 */
export function useEditCommands(params: UseEditCommandsParams): UseEditCommandsResult {
	const { shell, t, monacoEditorRef, flashComposerAttachErr } = params;

	const writeClipboardText = useCallback(
		async (text: string) => {
			if (shell) {
				const r = (await shell.invoke('clipboard:writeText', text)) as { ok?: boolean; error?: string };
				if (!r?.ok) {
					throw new Error(r?.error ?? t('explorer.errClipboard'));
				}
				return;
			}
			await navigator.clipboard.writeText(text);
		},
		[shell, t]
	);

	const readClipboardText = useCallback(async () => {
		if (shell) {
			// info shell 契约返回纯文本字符串（空串表示读取失败/剪贴板为空）
			const text = (await shell.invoke('clipboard:readText')) as unknown;
			return typeof text === 'string' ? text : '';
		}
		return navigator.clipboard.readText();
	}, [shell]);

	const runMonacoEditCommand = useCallback(
		async (kind: EditActionKind) => {
			const ed = monacoEditorRef.current;
			if (!ed || !(ed.hasTextFocus?.() || ed.hasWidgetFocus?.())) {
				return false;
			}
			ed.focus();
			// info 粘贴需显式携带剪贴板文本：trigger('menu','paste') 的空 payload 会粘贴空文本，
			// 且 Electron 下 PasteAction 的 execCommand('paste') 失败后无 fallback
			if (kind === 'paste') {
				const text = await readClipboardText();
				ed.trigger('menu', kind, { text });
				return true;
			}
			// info 编辑器聚焦时转发 Monaco 内置命令（undo/redo/cut/copy/selectAll，id 映射见 MONACO_EDIT_COMMAND_IDS）
			ed.trigger('menu', MONACO_EDIT_COMMAND_IDS[kind], null);
			return true;
		},
		[monacoEditorRef, readClipboardText]
	);

	const runDomEditCommand = useCallback(
		async (kind: EditActionKind) => {
			const active = document.activeElement;
			if (!(active instanceof HTMLElement) || !isEditableDomTarget(active)) {
				return false;
			}
			active.focus();
			if (kind === 'paste') {
				const text = await readClipboardText();
				if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
					const start = active.selectionStart ?? active.value.length;
					const end = active.selectionEnd ?? start;
					active.setRangeText(text, start, end, 'end');
					active.dispatchEvent(new Event('input', { bubbles: true }));
					return true;
				}
				document.execCommand('insertText', false, text);
				return true;
			}
			return document.execCommand(
				kind === 'selectAll' ? 'selectAll' : kind === 'undo' ? 'undo' : kind === 'redo' ? 'redo' : kind
			);
		},
		[readClipboardText]
	);

	const executeEditAction = useCallback(
		async (kind: EditActionKind) => {
			try {
				if (await runMonacoEditCommand(kind)) {
					return;
				}
				if (await runDomEditCommand(kind)) {
					return;
				}
				if (kind === 'copy') {
					const selected = window.getSelection?.()?.toString() ?? '';
					if (selected.trim()) {
						await writeClipboardText(selected);
					}
				}
			} catch (e) {
				flashComposerAttachErr(e instanceof Error ? e.message : String(e));
			}
		},
		[flashComposerAttachErr, runDomEditCommand, runMonacoEditCommand, writeClipboardText]
	);

	return {
		writeClipboardText,
		readClipboardText,
		runMonacoEditCommand,
		runDomEditCommand,
		executeEditAction,
	};
}
