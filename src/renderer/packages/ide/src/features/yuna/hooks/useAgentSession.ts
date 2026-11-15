import { useCallback, useMemo, useState } from 'react';
import type {
	AgentSessionSnapshot,
	AgentSessionSnapshotAgent,
	AgentUserInputRequest,
} from '../types/agentSessionTypes';
import { normalizeSelectedAgentId, pickSelectedAgentId } from '../utils/agentSessionSelection';

export type AgentSessionState = {
	agentsById: Record<string, AgentSessionSnapshotAgent>;
	selectedAgentId: string | null;
	pendingUserInput: AgentUserInputRequest | null;
	/** 详情导航作用域：仅展示该组 agent id；null 表示不限（整会话可见） */
	navScopeAgentIds: string[] | null;
};

function emptyAgentSession(): AgentSessionState {
	return {
		agentsById: {},
		selectedAgentId: null,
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
		setSessionsByThread((prev) => {
			const current = prev[threadId] ?? emptyAgentSession();
			const pendingAgentId =
				snapshot?.pendingUserInput?.agentId && nextAgentsById[snapshot.pendingUserInput.agentId]
					? snapshot.pendingUserInput.agentId
					: null;
			const selectedAgentId = pendingAgentId ?? pickSelectedAgentId(current.selectedAgentId, nextAgentsById);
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
					pendingUserInput: snapshot?.pendingUserInput ?? null,
					navScopeAgentIds,
				},
			};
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
				return {
					...prev,
					[threadId]: {
						...current,
						selectedAgentId:
							agentId === null ? null : normalizeSelectedAgentId(agentId, current.agentsById),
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
