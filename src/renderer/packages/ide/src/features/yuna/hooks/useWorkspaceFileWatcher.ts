import { useEffect, useRef } from 'react';
import type { YunaFolder } from '../../../../../agent-chat/src/utils/workspaceFolders';

/** 文件变更回调负载（rootKey 为空 = 全量/未知根，消费方按全量处理） */
export type WorkspaceFsChangePayload = {
	rootKey?: string;
	/** 本次防抖窗口内变更的相对路径（主进程 watcher 已提供时透传，供打开 tab 按路径精确对账） */
	paths?: string[];
};

/** 防抖窗口内单次广播携带的变更路径上限（与主进程单次广播上限一致） */
const MAX_PENDING_PATHS = 200;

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
 * 订阅 `workspaceFsChanged` 推送（带 rootKey + 变更相对路径），防抖后触发处理。
 * 防抖窗口内多根事件合并：单根透传 rootKey 与路径，多根/未知根按全量（rootKey 缺省）处理。
 * 浏览器 mock（无 subscribe 能力）自动降级为 noop。
 */
export function useWorkspaceFileWatcher({ shell, folders, onFsChanged, debounceMs = 500 }: Params): void {
	// 处理函数 ref 化（避免订阅随回调重建反复断开）
	const handlerRef = useRef(onFsChanged);
	handlerRef.current = onFsChanged;

	// 订阅变更推送（防抖聚合窗口内累计涉及的根与变更路径；全量事件以 '*' 标记）
	useEffect(() => {
		if (!shell?.subscribeWorkspaceFsChanged) {
			return undefined;
		}
		let timer: number | null = null;
		/** 防抖窗口内涉及的根（'*' = 全量/未知根） */
		const pendingRoots = new Set<string>();
		/** 防抖窗口内累积的变更相对路径（去重；超界即视为全量） */
		const pendingPaths = new Set<string>();
		/** 路径信息已超界：本次按全量对账 */
		let pathOverflow = false;
		const unsub = shell.subscribeWorkspaceFsChanged((payload) => {
			const rootKey = payload && typeof payload.rootKey === 'string' ? payload.rootKey : '';
			pendingRoots.add(rootKey || '*');
			// info 主进程 watcher 提供路径时按路径精确对账；缺失/空表示整根变更，退化为全量
			const incomingPaths = Array.isArray(payload?.paths)
				? payload.paths.filter((item): item is string => typeof item === 'string')
				: [];
			if (incomingPaths.length === 0) {
				pathOverflow = true;
			} else if (!pathOverflow) {
				for (const rel of incomingPaths) {
					pendingPaths.add(rel);
					if (pendingPaths.size >= MAX_PENDING_PATHS) {
						pathOverflow = true;
						pendingPaths.clear();
						break;
					}
				}
			}
			if (timer != null) {
				window.clearTimeout(timer);
			}
			timer = window.setTimeout(() => {
				timer = null;
				const roots = [...pendingRoots];
				const changedPaths = [...pendingPaths];
				const overflow = pathOverflow;
				pendingRoots.clear();
				pendingPaths.clear();
				pathOverflow = false;
				// info 单根事件透传 rootKey + 变更路径（供打开 tab 按路径精确对账）；多根/未知根/路径超界合并为全量
				const payloadOut: WorkspaceFsChangePayload =
					roots.length === 1 && roots[0] !== '*'
						? { rootKey: roots[0], ...(overflow || changedPaths.length === 0 ? {} : { paths: changedPaths }) }
						: {};
				void handlerRef.current(payloadOut);
			}, debounceMs);
		});
		return () => {
			if (timer != null) {
				window.clearTimeout(timer);
				timer = null;
			}
			pendingRoots.clear();
			pendingPaths.clear();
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
