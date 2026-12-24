// info Dock 会话控制：挂载时拉取会话列表回填 store，并按当前线程过滤 + 维护选择态
// info store 仍是权威数据源，拉取仅用于首次进入 Dock 时补齐事件缺失的快照

import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useDapSessionList } from '../../../../../../../agent-chat/src/apis/dap';
import {
	applyIdeDapStateEvent,
	selectDebugSession,
	useDebugSelectedSessionId,
	useDebugSessionsForThread,
} from '../../../../../../../agent-chat/src/utils/debugStateStore';
import type { IdeDapSessionSnapshot } from '../../../../../../../agent-chat/src/types/ipcTypes';

/** 会话控制器返回值 */
export interface DapSessionsController {
	/** 当前线程的会话快照 */
	sessions: IdeDapSessionSnapshot[];
	/** 生效的会话（选中优先，否则取首个） */
	selectedSession: IdeDapSessionSnapshot | null;
	/** 选择会话 */
	selectSession: (sessionId: string) => void;
}

/**
 * 会话控制器：回填 + 过滤 + 选择。
 * @param threadId 当前聊天线程 id
 */
export function useDapSessions(threadId: string): DapSessionsController {
	// info 会话列表拉取（手动触发）
	const [, fetchSessionList] = useDapSessionList();
	// info 以 ref 镜像最新 fetch，避免 effect 依赖 useCallback
	const fetchRef = useRef(fetchSessionList);
	fetchRef.current = fetchSessionList;

	// info 首次挂载/线程切换时拉取一次会话列表并回填 store
	useEffect(() => {
		let cancelled = false;
		const fetch = fetchRef.current;
		fetch({ data: { threadId } })
			.then((res) => {
				const payload = res.data;
				if (cancelled || !payload?.ok || !payload.sessions) return;
				applyIdeDapStateEvent({
					threadId,
					sessionId: payload.active?.id ?? '',
					kind: 'sessionListChanged',
					sessions: payload.sessions,
				});
			})
			.catch(() => undefined);
		return () => {
			cancelled = true;
		};
	}, [threadId]);

	// info 当前线程会话（store 过滤）
	const sessions = useDebugSessionsForThread(threadId);
	// info 选择态（store）
	const selectedSessionId = useDebugSelectedSessionId();

	// info 生效会话：选中项仍在列表则优先，否则回退首个
	const selectedSession = useMemo(() => {
		if (selectedSessionId !== null) {
			const matched = sessions.find((session) => session.id === selectedSessionId);
			if (matched) return matched;
		}
		return sessions[0] ?? null;
	}, [sessions, selectedSessionId]);

	// info 选择会话（写入 store 触发订阅刷新）
	const selectSession = useCallback((sessionId: string) => {
		selectDebugSession(sessionId);
	}, []);

	return { sessions, selectedSession, selectSession };
}
