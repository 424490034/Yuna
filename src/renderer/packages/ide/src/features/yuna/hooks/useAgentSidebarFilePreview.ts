import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { buildAgentFilePreviewHunks } from '../../../../../agent-chat/src/utils/agentFilePreviewDiff';
import { countDiffAddDel } from '../../../../../agent-chat/src/utils/agentChatSegments';
import { normalizeWorkspaceRelPath, workspaceRelPathsEqual } from '../../../../../agent-chat/src/utils/agentFileChangesFromGit';
import { voidShellDebugLog } from '../../../../../agent-chat/src/utils/tabCloseDebug';
import { debugDiffHead } from '../utils/appDiffUtils';
import { readAgentFilePreviewWindow } from './agentFilePreviewWindow';
import type { ShellLayoutMode } from '../../../../../agent-chat/src/components/shell/shellLayoutStorage';
import type { AgentConversationFileOpenOptions } from '../../../../../agent-chat/src/hooks/useFileOperations';
import type {
	AgentFilePreviewKind,
	AgentFilePreviewState,
	AgentFilePreviewUnsupportedReason,
} from '../../../../../agent-chat/src/hooks/useAgentFileReview';
import type { AgentRightSidebarView } from '../../../../../agent-chat/src/hooks/agentRightSidebarView';

type DiffPreview = {
	diff: string;
	isBinary: boolean;
	additions: number;
	deletions: number;
};

export type AgentGitPack = {
	gitStatusOk: boolean;
	gitChangedPaths: string[];
	diffPreviews: Record<string, DiffPreview>;
};

export type UseAgentSidebarFilePreviewParams = {
	shell: NonNullable<Window['yunaShell']> | undefined;
	layoutMode: ShellLayoutMode;
	currentId: string | null;
	openFileInTab: (
		rel: string,
		revealLine?: number,
		revealEndLine?: number,
		options?: { background?: boolean } & AgentConversationFileOpenOptions
	) => Promise<void> | void;
	agentGitPackRef: MutableRefObject<AgentGitPack>;
	setAgentRightSidebarView: Dispatch<SetStateAction<AgentRightSidebarView>>;
	setAgentRightSidebarOpen: Dispatch<SetStateAction<boolean>>;
	setAgentFilePreview: Dispatch<SetStateAction<AgentFilePreviewState | null>>;
	agentFilePreviewRequestRef: MutableRefObject<number>;
};

export type AgentSidebarFilePreviewOpener = (
	rel: string,
	revealLine?: number,
	revealEndLine?: number,
	options?: AgentConversationFileOpenOptions
) => Promise<void>;

/**
 * 在 agent 布局右侧栏打开"文件预览 + diff"。
 *
 * 实现细节：仅显式来源产生 diff（只读不再由 git 变更状态触发）：
 *  1. 来源 diff（assistant 消息直接给出的 patch / preview）；
 *  2. agent 快照（snapshot），通过 createTwoFilesPatch 生成；
 *  3. 权威 git diff（仅当需要校验可撤销快照 sourceAllowsReviewActions 时）。
 *
 * 普通打开不再因文件有 git 变更而自动生成只读 diff。
 * 同时维护 requestId 抗竞态：每次进入 +1，最终写入前若 ref 已变则丢弃。
 */
