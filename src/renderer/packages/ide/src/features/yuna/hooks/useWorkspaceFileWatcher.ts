import { useEffect, useRef } from 'react';
import type { YunaFolder } from '../utils/workspaceFolders';

type Params = {
	shell: NonNullable<Window['yunaShell']> | undefined;
	/** 多根 folder 列表（变化时全量同步主进程 watcher 集合） */
	folders: YunaFolder[];
	/** 变更事件处理（防抖后触发树刷新/git 徽标刷新） */
	onFsChanged: () => void | Promise<unknown>;
	/** 事件防抖窗口（ms） */
	debounceMs?: number;
};

/**
 * 工作区文件监听 hook：folders 变化时 `fs:watchSync` 同步主进程 watcher 集合；
 * 订阅 `workspaceFsChanged` 推送（带 rootKey），防抖后触发树刷新。
 * 浏览器 mock（无 subscribe 能力）自动降级为 noop。
 */
export function useWorkspaceFileWatcher({ shell, folders, onFsChanged, debounceMs = 500 }: Params): void {
	// 处理函数 ref 化（避免订阅随回调重建反复断开）
	const handlerRef = useRef(onFsChanged);
	handlerRef.current = onFsChanged;

	// 订阅变更推送（全局；rootKey 由消费方经 refreshGit 全量刷新，无需按根过滤）
	useEffect(() => {
		if (!shell?.subscribeWorkspaceFsChanged) {
			return undefined;
		}
		let timer: number | null = null;
		const unsub = shell.subscribeWorkspaceFsChanged(() => {
			if (timer != null) {
				window.clearTimeout(timer);
			}
			timer = window.setTimeout(() => {
				timer = null;
				void handlerRef.current();
			}, debounceMs);
		});
		return () => {
			if (timer != null) {
				window.clearTimeout(timer);
				timer = null;
			}
			unsub();
		};
	}, [shell, debounceMs]);

	// folders 变化（增删参考项目/切工作区/失联）时全量同步主进程监听集合
	useEffect(() => {
		if (!shell || folders.length === 0) {
			return;
		}
		void shell.invoke(
			'fs:watchSync',
			folders.map((f) => ({ rootKey: f.rootKey, absPath: f.absPath, exists: f.exists }))
		);
	}, [shell, folders]);
}
