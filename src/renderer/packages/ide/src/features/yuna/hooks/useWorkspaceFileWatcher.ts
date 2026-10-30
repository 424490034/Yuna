import { useEffect, useRef } from 'react';
import type { YunaFolder } from '../utils/workspaceFolders';

/** 文件变更回调负载（rootKey 为空 = 全量/未知根，消费方按全量处理） */
export type WorkspaceFsChangePayload = { rootKey?: string };

type Params = {
	shell: NonNullable<Window['yunaShell']> | undefined;
	/** 多根 folder 列表（变化时全量同步主进程 watcher 集合） */
	folders: YunaFolder[];
	/** 变更事件处理（防抖后触发树刷新/git 徽标刷新/打开 tab 磁盘对账） */
	onFsChanged: (payload: WorkspaceFsChangePayload) => void | Promise<unknown>;
	/** 事件防抖窗口（ms） */
	debounceMs?: number;
};

/**
 * 工作区文件监听 hook：folders 变化时 `fs:watchSync` 同步主进程 watcher 集合；
 * 订阅 `workspaceFsChanged` 推送（带 rootKey），防抖后携带 rootKey 触发处理。
 * 防抖窗口内多根事件合并：单根透传 rootKey，多根/未知根按全量（rootKey 缺省）处理。
 * 浏览器 mock（无 subscribe 能力）自动降级为 noop。
 */
export function useWorkspaceFileWatcher({ shell, folders, onFsChanged, debounceMs = 500 }: Params): void {
	// 处理函数 ref 化（避免订阅随回调重建反复断开）
	const handlerRef = useRef(onFsChanged);
	handlerRef.current = onFsChanged;

	// 订阅变更推送（防抖聚合窗口内累计涉及的根；全量事件以 '*' 标记）
	useEffect(() => {
		if (!shell?.subscribeWorkspaceFsChanged) {
			return undefined;
		}
		let timer: number | null = null;
		/** 防抖窗口内涉及的根（'*' = 全量/未知根） */
		const pendingRoots = new Set<string>();
		const unsub = shell.subscribeWorkspaceFsChanged((payload) => {
			const rootKey = payload && typeof payload.rootKey === 'string' ? payload.rootKey : '';
			pendingRoots.add(rootKey || '*');
			if (timer != null) {
				window.clearTimeout(timer);
			}
			timer = window.setTimeout(() => {
				timer = null;
				const roots = [...pendingRoots];
				pendingRoots.clear();
				// info 单根事件透传 rootKey（供打开 tab 按根对账）；多根/未知根合并为全量
				const payloadOut: WorkspaceFsChangePayload =
					roots.length === 1 && roots[0] !== '*' ? { rootKey: roots[0] } : {};
				void handlerRef.current(payloadOut);
			}, debounceMs);
		});
		return () => {
			if (timer != null) {
				window.clearTimeout(timer);
				timer = null;
			}
			pendingRoots.clear();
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
