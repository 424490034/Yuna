// info Dock 断点同步：挂载/线程切换时拉取断点列表写入 store；收到 breakpointsChanged 事件后重拉
// info 断点拉取失败静默处理，不阻断调试主流程

import { useCallback, useEffect, useRef, useState } from 'react';
import { buildDapBreakpointsBody, useDapBreakpoints } from '../../../../../../../agent-chat/src/apis/dap';
import type { DapBreakpointItem } from '../../../../../../../agent-chat/src/apis/dap';
import {
	applyDapBreakpoints,
	useDapBreakpointsForThread,
	useLastDapEvent,
	type IdeDapStateEvent,
} from '../../../../../../../agent-chat/src/utils/debugStateStore';

/** 断点控制器返回值 */
export interface DapBreakpointsController {
	/** 当前线程断点列表 */
	breakpoints: DapBreakpointItem[];
	/** 断点列表加载中 */
	loading: boolean;
	/** 重新拉取断点 */
	refresh: () => Promise<void>;
}

/**
 * 断点同步控制器。
 * @param threadId 当前聊天线程 id
 */
export function useDapBreakpointsSync(threadId: string): DapBreakpointsController {
	// info 断点请求
	const [, fetchBreakpoints] = useDapBreakpoints();
	// info store 中的当前线程断点
	const breakpoints = useDapBreakpointsForThread(threadId);
	// info 最近一次状态事件（用于感知 breakpointsChanged）
	const lastEvent = useLastDapEvent();
	// info 加载态与已处理事件引用（初始持有当前事件，避免挂载时重复拉取）
	const [loading, setLoading] = useState(false);
	const handledEventRef = useRef<IdeDapStateEvent | null>(lastEvent);
	// info 以 ref 镜像最新 fetch，避免 effect 依赖 useCallback
	const fetchRef = useRef(fetchBreakpoints);
	fetchRef.current = fetchBreakpoints;

	// info 按 list 操作拉取断点并写入 store
	const refresh = useCallback(async (): Promise<void> => {
		setLoading(true);
		try {
			const res = await fetchRef.current({
				data: buildDapBreakpointsBody({ op: 'list', threadId, file: '' }),
			});
			if (res.data?.ok) {
				applyDapBreakpoints(threadId, res.data.breakpoints ?? []);
			}
		} catch {
			// info 断点列表失败不打断其它调试能力
		} finally {
			setLoading(false);
		}
	}, [threadId]);

	// info 以 ref 镜像 refresh，供事件 effect 调用
	const refreshRef = useRef(refresh);
	refreshRef.current = refresh;

	// info 挂载/线程切换时拉取一次
	useEffect(() => {
		void refreshRef.current();
	}, [threadId]);

	// info 收到 breakpointsChanged 事件后重拉（同一事件只处理一次）
	useEffect(() => {
		if (!lastEvent || lastEvent.kind !== 'breakpointsChanged') return;
		if (handledEventRef.current === lastEvent) return;
		handledEventRef.current = lastEvent;
		void refreshRef.current();
	}, [lastEvent]);

	return { breakpoints, loading, refresh };
}
