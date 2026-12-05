import { startTransition, useCallback, useMemo, useState } from 'react';
import type {
	AgentSessionSnapshot,
	AgentSessionSnapshotAgent,
	AgentUserInputRequest,
} from '../types/agentSessionTypes';
import { normalizeSelectedAgentId, pickSelectedAgentId } from '../utils/agentSessionSelection';

export type AgentSessionState = {
	agentsById: Record<string, AgentSessionSnapshotAgent>;
	selectedAgentId: string | null;
	/** 选中项是否由用户显式固定（快照刷新时优先保留，避免被活跃项自动切走） */
	selectionPinned: boolean;
	pendingUserInput: AgentUserInputRequest | null;
	/** 详情导航作用域：仅展示该组 agent id；null 表示不限（整会话可见） */
	navScopeAgentIds: string[] | null;
};

function emptyAgentSession(): AgentSessionState {
	return {
		agentsById: {},
		selectedAgentId: null,
		selectionPinned: false,
		pendingUserInput: null,
		navScopeAgentIds: null,
	};
}

/** 归一导航作用域：仅保留当前会话存在的 id，空集合或未传回落 null */
function normalizeNavScope(
	scopeAgentIds: string[] | undefined,
	agentsById: Record<string, AgentSessionSnapshotAgent>
): string[] | null {
	if (!scopeAgentIds || scopeAgentIds.length === 0) {
		return null;
	}
	const existingIds = Array.from(new Set(scopeAgentIds.filter((id) => Boolean(agentsById[id]))));
	return existingIds.length > 0 ? existingIds : null;
}

export function useAgentSession() {
	const [sessionsByThread, setSessionsByThread] = useState<Record<string, AgentSessionState>>({});

	const restoreAgentSession = useCallback((threadId: string, snapshot: AgentSessionSnapshot | null | undefined) => {
		const nextAgentsById = snapshot?.agents ?? {};
		// info 会话快照是后台同步数据，降为可中断更新，避免整页重渲染抢占输入与滚动
		startTransition(() => {
			setSessionsByThread((prev) => {
				const current = prev[threadId] ?? emptyAgentSession();
				const pendingAgentId =
					snapshot?.pendingUserInput?.agentId && nextAgentsById[snapshot.pendingUserInput.agentId]
						? snapshot.pendingUserInput.agentId
						: null;
				// info 用户显式选中的子任务在快照刷新时保持不动；仅当选中失效或未固定时才自动跟随活跃项
				const keepPinnedSelection =
					!pendingAgentId &&
					current.selectionPinned &&
					Boolean(current.selectedAgentId && nextAgentsById[current.selectedAgentId]);
				const selectedAgentId =
					pendingAgentId ??
					(keepPinnedSelection
						? current.selectedAgentId
						: pickSelectedAgentId(current.selectedAgentId, nextAgentsById));
				// info 刷新快照保留当前详情导航作用域，避免同步后列表回弹到整会话
				const navScopeAgentIds = normalizeNavScope(
					current.navScopeAgentIds ?? undefined,
					nextAgentsById
				);
				return {
					...prev,
					[threadId]: {
						agentsById: nextAgentsById,
						selectedAgentId,
						selectionPinned: keepPinnedSelection,
						pendingUserInput: snapshot?.pendingUserInput ?? null,
						navScopeAgentIds,
					},
				};
			});
		});
	}, []);

	const clearAgentSession = useCallback((threadId: string) => {
		setSessionsByThread((prev) => {
			if (!prev[threadId]) {
				return prev;
			}
			const next = { ...prev };
			delete next[threadId];
			return next;
		});
	}, []);

	const setSelectedAgent = useCallback(
		(threadId: string, agentId: string | null, scopeAgentIds?: string[]) => {
			setSessionsByThread((prev) => {
				const current = prev[threadId] ?? emptyAgentSession();
				// info 归一选中 id：无效 id 回落最近更新项，固定标记跟随归一结果
				const nextSelected =
					agentId === null ? null : normalizeSelectedAgentId(agentId, current.agentsById);
				return {
					...prev,
					[threadId]: {
						...current,
						selectedAgentId: nextSelected,
						selectionPinned: nextSelected !== null,
						navScopeAgentIds: normalizeNavScope(scopeAgentIds, current.agentsById),
					},
				};
			});
		},
		[]
	);

	const getAgentSession = useCallback(
		(threadId: string | null): AgentSessionState | null => {
			if (!threadId) {
				return null;
			}
			return sessionsByThread[threadId] ?? null;
		},
		[sessionsByThread]
	);

	return useMemo(
		() => ({
			sessionsByThread,
			restoreAgentSession,
			clearAgentSession,
			setSelectedAgent,
			getAgentSession,
		}),
		[sessionsByThread, restoreAgentSession, clearAgentSession, setSelectedAgent, getAgentSession]
	);
}
