/**
 * 本地模型窗口操作：最小化 / 最大化还原 / 关闭，以及最大化状态同步。
 *
 * 该窗口是 IDE 体系的独立无边框窗口，窗口管理统一走 yunaShell 的窗口动作通道。
 */
import { useCallback, useEffect, useRef, useState } from 'react';

/** 窗口状态变更通知（拖动双击最大化后通知菜单刷新） */
export const LOCAL_LLM_WINDOW_STATE_EVENT = 'local-llm:window-state-changed';

/** 平台窗口管理返回的最大化状态 */
export function readWindowMaximized(result: unknown): boolean | null {
	if (!result || typeof result !== 'object') {
		return null;
	}
	const record = result as { ok?: unknown; maximized?: unknown };
	return record.ok === true && typeof record.maximized === 'boolean' ? record.maximized : null;
}

/** 本地模型窗口操作结果 */
export interface UseLocalLlmWindowActionsResult {
	/** 当前是否最大化 */
	maximized: boolean;
	/** 窗口操作进行中（期间禁用菜单项） */
	busy: boolean;
	/** 读取当前最大化状态 */
	refresh: () => void;
	/** 最小化窗口 */
	minimize: () => void;
	/** 切换最大化 / 还原 */
	toggleMaximize: () => void;
	/** 关闭窗口 */
	close: () => void;
}

/** 本地模型窗口操作 hook */
export function useLocalLlmWindowActions(): UseLocalLlmWindowActionsResult {
	/** 当前最大化为状态 */
	const [maximized, setMaximized] = useState(false);
	/** 是否有窗口操作在途 */
	const [busy, setBusy] = useState(false);
	/** 操作在途同步锁（防连点重复提交） */
	const busyRef = useRef(false);

	/** 读取当前最大化状态 */
	const refresh = useCallback((): void => {
		const shell = typeof window === 'undefined' ? undefined : window.yunaShell;
		if (!shell) {
			return;
		}
		void shell
			.invoke('app:windowGetState')
			.then((result) => {
				const next = readWindowMaximized(result);
				if (next !== null) {
					setMaximized(next);
				}
			})
			.catch(() => undefined);
	}, []);

	/** 运行一次窗口操作（进行中禁用菜单项） */
	const run = useCallback(async (task: (shell: NonNullable<Window['yunaShell']>) => Promise<void>): Promise<void> => {
		const shell = typeof window === 'undefined' ? undefined : window.yunaShell;
		if (!shell || busyRef.current) {
			return;
		}
		busyRef.current = true;
		setBusy(true);
		try {
			await task(shell);
		} catch {
			// info 窗口操作失败保持原状态，不阻断菜单后续操作
		} finally {
			busyRef.current = false;
			setBusy(false);
		}
	}, []);

	/** 最小化当前窗口 */
	const minimize = useCallback((): void => {
		void run(async (shell) => {
			await shell.invoke('app:windowMinimize');
		});
	}, [run]);

	/** 切换最大化 / 还原，并回读状态 */
	const toggleMaximize = useCallback((): void => {
		void run(async (shell) => {
			const toggled = await shell.invoke('app:windowToggleMaximize');
			const fromToggle = readWindowMaximized(toggled);
			if (fromToggle !== null) {
				setMaximized(fromToggle);
				return;
			}
			const state = await shell.invoke('app:windowGetState');
			const fromState = readWindowMaximized(state);
			if (fromState !== null) {
				setMaximized(fromState);
			}
		});
	}, [run]);

	/** 关闭当前窗口 */
	const close = useCallback((): void => {
		void run(async (shell) => {
			await shell.invoke('app:windowClose');
		});
	}, [run]);

	/** 订阅拖动双击触发的外部状态变化 */
	useEffect(() => {
		const onStateChanged = (): void => {
			refresh();
		};
		window.addEventListener(LOCAL_LLM_WINDOW_STATE_EVENT, onStateChanged);
		return () => window.removeEventListener(LOCAL_LLM_WINDOW_STATE_EVENT, onStateChanged);
	}, [refresh]);

	return { maximized, busy, refresh, minimize, toggleMaximize, close };
}
