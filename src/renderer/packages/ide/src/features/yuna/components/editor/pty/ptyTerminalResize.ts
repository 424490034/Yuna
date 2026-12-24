import type { Terminal } from '@xterm/xterm';
import type { FitAddon } from '@xterm/addon-fit';
import type { MutableRefObject } from 'react';
import type { TerminalAppSettings } from '../../../../../../../agent-chat/src/components/editor/terminalShared/terminalSettings';

// 尺寸装配依赖：终端、壳、会话 id 与各运行时引用
export type PtyTerminalResizeDeps = {
	term: Terminal;
	shell: NonNullable<Window['yunaShell']>;
	sessionId: string;
	activeRef: MutableRefObject<boolean>;
	fitRef: MutableRefObject<FitAddon | null>;
	containerRef: MutableRefObject<HTMLElement | null>;
	settingsRef: MutableRefObject<TerminalAppSettings>;
	zoomLevelRef: MutableRefObject<number>;
};

// 尺寸能力工厂：自适应重排与按缩放级别应用字号
export function createPtyTerminalResize(deps: PtyTerminalResizeDeps): {
	propagateResize(): void;
	applyZoomFontSize(): void;
} {
	const { term, shell, sessionId, activeRef, fitRef, containerRef, settingsRef, zoomLevelRef } = deps;

	// 自适应并通知主进程尺寸（仅激活标签参与）
	const propagateResize = () => {
		if (!activeRef.current || !fitRef.current || !containerRef.current) {
			return;
		}
		try {
			fitRef.current.fit();
			const dims = fitRef.current.proposeDimensions();
			if (dims) {
				void shell.invoke('term:sessionResize', sessionId, dims.cols, dims.rows);
			}
		} catch {
			/* ignore */
		}
	};

	// 按缩放级别应用字号并联动重排
	const applyZoomFontSize = () => {
		const base = settingsRef.current.fontSize;
		const scale = Math.pow(1.1, zoomLevelRef.current);
		term.options.fontSize = base * scale;
		try {
			term.refresh(0, term.rows - 1);
		} catch {
			/* ignore */
		}
		propagateResize();
	};

	return { propagateResize, applyZoomFontSize };
}
