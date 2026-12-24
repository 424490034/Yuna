import { useCallback, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { writePersistedAgentFileChanges } from '../../../../../agent-chat/src/utils/agentFileChangesPersist';
import { normalizeWorkspaceRelPath } from '../../../../../agent-chat/src/utils/agentFileChangesFromGit';
import type { ChatMessage } from '../../../../../agent-chat/src/types/threadTypes';
import type { AgentPendingPatch } from '../../../../../agent-chat/src/types/ipcTypes';
import type { TFunction } from '../../../../../agent-chat/src/i18n';

const EMPTY_AGENT_PENDING_PATCHES: AgentPendingPatch[] = [];

export type UseAgentPatchActionsParams = {
	shell: NonNullable<Window['yunaShell']> | undefined;
	currentId: string | null;
	currentIdRef: MutableRefObject<string | null>;
	t: TFunction;
	messagesRef: MutableRefObject<ChatMessage[]>;
	agentReviewPendingByThreadRef: MutableRefObject<Record<string, AgentPendingPatch[]>>;
	setAgentReviewBusy: Dispatch<SetStateAction<boolean>>;
	setAgentReviewPendingByThread: Dispatch<SetStateAction<Record<string, AgentPendingPatch[]>>>;
	setDismissedFiles: Dispatch<SetStateAction<Set<string>>>;
	setRevertedFiles: Dispatch<SetStateAction<Set<string>>>;
	setRevertedChangeKeys: Dispatch<SetStateAction<Set<string>>>;
	setRevertableSnapshotPaths: Dispatch<SetStateAction<Set<string>>>;
	setRevertNotice: Dispatch<SetStateAction<string | null>>;
	dismissedFilesRef: MutableRefObject<Set<string>>;
	revertedFilesRef: MutableRefObject<Set<string>>;
	revertedChangeKeysRef: MutableRefObject<Set<string>>;
	fileChangesDismissedRef: MutableRefObject<boolean>;
	clearAgentReviewForThread: (threadId: string) => void;
	loadMessages: (id: string) => Promise<unknown>;
	refreshGit: () => void | Promise<unknown>;
};

export type UseAgentPatchActionsResult = {
	onApplyAgentPatchOne: (id: string) => Promise<void>;
	onApplyAgentPatchesAll: () => Promise<void>;
	onDiscardAgentReview: () => void;
	dismissAgentChangedFile: (relPath: string) => void;
	markAgentConversationChangeReverted: (changeKey: string | null, relPath?: string) => void;
	onKeepFileEdit: (relPath: string) => Promise<void>;
	onRevertFileEdit: (relPath: string) => Promise<void>;
	onKeepTurnEdits: (relPaths: string[]) => Promise<number>;
	onRevertTurnEdits: (relPaths: string[]) => Promise<number>;
	turnReviewBusy: boolean;
	refreshRevertableSnapshots: (cid: string | null) => Promise<Set<string>>;
};

/**
 * Agent diff/file 审阅类操作集合：apply / dismiss / keep / revert / 标记。
 *
 * 注意：依赖 `openAgentSidebarFilePreview` 的两个 hunk 级回调（`onAcceptAgentFilePreviewHunk`,
 * `onRevertAgentFilePreviewHunk`）保留在 App.tsx 主组件中，因为它们与主组件中
 * 较晚定义的 `openAgentSidebarFilePreview` 形成循环依赖，强行外提需要 ref 转发反而更绕。
 */
export function useAgentPatchActions(params: UseAgentPatchActionsParams): UseAgentPatchActionsResult {
	const {
		shell,
		currentId,
		currentIdRef,
		t,
		messagesRef,
		agentReviewPendingByThreadRef,
		setAgentReviewBusy,
		setAgentReviewPendingByThread,
		setDismissedFiles,
		setRevertedFiles,
		setRevertedChangeKeys,
		setRevertableSnapshotPaths,
		setRevertNotice,
		dismissedFilesRef,
		revertedFilesRef,
		revertedChangeKeysRef,
		fileChangesDismissedRef,
		clearAgentReviewForThread,
		loadMessages,
		refreshGit,
	} = params;

	/** 询问 main 进程当前 thread 还剩哪些可撤销的快照路径，写回 state；用于按钮置灰。 */
	const refreshRevertableSnapshots = useCallback(
		async (cid: string | null): Promise<Set<string>> => {
			if (!shell || !cid) {
				const empty = new Set<string>();
				setRevertableSnapshotPaths(empty);
				return empty;
			}
			try {
				const r = (await shell.invoke('agent:hasSnapshots', cid)) as {
					ok?: boolean;
					hasAny?: boolean;
					paths?: string[];
				};
				const next = new Set<string>(Array.isArray(r?.paths) ? r.paths : []);
				setRevertableSnapshotPaths(next);
				return next;
			} catch {
				const empty = new Set<string>();
				setRevertableSnapshotPaths(empty);
				return empty;
			}
		},
		[shell, setRevertableSnapshotPaths]
	);

	/** 将传输失败/逐文件失败归并为用户可见提示（原先被静默吞掉，表现为「点了没反应」） */
	const applyFailureNotice = useCallback(
		(
			ar: {
				applied?: string[];
				failed?: { path: string; reason: string }[];
				error?: string;
			} | null
		) => {
			const failedRows = Array.isArray(ar?.failed) ? ar.failed : [];
			if (!ar?.error && failedRows.length === 0) {
				return false;
			}
			const detail = ar?.error
				? String(ar.error)
				: failedRows
						.slice(0, 3)
						.map((f) => `${f.path} (${f.reason})`)
						.join('；');
			setRevertNotice(t('agent.apply.failedNotice', { detail }));
			return true;
		},
		[setRevertNotice, t]
	);

	const onApplyAgentPatchOne = useCallback(
		async (id: string) => {
			const cid = currentIdRef.current;
			if (!shell || !cid) {
				return;
			}
			const list = agentReviewPendingByThreadRef.current[cid] ?? EMPTY_AGENT_PENDING_PATCHES;
			const patch = list.find((p) => p.id === id);
			if (!patch) {
				return;
			}
			setAgentReviewBusy(true);
			try {
				const ar = (await shell.invoke('agent:applyDiffChunk', {
					threadId: cid,
					chunk: patch.chunk,
				})) as { applied: string[]; failed: { path: string; reason: string }[]; error?: string };
				if (ar.applied.length > 0) {
					setAgentReviewPendingByThread((prev) => ({
						...prev,
						[cid]: (prev[cid] ?? []).filter((x) => x.id !== id),
					}));
				}
				await loadMessages(cid);
				await refreshGit();
				// info 失败显式反馈；成功时清残留提示
				if (!applyFailureNotice(ar)) {
					setRevertNotice(null);
				}
			} catch (err) {
				// info 传输异常兜底：显式提示而非静默（防「点了没反应」）
				applyFailureNotice({ error: err instanceof Error ? err.message : String(err) });
			} finally {
				setAgentReviewBusy(false);
			}
		},
		[
			shell,
			loadMessages,
			refreshGit,
			currentIdRef,
			agentReviewPendingByThreadRef,
			setAgentReviewBusy,
			setAgentReviewPendingByThread,
			applyFailureNotice,
			setRevertNotice,
		]
	);

	const onApplyAgentPatchesAll = useCallback(async () => {
		const cid = currentIdRef.current;
		if (!shell || !cid) {
			return;
		}
		const list = agentReviewPendingByThreadRef.current[cid] ?? EMPTY_AGENT_PENDING_PATCHES;
		if (list.length === 0) {
			return;
		}
		setAgentReviewBusy(true);
		try {
			const ar = (await shell.invoke('agent:applyDiffChunks', {
				threadId: cid,
				items: list.map((p) => ({ id: p.id, chunk: p.chunk })),
			})) as {
				applied: string[];
				failed: { path: string; reason: string }[];
				succeededIds: string[];
				error?: string;
			};
			const okIds = new Set(ar.succeededIds ?? []);
			setAgentReviewPendingByThread((prev) => ({
				...prev,
				[cid]: (prev[cid] ?? []).filter((p) => !okIds.has(p.id)),
			}));
			await loadMessages(cid);
			await refreshGit();
			// info 失败显式反馈（含 30s 传输超时被吞的场景）；成功时清残留提示
			if (!applyFailureNotice(ar)) {
				setRevertNotice(null);
			}
		} catch (err) {
			// info 传输异常兜底：显式提示而非静默（防「点了没反应」）
			applyFailureNotice({ error: err instanceof Error ? err.message : String(err) });
		} finally {
			setAgentReviewBusy(false);
		}
	}, [
		shell,
		loadMessages,
		refreshGit,
		currentIdRef,
		agentReviewPendingByThreadRef,
		setAgentReviewBusy,
		setAgentReviewPendingByThread,
		applyFailureNotice,
		setRevertNotice,
	]);

	const onDiscardAgentReview = useCallback(() => {
		if (currentId) {
			clearAgentReviewForThread(currentId);
		}
	}, [currentId, clearAgentReviewForThread]);

	const dismissAgentChangedFile = useCallback(
		(relPath: string) => {
			if (!currentId) {
				return;
			}
			setDismissedFiles((prev) => {
				const next = new Set(prev).add(relPath);
				const last = [...messagesRef.current].reverse().find((m) => m.role === 'assistant');
				writePersistedAgentFileChanges(
					currentId,
					last?.content ?? '',
					fileChangesDismissedRef.current,
					next,
					revertedFilesRef.current,
					revertedChangeKeysRef.current
				);
				return next;
			});
		},
		[
			currentId,
			setDismissedFiles,
			messagesRef,
			fileChangesDismissedRef,
			revertedFilesRef,
			revertedChangeKeysRef,
		]
	);

	const markAgentConversationChangeReverted = useCallback(
		(changeKey: string | null, relPath?: string) => {
			if (!currentId) {
				return;
			}
			const normalizedPath =
				typeof relPath === 'string' ? normalizeWorkspaceRelPath(relPath) : '';
			const normalizedKey = typeof changeKey === 'string' ? changeKey.trim() : '';
			const last = [...messagesRef.current].reverse().find((m) => m.role === 'assistant');
			let nextPaths = revertedFilesRef.current;
			let nextKeys = revertedChangeKeysRef.current;
			if (normalizedPath) {
				nextPaths = new Set(revertedFilesRef.current).add(normalizedPath);
				setRevertedFiles(nextPaths);
			}
			if (normalizedKey) {
				nextKeys = new Set(revertedChangeKeysRef.current).add(normalizedKey);
				setRevertedChangeKeys(nextKeys);
			}
			writePersistedAgentFileChanges(
				currentId,
				last?.content ?? '',
				fileChangesDismissedRef.current,
				dismissedFilesRef.current,
				nextPaths,
				nextKeys
			);
		},
		[
			currentId,
			setRevertedFiles,
			setRevertedChangeKeys,
			messagesRef,
			fileChangesDismissedRef,
			dismissedFilesRef,
			revertedFilesRef,
			revertedChangeKeysRef,
		]
	);

	const onKeepFileEdit = useCallback(
		async (relPath: string) => {
			if (!shell || !currentId) return;
			try {
				await shell.invoke('agent:keepFile', currentId, relPath);
			} catch {
				/* ignore */
			}
			void refreshRevertableSnapshots(currentId);
			dismissAgentChangedFile(relPath);
		},
		[dismissAgentChangedFile, refreshRevertableSnapshots, shell, currentId]
	);

	const onRevertFileEdit = useCallback(
		async (relPath: string) => {
			if (!shell || !currentId) return;
			let reverted = false;
			try {
				const result = (await shell.invoke('agent:revertFile', currentId, relPath)) as {
					ok?: boolean;
					reverted?: boolean;
				};
				reverted = !!result?.reverted;
				if (reverted) {
					void refreshGit();
				}
			} catch {
				/* fall through to notice path */
			}
			void refreshRevertableSnapshots(currentId);
			if (!reverted) {
				// 没有可用快照（应用重启或更早一轮的文件已经被 keep 掉了）。
				setRevertNotice(t('agent.revert.singleFailedAfterRestart'));
				return;
			}
			markAgentConversationChangeReverted(null, relPath);
			dismissAgentChangedFile(relPath);
		},
		[
			dismissAgentChangedFile,
			markAgentConversationChangeReverted,
			refreshRevertableSnapshots,
			setRevertNotice,
			t,
			shell,
			currentId,
			refreshGit,
		]
	);

	// 轮级批量操作执行中标记：折叠条与右侧面板的 Keep/Revert 按钮据此显示 loading，防重复提交
	const [turnReviewBusy, setTurnReviewBusy] = useState(false);

	/** 批量 dismiss 改动文件：内存一次性更新 + 持久化单次写入（逐条调用会重复写持久化） */
	const dismissAgentChangedFilesBatch = useCallback(
		(relPaths: string[]) => {
			const cid = currentIdRef.current;
			if (!cid || relPaths.length === 0) {
				return;
			}
			const next = new Set(dismissedFilesRef.current);
			for (const rel of relPaths) {
				next.add(rel);
			}
			setDismissedFiles(next);
			const last = [...messagesRef.current].reverse().find((m) => m.role === 'assistant');
			writePersistedAgentFileChanges(
				cid,
				last?.content ?? '',
				fileChangesDismissedRef.current,
				next,
				revertedFilesRef.current,
				revertedChangeKeysRef.current
			);
		},
		[
			currentIdRef,
			setDismissedFiles,
			messagesRef,
			fileChangesDismissedRef,
			dismissedFilesRef,
			revertedFilesRef,
			revertedChangeKeysRef,
		]
	);

	/**
	 * 轮级批量保留（Keep）：逐文件调用 agent:keepFile，成功后批量 dismiss。
	 * 返回成功保留的文件数，供 UI 反馈。
	 */
	const onKeepTurnEdits = useCallback(
		async (relPaths: string[]) => {
			const cid = currentIdRef.current;
			if (!shell || !cid || relPaths.length === 0) {
				return 0;
			}
			setTurnReviewBusy(true);
			try {
				let kept = 0;
				for (const rel of relPaths) {
					try {
						await shell.invoke('agent:keepFile', cid, rel);
						kept += 1;
					} catch {
						// 单文件失败不阻断批量，完成后统一由 UI 反馈成功数
					}
				}
				dismissAgentChangedFilesBatch(relPaths);
				void refreshRevertableSnapshots(cid);
				if (kept > 0) {
					setRevertNotice(null);
				}
				return kept;
			} finally {
				setTurnReviewBusy(false);
			}
		},
		[shell, currentIdRef, dismissAgentChangedFilesBatch, refreshRevertableSnapshots, setRevertNotice]
	);

	/**
	 * 轮级批量撤销（Revert）：逐文件调用 agent:revertFile，成功者统一标记 reverted + dismiss。
	 * 返回成功撤销的文件数；部分失败时提示既有快照缺失文案。
	 */
	const onRevertTurnEdits = useCallback(
		async (relPaths: string[]) => {
			const cid = currentIdRef.current;
			if (!shell || !cid || relPaths.length === 0) {
				return 0;
			}
			setTurnReviewBusy(true);
			try {
				let reverted = 0;
				const okPaths: string[] = [];
				for (const rel of relPaths) {
					try {
						const result = (await shell.invoke('agent:revertFile', cid, rel)) as {
							ok?: boolean;
							reverted?: boolean;
						};
						if (result?.reverted) {
							reverted += 1;
							okPaths.push(rel);
						}
					} catch {
						// 单文件失败不阻断批量
					}
				}
				if (reverted > 0) {
					void refreshGit();
				}
				void refreshRevertableSnapshots(cid);
				// info 一次性更新内存标记并单次持久化：
				// ref 为渲染期同步，同事件内先 set 再读 ref 会拿到旧值，逐条复用单文件版会丢 reverted 标记
				const nextDismissed = new Set(dismissedFilesRef.current);
				const nextReverted = new Set(revertedFilesRef.current);
				for (const rel of okPaths) {
					nextDismissed.add(rel);
					nextReverted.add(normalizeWorkspaceRelPath(rel));
				}
				setDismissedFiles(nextDismissed);
				setRevertedFiles(nextReverted);
				const last = [...messagesRef.current].reverse().find((m) => m.role === 'assistant');
				writePersistedAgentFileChanges(
					cid,
					last?.content ?? '',
					fileChangesDismissedRef.current,
					nextDismissed,
					nextReverted,
					revertedChangeKeysRef.current
				);
				if (reverted < relPaths.length) {
					// 部分或全部失败：多为快照在重启后丢失，提示既有文案
					setRevertNotice(t('agent.revert.singleFailedAfterRestart'));
				} else {
					setRevertNotice(null);
				}
				return reverted;
			} finally {
				setTurnReviewBusy(false);
			}
		},
		[
			shell,
			currentIdRef,
			refreshGit,
			refreshRevertableSnapshots,
			setDismissedFiles,
			setRevertedFiles,
			messagesRef,
			fileChangesDismissedRef,
			dismissedFilesRef,
			revertedFilesRef,
			revertedChangeKeysRef,
			setRevertNotice,
			t,
		]
	);

	return {
		onApplyAgentPatchOne,
		onApplyAgentPatchesAll,
		onDiscardAgentReview,
		dismissAgentChangedFile,
		markAgentConversationChangeReverted,
		onKeepFileEdit,
		onRevertFileEdit,
		onKeepTurnEdits,
		onRevertTurnEdits,
		turnReviewBusy,
		refreshRevertableSnapshots,
	};
}
