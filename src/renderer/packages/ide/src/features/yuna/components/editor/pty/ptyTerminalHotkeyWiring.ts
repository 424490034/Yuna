import type { Terminal } from '@xterm/xterm';
import type { SearchAddon } from '@xterm/addon-search';
import type { MutableRefObject } from 'react';
import type { TerminalAppSettings } from '../../../../../../../agent-chat/src/components/editor/terminalShared/terminalSettings';
import { dispatchTerminalHotkey } from '../terminalShared/terminalHotkeyDispatch';
import { installXtermHotkeyRouting } from '../terminalShared/terminalHotkeyXtermInstall';
import { mergeResolvedTerminalHotkeysMap } from '../../../../../../../agent-chat/src/components/editor/terminalShared/terminalSettings';

// 快捷键装配依赖：终端、壳、会话 id、搜索 addon 与各能力回调
export type PtyTerminalHotkeyDeps = {
	term: Terminal;
	shell: NonNullable<Window['yunaShell']>;
	sessionId: string;
	searchAddon: SearchAddon;
	getSettings(): TerminalAppSettings;
	copySelection(): Promise<boolean>;
	pasteFromClipboard(): Promise<boolean>;
	/** 运行选中文本（先聚焦终端再写入；未接线时不响应） */
	runSelectedText?(): Promise<void> | void;
	/** 打开「运行最近命令/最近目录」浮层（未接线时不响应） */
	runRecentOpen?(type: 'command' | 'cwd'): void;
	zoomLevelRef: MutableRefObject<number>;
	applyZoomFontSize(): void;
	getCwd(): string;
	showCopiedNotice(): void;
	openSearch(term: Terminal): void;
};

// 安装 xterm 快捷键路由并装配分发上下文，返回卸载函数
export function wirePtyTerminalHotkeys(deps: PtyTerminalHotkeyDeps): () => void {
	const {
		term,
		shell,
		sessionId,
		searchAddon,
		getSettings,
		copySelection,
		pasteFromClipboard,
		runSelectedText,
		runRecentOpen,
		zoomLevelRef,
		applyZoomFontSize,
		getCwd,
		showCopiedNotice,
		openSearch,
	} = deps;

	return installXtermHotkeyRouting(
		term,
		() => mergeResolvedTerminalHotkeysMap(getSettings()),
		(hotkeyId) => {
			void dispatchTerminalHotkey(hotkeyId, {
				term,
				write: async (data) => {
					await shell.invoke('term:sessionWrite', sessionId, data);
				},
				copySelection,
				pasteFromClipboard,
				selectAll: () => term.selectAll(),
				clear: () => term.clear(),
				runSelectedText,
				runRecent: {
					open: (type) => runRecentOpen?.(type),
				},
				getCwd,
				writeClipboardText: async (text) => {
					await shell.invoke('clipboard:writeText', text);
				},
				showCopiedNotice,
				zoom: {
					levelRef: zoomLevelRef,
					applyFontSize: applyZoomFontSize,
				},
				search: {
					addon: searchAddon,
					open: () => openSearch(term),
				},
			});
		}
	);
}
