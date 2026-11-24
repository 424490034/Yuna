import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { buildAgentFilePreviewHunks } from '../utils/agentFilePreviewDiff';
import { countDiffAddDel } from '../utils/agentChatSegments';
import { normalizeWorkspaceRelPath, workspaceRelPathsEqual } from '../utils/agentFileChangesFromGit';
import { voidShellDebugLog } from '../utils/tabCloseDebug';
import { debugDiffHead } from '../utils/appDiffUtils';
import type { ShellLayoutMode } from '../components/shell/shellLayoutStorage';
import type { AgentConversationFileOpenOptions } from '../hooks/useFileOperations';
import type {
	AgentFilePreviewKind,
	AgentFilePreviewState,
	AgentFilePreviewUnsupportedReason,
} from '../hooks/useAgentFileReview';
import type { AgentRightSidebarView } from '../hooks/useTeamSessionActions';

type DiffPreview = {
	diff: string;
	isBinary: boolean;
	additions: number;
	deletions: number;
};

type SafeTextPreviewReadResult =
	| {
			ok: true;
			canReadText: true;
			content: string;
			fileSize?: number;
			previewKind?: AgentFilePreviewKind;
			/** 首个预览窗口是否被截断 */
			truncated?: boolean;
			/** 首个预览窗口的结束字节偏移（续读游标） */
			bytesRead?: number;
			/** 文件总字节数 */
			totalBytes?: number;
			encoding?: string;
	  }
	| {
			ok: true;
			canReadText: false;
			content?: string;
			fileSize?: number;
			previewKind?: AgentFilePreviewKind;
			unsupportedReason?: AgentFilePreviewUnsupportedReason;
			imageUrl?: string;
			/** 文件总字节数（二进制预览同样返回） */
			totalBytes?: number;
	  }
	| {
			ok?: false;
			error?: string;
	  };

const AGENT_FILE_PREVIEW_MAX_TEXT_BYTES = 1_500_000;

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
			let content = '';
			let readError: string | null = null;
			let previewKind: AgentFilePreviewKind = 'text';
			let fileSize: number | undefined;
			let unsupportedReason: AgentFilePreviewUnsupportedReason | null = null;
			let imageUrl: string | undefined;
			// info 大文本续读元数据：首窗口截断时记录续读游标与总字节数
			let truncated = false;
			let nextOffset: number | undefined;
			let totalBytes: number | undefined;
			try {
				// info 归属根透传：参考项目/工作区外文件的预览必须按 rootKey 读取，
				// info 缺省主项目语义不变（与编辑器 tab 读取链路同源）
				const fileResult = (await shell.invoke('fs:readTextPreview', normalizedRel, {
					maxBytes: AGENT_FILE_PREVIEW_MAX_TEXT_BYTES,
					...(options?.rootKey ? { rootKey: options.rootKey } : {}),
				})) as SafeTextPreviewReadResult;
				if (fileResult.ok) {
					fileSize = fileResult.fileSize;
					totalBytes =
						typeof fileResult.totalBytes === 'number' ? fileResult.totalBytes : fileResult.fileSize;
					previewKind = fileResult.previewKind ?? previewKind;
					if (fileResult.canReadText) {
						content = fileResult.content;
						// info 仅文本预览窗口被截断时才允许按字节区间续读
						truncated = fileResult.truncated === true;
						nextOffset =
							typeof fileResult.bytesRead === 'number' ? fileResult.bytesRead : undefined;
					} else {
						unsupportedReason = fileResult.unsupportedReason ?? 'unsupported-type';
						imageUrl = typeof fileResult.imageUrl === 'string' ? fileResult.imageUrl : undefined;
					}
				} else {
					readError = fileResult.error ?? 'Unable to read file preview.';
				}
			} catch (err) {
				readError = err instanceof Error ? err.message : String(err);
			}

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
