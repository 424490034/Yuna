import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { writePersistedAgentFileChanges } from '../utils/agentFileChangesPersist';
import { normalizeWorkspaceRelPath } from '../utils/agentFileChangesFromGit';
import { computeMergedAgentFileChanges } from '../utils/agentFileChangesCompute';
import type { ChatMessage } from '../types/threadTypes';
import type { ComposerMode } from '../components/menus/ComposerPlusMenu';
import type { AgentPendingPatch } from '../types/ipcTypes';
import type { TFunction } from '../i18n';

const EMPTY_AGENT_PENDING_PATCHES: AgentPendingPatch[] = [];

export type AgentGitPack = {
	gitStatusOk: boolean;
	gitChangedPaths: string[];
	diffPreviews: Record<string, { diff: string; isBinary: boolean; additions: number; deletions: number }>;
};

export type UseAgentPatchActionsParams = {
	shell: NonNullable<Window['yunaShell']> | undefined;
	currentId: string | null;
	currentIdRef: MutableRefObject<string | null>;
	composerMode: ComposerMode;
	t: TFunction;
	messagesRef: MutableRefObject<ChatMessage[]>;
	agentReviewPendingByThreadRef: MutableRefObject<Record<string, AgentPendingPatch[]>>;
	agentGitPackRef: MutableRefObject<AgentGitPack>;
	setAgentReviewBusy: Dispatch<SetStateAction<boolean>>;
	setAgentReviewPendingByThread: Dispatch<SetStateAction<Record<string, AgentPendingPatch[]>>>;
	setDismissedFiles: Dispatch<SetStateAction<Set<string>>>;
	setRevertedFiles: Dispatch<SetStateAction<Set<string>>>;
	setRevertedChangeKeys: Dispatch<SetStateAction<Set<string>>>;
	setFileChangesDismissed: Dispatch<SetStateAction<boolean>>;
	setRevertableSnapshotPaths: Dispatch<SetStateAction<Set<string>>>;
	setRevertNotice: Dispatch<SetStateAction<string | null>>;
	dismissedFilesRef: MutableRefObject<Set<string>>;
	revertedFilesRef: MutableRefObject<Set<string>>;
	revertedChangeKeysRef: MutableRefObject<Set<string>>;
	revertableSnapshotPathsRef: MutableRefObject<Set<string>>;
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
	onKeepAllEdits: () => Promise<void>;
	onRevertAllEdits: () => Promise<void>;
	onKeepFileEdit: (relPath: string) => Promise<void>;
	onRevertFileEdit: (relPath: string) => Promise<void>;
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
		composerMode,
		t,
		messagesRef,
		agentReviewPendingByThreadRef,
		agentGitPackRef,
		setAgentReviewBusy,
		setAgentReviewPendingByThread,
		setDismissedFiles,
		setRevertedFiles,
		setRevertedChangeKeys,
		setFileChangesDismissed,
		setRevertableSnapshotPaths,
		setRevertNotice,
		dismissedFilesRef,
		revertedFilesRef,
		revertedChangeKeysRef,
		revertableSnapshotPathsRef,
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

	const onKeepAllEdits = useCallback(async () => {
		if (!currentId) {
			return;
		}
		if (shell) {
			try {
				await shell.invoke('agent:keepLastTurn', currentId);
			} catch {
				/* ignore */
			}
		}
		// info 保留语义已消费审阅补丁：同步清空当前线程补丁列表，
		// 防审阅面板残留死补丁（全部应用会对已清理快照全部失败且无可感知反馈）
		setAgentReviewPendingByThread((prev) => {
			if (!prev[currentId]) {
				return prev;
			}
			const next = { ...prev };
			delete next[currentId];
			return next;
		});
		setDismissedFiles(new Set());
		setFileChangesDismissed(true);
		setRevertableSnapshotPaths(new Set());
		setRevertNotice(null);
		const last = [...messagesRef.current].reverse().find((m) => m.role === 'assistant');
		writePersistedAgentFileChanges(
			currentId,
			last?.content ?? '',
			true,
			new Set(),
			revertedFilesRef.current,
			revertedChangeKeysRef.current
		);
	}, [
		shell,
		currentId,
		setAgentReviewPendingByThread,
		setDismissedFiles,
		setFileChangesDismissed,
		setRevertableSnapshotPaths,
		setRevertNotice,
		messagesRef,
		revertedFilesRef,
		revertedChangeKeysRef,
	]);

	const onRevertAllEdits = useCallback(async () => {
		if (!shell || composerMode !== 'agent' || !currentId) return;
		const gp = agentGitPackRef.current;
		const revertedPaths = new Set(
			computeMergedAgentFileChanges(
				messagesRef.current,
				composerMode,
				t,
				dismissedFilesRef.current,
				{
					gitStatusOk: gp.gitStatusOk,
					gitChangedPaths: gp.gitChangedPaths,
					diffPreviews: gp.diffPreviews,
				},
				null
			).map((file) => file.path)
		);
		// 撤销前先看 main 进程承认能撤销多少个；如果数量为 0，直接告知用户而不是装作成功隐藏面板。
		const hadRevertable = revertableSnapshotPathsRef.current.size;
		let reverted = 0;
		try {
			const result = (await shell.invoke('agent:revertLastTurn', currentId)) as {
				ok?: boolean;
				reverted?: number;
			};
			reverted = result?.reverted ?? 0;
			if (reverted > 0) {
				void refreshGit();
			}
		} catch {
			/* IPC error — fall through to notice path */
		}
		// 同步刷新内存中的"可撤销集合"，因为 main 端撤销成功后会清空。
		void refreshRevertableSnapshots(currentId);
		if (reverted === 0) {
			// 后端没还原任何文件 —— 通常是因为应用重启把内存快照清掉了（磁盘也没有，比如旧版本生成）。
			// 不再隐藏面板，让用户能继续看到这些"agent 改过但已无法回滚"的文件，并显式提示。
			if (hadRevertable === 0) {
				setRevertNotice(t('agent.revert.snapshotMissing'));
			} else {
				setRevertNotice(t('agent.revert.failedAfterRestart'));
			}
			return;
		}
		// info 撤销语义已消费审阅补丁：同步清空当前线程补丁列表，防审阅面板残留死补丁
		setAgentReviewPendingByThread((prev) => {
			if (!prev[currentId]) {
				return prev;
			}
			const next = { ...prev };
			delete next[currentId];
			return next;
		});
		setRevertedFiles(revertedPaths);
		setRevertedChangeKeys(new Set());
		setDismissedFiles(new Set());
		setFileChangesDismissed(true);
		setRevertNotice(null);
		const last = [...messagesRef.current].reverse().find((m) => m.role === 'assistant');
		writePersistedAgentFileChanges(
			currentId,
			last?.content ?? '',
			true,
			new Set(),
			revertedPaths,
			new Set()
		);
	}, [
		shell,
		composerMode,
		currentId,
		refreshGit,
		refreshRevertableSnapshots,
		t,
		agentGitPackRef,
		messagesRef,
		dismissedFilesRef,
		revertableSnapshotPathsRef,
		setAgentReviewPendingByThread,
		setRevertedFiles,
		setRevertedChangeKeys,
		setDismissedFiles,
		setFileChangesDismissed,
		setRevertNotice,
	]);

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

	return {
		onApplyAgentPatchOne,
		onApplyAgentPatchesAll,
		onDiscardAgentReview,
		dismissAgentChangedFile,
		markAgentConversationChangeReverted,
		onKeepAllEdits,
		onRevertAllEdits,
		onKeepFileEdit,
		onRevertFileEdit,
		refreshRevertableSnapshots,
	};
}