export function useAgentSidebarFilePreview(
	params: UseAgentSidebarFilePreviewParams
): AgentSidebarFilePreviewOpener {
	const {
		shell,
		layoutMode,
		currentId,
		openFileInTab,
		agentGitPackRef,
		setAgentRightSidebarView,
		setAgentRightSidebarOpen,
		setAgentFilePreview,
		agentFilePreviewRequestRef,
	} = params;

	return useCallback(
		async (
			rel: string,
			revealLine?: number,
			revealEndLine?: number,
			options?: AgentConversationFileOpenOptions
		) => {
			if (!shell || layoutMode !== 'agent') {
				await openFileInTab(rel, revealLine, revealEndLine, options);
				return;
			}

			const { gitStatusOk, gitChangedPaths } = agentGitPackRef.current;
			const normalizedRel = normalizeWorkspaceRelPath(rel);
			const safeRevealLine =
				typeof revealLine === 'number' && Number.isFinite(revealLine) && revealLine > 0
					? Math.floor(revealLine)
					: undefined;
			const safeRevealEndLine =
				typeof revealEndLine === 'number' && Number.isFinite(revealEndLine) && revealEndLine > 0
					? Math.floor(revealEndLine)
					: undefined;
			const sourceDiff = typeof options?.diff === 'string' ? options.diff.trim() : '';
			const sourceAllowsReviewActions = options?.allowReviewActions === true;
			const useSourceReadonlyFallback = !gitStatusOk && sourceDiff.length > 0;
			const isGitChanged = gitChangedPaths.some((path) =>
				workspaceRelPathsEqual(path, normalizedRel)
			);
			voidShellDebugLog('agent-file-preview:open:start', {
				relPath: normalizedRel,
				revealLine: safeRevealLine ?? null,
				revealEndLine: safeRevealEndLine ?? null,
				sourceDiffLength: sourceDiff.length,
				sourceDiffHead: sourceDiff ? debugDiffHead(sourceDiff) : '',
				allowReviewActions: sourceAllowsReviewActions,
				useSourceReadonlyFallback,
				isGitChanged,
				layoutMode,
				currentId: currentId ?? '',
			});

			setAgentRightSidebarView('file');
			setAgentRightSidebarOpen(true);
			setAgentFilePreview((prev) => ({
				relPath: normalizedRel,
				revealLine: safeRevealLine,
				revealEndLine: safeRevealEndLine,
				loading: true,
				content: prev?.relPath === normalizedRel ? prev.content : '',
				diff: sourceAllowsReviewActions || useSourceReadonlyFallback ? sourceDiff : '',
				isBinary: false,
				previewKind: prev?.relPath === normalizedRel ? prev.previewKind : 'text',
				fileSize: prev?.relPath === normalizedRel ? prev.fileSize : undefined,
				unsupportedReason: null,
				imageUrl: undefined,
				readError: null,
				additions: 0,
				deletions: 0,
				reviewMode:
					prev?.relPath === normalizedRel && sourceAllowsReviewActions
						? prev.reviewMode
						: 'readonly',
			}));

			const requestId = ++agentFilePreviewRequestRef.current;
			// info 首窗口读取：大文件走有界字节区间，小文件/失败回退旧文本预览接口；
			// info 审阅 diff/快照需要完整文本，跳过区间首窗口避免截断影响差异比对
			const windowResult = await readAgentFilePreviewWindow({
				shell,
				relPath: normalizedRel,
				rootKey: options?.rootKey,
				preferFullText: sourceAllowsReviewActions,
			});
			const content = windowResult.content;
			let readError: string | null = windowResult.readError;
			const previewKind: AgentFilePreviewKind = windowResult.previewKind;
			const fileSize = windowResult.fileSize;
			const unsupportedReason: AgentFilePreviewUnsupportedReason | null =
				windowResult.unsupportedReason;
			const imageUrl = windowResult.imageUrl;
			// info 大文本续读元数据：首窗口截断时记录续读游标与总字节数
			const truncated = windowResult.truncated;
			const nextOffset = windowResult.nextOffset;
			const totalBytes = windowResult.totalBytes;

			let previewDiff = sourceAllowsReviewActions || useSourceReadonlyFallback ? sourceDiff : '';
			let isBinary = unsupportedReason !== null;
			let additions = 0;
			let deletions = 0;
			let reviewMode: AgentFilePreviewState['reviewMode'] = 'readonly';
			voidShellDebugLog('agent-file-preview:open:path-match', {
				relPath: normalizedRel,
				isGitChanged,
				gitChangedCount: gitChangedPaths.length,
				gitChangedHead: gitChangedPaths.slice(0, 12).join(' | '),
			});

			if (currentId && sourceAllowsReviewActions && unsupportedReason === null && !readError) {
				try {
					const snapshotResult = (await shell.invoke(
						'agent:getFileSnapshot',
						currentId,
						normalizedRel
					)) as
						| { ok: true; hasSnapshot: false }
						| { ok: true; hasSnapshot: true; previousContent: string | null }
						| { ok?: false };
					if (snapshotResult?.ok && snapshotResult.hasSnapshot) {
						const previousContent = snapshotResult.previousContent ?? '';
						const { createTwoFilesPatch } = await import('diff');
						previewDiff = createTwoFilesPatch(
							`a/${normalizedRel}`,
							`b/${normalizedRel}`,
							previousContent,
							content,
							'',
							'',
							{ context: 3 }
						).trim();
						reviewMode = 'snapshot';
						readError = null;
						voidShellDebugLog('agent-file-preview:open:snapshot', {
							relPath: normalizedRel,
							previousLength: previousContent.length,
							contentLength: content.length,
							diffLength: previewDiff.length,
							hunkCount: (await buildAgentFilePreviewHunks(previewDiff)).length,
							diffHead: debugDiffHead(previewDiff),
						});
					}
				} catch {
					/* snapshot lookup failed; fall back to git preview */
				}
			}

			let authoritativeGitPreviewLoaded = false;
			// info 仅 review 动作（可撤销快照校验）才取权威 git diff；
			// info 普通打开不再因文件有 git 变更而自动生成只读 diff（只读与变更状态解耦）
			if (gitStatusOk && unsupportedReason === null && sourceAllowsReviewActions) {
				try {
					const fullDiffResult = (await shell.invoke('git:diffPreview', {
						relPath: normalizedRel,
						full: true,
					})) as { ok: true; preview: DiffPreview } | { ok: false; error?: string };
					if (fullDiffResult.ok && fullDiffResult.preview) {
						authoritativeGitPreviewLoaded = true;
						const gitPreviewDiff = String(fullDiffResult.preview.diff ?? '');
						const gitPreviewIsBinary = fullDiffResult.preview.isBinary === true;
						const gitPreviewAdditions = fullDiffResult.preview.additions ?? 0;
						const gitPreviewDeletions = fullDiffResult.preview.deletions ?? 0;
						const gitPreviewHead = debugDiffHead(gitPreviewDiff);
						if (!sourceAllowsReviewActions || reviewMode !== 'snapshot') {
							previewDiff = gitPreviewDiff;
							isBinary = unsupportedReason !== null || gitPreviewIsBinary;
							additions = gitPreviewAdditions;
							deletions = gitPreviewDeletions;
							reviewMode = 'readonly';
						} else if (!gitPreviewDiff.trim()) {
							// Snapshot exists but git shows clean: trust git and hide stale inline diff.
							previewDiff = '';
							isBinary = unsupportedReason !== null || gitPreviewIsBinary;
							additions = gitPreviewAdditions;
							deletions = gitPreviewDeletions;
							reviewMode = 'readonly';
						}
						voidShellDebugLog('agent-file-preview:open:git-authoritative', {
							relPath: normalizedRel,
							diffLength: gitPreviewDiff.length,
							hunkCount:
								unsupportedReason !== null || gitPreviewIsBinary
									? 0
									: (await buildAgentFilePreviewHunks(gitPreviewDiff)).length,
							isBinary: gitPreviewIsBinary,
							additions: gitPreviewAdditions,
							deletions: gitPreviewDeletions,
							reviewMode,
							diffHead: gitPreviewHead,
						});
					}
				} catch {
					/* 快照校验取 diff 失败：保留来源 diff，不阻塞预览 */
				}
			}

			if (
				!authoritativeGitPreviewLoaded &&
				previewDiff &&
				!isBinary &&
				isGitChanged &&
				reviewMode === 'readonly' &&
				(await buildAgentFilePreviewHunks(previewDiff)).length === 0
			) {
				try {
					const fullDiffResult = (await shell.invoke('git:diffPreview', {
						relPath: normalizedRel,
						full: true,
					})) as { ok: true; preview: DiffPreview } | { ok: false; error?: string };
					if (fullDiffResult.ok && fullDiffResult.preview) {
						previewDiff = String(fullDiffResult.preview.diff ?? '');
						isBinary = unsupportedReason !== null || fullDiffResult.preview.isBinary === true;
						additions = fullDiffResult.preview.additions ?? additions;
						deletions = fullDiffResult.preview.deletions ?? deletions;
						voidShellDebugLog('agent-file-preview:open:git-retry-full', {
							relPath: normalizedRel,
							diffLength: previewDiff.length,
							hunkCount: isBinary ? 0 : (await buildAgentFilePreviewHunks(previewDiff)).length,
							isBinary,
							additions,
							deletions,
							diffHead: debugDiffHead(previewDiff),
						});
					}
				} catch {
					/* keep the existing preview fallback */
				}
			}

			if (previewDiff) {
				const stats = countDiffAddDel(previewDiff);
				additions = additions || stats.additions;
				deletions = deletions || stats.deletions;
				readError = null;
			}

			const previewHunks = !isBinary ? await buildAgentFilePreviewHunks(previewDiff) : [];
			if (
				currentId &&
				sourceAllowsReviewActions &&
				previewDiff &&
				!isBinary &&
				reviewMode === 'readonly' &&
				previewHunks.length > 0
			) {
				try {
					const seedResult = (await shell.invoke('agent:seedFileSnapshot', {
						threadId: currentId,
						relPath: normalizedRel,
						content,
						diff: previewDiff,
					})) as {
						ok?: boolean;
						seeded?: boolean;
						previousLength?: number;
						error?: string;
					};
					if (seedResult?.ok && seedResult.seeded) {
						reviewMode = 'snapshot';
						voidShellDebugLog('agent-file-preview:open:seeded-snapshot', {
							relPath: normalizedRel,
							contentLength: content.length,
							previousLength: seedResult.previousLength ?? 0,
							diffLength: previewDiff.length,
							hunkCount: previewHunks.length,
							diffHead: debugDiffHead(previewDiff),
						});
					}
				} catch {
					/* derived snapshot seeding failed; keep readonly preview */
				}
			}

			if (requestId !== agentFilePreviewRequestRef.current) {
				voidShellDebugLog('agent-file-preview:open:stale', {
					relPath: normalizedRel,
					requestId,
					activeRequestId: agentFilePreviewRequestRef.current,
				});
				return;
			}

			voidShellDebugLog('agent-file-preview:open:final', {
				relPath: normalizedRel,
				reviewMode,
				contentLength: content.length,
				diffLength: previewDiff.length,
				hunkCount: previewHunks.length,
				isBinary,
				additions,
				deletions,
				previewKind,
				fileSize: fileSize ?? null,
				unsupportedReason: unsupportedReason ?? '',
				readError: readError ?? '',
				diffHead: previewDiff ? debugDiffHead(previewDiff) : '',
			});

			setAgentFilePreview({
				relPath: normalizedRel,
				revealLine: safeRevealLine,
				revealEndLine: safeRevealEndLine,
				loading: false,
				content,
				diff: previewDiff,
				isBinary,
				previewKind,
				fileSize,
				unsupportedReason,
				imageUrl,
				readError,
				additions,
				deletions,
				reviewMode,
				truncated,
				nextOffset,
				totalBytes,
				rootKey: options?.rootKey,
				previewToken: requestId,
			});
		},
		[
			currentId,
			layoutMode,
			openFileInTab,
			shell,
			agentGitPackRef,
			setAgentRightSidebarView,
			setAgentRightSidebarOpen,
			setAgentFilePreview,
			agentFilePreviewRequestRef,
		]
	);
}
