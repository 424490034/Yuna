import { useEffect } from 'react';
import type { MutableRefObject } from 'react';
import type { Terminal } from '@xterm/xterm';
import type { FitAddon } from '@xterm/addon-fit';
import {
	applyTerminalOptions,
	applyTerminalTheme,
	type TerminalRenderTheme,
} from '../../../../../../../agent-chat/src/components/terminalShared/terminalXtermFactory';
import type { TerminalAppSettings } from '../../../../../../../agent-chat/src/components/editor/terminalShared/terminalSettings';

// 视图同步 hook 依赖：终端 / fit / 缩放引用与设置、主题、激活状态
export type PtyTerminalViewSyncDeps = {
	termRef: MutableRefObject<Terminal | null>;
	fitRef: MutableRefObject<FitAddon | null>;
	zoomLevelRef: MutableRefObject<number>;
	settings: TerminalAppSettings;
	themeColors: TerminalRenderTheme;
	active: boolean;
	sessionId: string;
};

// 视图同步 hook：设置 / 主题热更新，以及激活标签的尺寸自适应
export function usePtyTerminalViewSync(deps: PtyTerminalViewSyncDeps): void {
	const { termRef, fitRef, zoomLevelRef, settings, themeColors, active, sessionId } = deps;

	// 字号变更时重置缩放级别
	useEffect(() => {
		zoomLevelRef.current = 0;
	}, [settings.fontSize, zoomLevelRef]);

	// 设置变更热更新：统一走渲染层 applyTerminalOptions（含缩放）
	useEffect(() => {
		const term = termRef.current;
		if (!term) {
			return;
		}
		applyTerminalOptions(term, settings, Math.pow(1.1, zoomLevelRef.current));
		try {
			term.refresh(0, term.rows - 1);
		} catch {
			/* ignore */
		}
	}, [settings, termRef, zoomLevelRef]);

	// 主题变更热更新：统一走渲染层 applyTerminalTheme
	useEffect(() => {
		const term = termRef.current;
		if (!term) {
			return;
		}
		applyTerminalTheme(term, themeColors);
		try {
			term.refresh(0, term.rows - 1);
		} catch {
			/* ignore */
		}
	}, [themeColors, termRef]);

	// 终端切为激活标签时自适应尺寸并通知主进程
	useEffect(() => {
		if (!active) {
			return;
		}
		const term = termRef.current;
		const fit = fitRef.current;
		const shell = window.yunaShell;
		if (!term || !fit || !shell) {
			return;
		}
		const id = requestAnimationFrame(() => {
			try {
				fit.fit();
				const dims = fit.proposeDimensions();
				if (dims) {
					void shell.invoke('term:sessionResize', sessionId, dims.cols, dims.rows);
				}
			} catch {
				/* ignore */
			}
		});
		return () => cancelAnimationFrame(id);
	}, [active, sessionId, termRef, fitRef]);
}
