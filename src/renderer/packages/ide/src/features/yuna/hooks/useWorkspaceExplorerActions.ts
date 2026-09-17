import { useMemo, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { newSegmentId, type ComposerSegment } from '../utils/composerSegments';
import { tabIdFromPath, type EditorTab } from '../components/editor/EditorTabBar';
import { normalizeWorkspaceRelPath } from '../utils/agentFileChangesFromGit';
import type { EditorInlineDiffState } from './useEditorTabs';
import type { TFunction } from '../i18n';
import type { TurnTokenUsage } from '../types/ipcTypes';
import type { ParsedPlan } from '../utils/planParser';
import type { ShellLayoutMode } from '../components/shell/shellLayoutStorage';
import type { WorkspaceExplorerActions } from '../components/sidebar/WorkspaceExplorer';
import type { AgentConversationFileOpenOptions } from '../hooks/useFileOperations';
import { MAIN_ROOT_KEY, type YunaFolder } from '../utils/workspaceFolders';

export type UseWorkspaceExplorerActionsParams = {
	shell: NonNullable<Window['yunaShell']> | undefined;
	workspace: string | null;
	t: TFunction;
	flashComposerAttachErr: (msg: string) => void;
	/** 多根 folder 列表（参考根终端 cwd 解析为该根下绝对路径用） */
	folders?: YunaFolder[];

	// editor tabs
	openFileInTab: (
		rel: string,
		revealLine?: number,
		revealEndLine?: number,
		options?: { background?: boolean } & AgentConversationFileOpenOptions
	) => Promise<void> | void;
	setOpenTabs: Dispatch<SetStateAction<EditorTab[]>>;
	activeTabId: string | null;
	setActiveTabId: (id: string | null) => void;
	filePath: string;
	setFilePath: (path: string) => void;
	setEditorValue: Dispatch<SetStateAction<string>>;
	// 内联 diff 按路径键控的状态更新（目录重命名时同步其下子文件条目）
	setEditorInlineDiffByPath: Dispatch<SetStateAction<Record<string, EditorInlineDiffState>>>;

	// terminal
	/** 打开集成终端：cwdRel 为主根相对路径；rootKey 提供时解析为该参考根下绝对路径（主进程对绝对路径直通） */
	appendEditorTerminal: (init?: { cwdRel?: string }) => Promise<void> | void;
	setEditorTerminalVisible: (visible: boolean) => void;

	// layout
	setLayoutMode: Dispatch<SetStateAction<ShellLayoutMode>>;

	// composer
	setComposerSegments: Dispatch<SetStateAction<ComposerSegment[]>>;
	composerRichBottomRef: RefObject<HTMLDivElement | null>;
	composerRichHeroRef: RefObject<HTMLDivElement | null>;

	// thread + streaming reset (addToNewChat)
	refreshThreads: () => void | Promise<unknown>;
	loadMessages: (id: string) => Promise<unknown>;
	setCurrentId: Dispatch<SetStateAction<string | null>>;
	setLastTurnUsage: Dispatch<SetStateAction<TurnTokenUsage | null>>;
	setAwaitingReply: Dispatch<SetStateAction<boolean>>;
	setStreamingThreadId: Dispatch<SetStateAction<string | null>>;
	setStreaming: Dispatch<SetStateAction<string>>;
	setStreamingThinking: Dispatch<SetStateAction<string>>;
	clearStreamingToolPreviewNow: () => void;
	resetLiveAgentBlocks: () => void;
	streamStartedAtRef: { current: number | null };
	firstTokenAtRef: { current: number | null };
	setParsedPlan: Dispatch<SetStateAction<ParsedPlan | null>>;
	setPlanFilePath: Dispatch<SetStateAction<string | null>>;
	setPlanFileRelPath: Dispatch<SetStateAction<string | null>>;
	setInlineResendSegments: Dispatch<SetStateAction<ComposerSegment[]>>;
	setResendFromUserIndex: Dispatch<SetStateAction<number | null>>;

	// git
	refreshGit: () => void | Promise<unknown>;
};

/**
 * `WorkspaceExplorer` 的右键 / 双击动作集合（openInBrowser / 复制路径 / rename / delete / addToChat 等）。
 *
 * 仅当 shell + workspace 都存在时返回非空对象，否则返回 null。
 */
export function useWorkspaceExplorerActions(
	params: UseWorkspaceExplorerActionsParams
): WorkspaceExplorerActions | null {
	const {
		shell,
		workspace,
		t,
		flashComposerAttachErr,
		folders = [],
		openFileInTab,
		setOpenTabs,
		activeTabId,
		setActiveTabId,
		filePath,
		setFilePath,
		setEditorValue,
		setEditorInlineDiffByPath,
		appendEditorTerminal,
		setEditorTerminalVisible,
		setLayoutMode,
		setComposerSegments,
		composerRichBottomRef,
		composerRichHeroRef,
		refreshThreads,
		loadMessages,
		setCurrentId,
		setLastTurnUsage,
		setAwaitingReply,
		setStreamingThreadId,
		setStreaming,
		setStreamingThinking,
		clearStreamingToolPreviewNow,
		resetLiveAgentBlocks,
		streamStartedAtRef,
		firstTokenAtRef,
		setParsedPlan,
		setPlanFilePath,
		setPlanFileRelPath,
		setInlineResendSegments,
		setResendFromUserIndex,
		refreshGit,
	} = params;

	return useMemo((): WorkspaceExplorerActions | null => {
		if (!shell || !workspace) {
			return null;
		}
		const joinAbs = (rel: string) => {
			const root = workspace.replace(/\\/g, '/').replace(/\/$/, '');
			const sub = rel.replace(/\\/g, '/').replace(/^\//, '');
			return `${root}/${sub}`;
		};
		/** 将终端 cwd 解析为参考根下绝对路径（rootKey 缺省/主根返回 null，走主根相对路径语义） */
		const joinAbsForRoot = (cwdRel: string, rootKey?: string): string | null => {
			const key = (rootKey ?? '').trim();
			if (!key || key === MAIN_ROOT_KEY) {
				return null;
			}
			const folder = folders.find((f) => f.rootKey === key);
			if (!folder) {
				return null;
			}
			const root = folder.absPath.replace(/\\/g, '/').replace(/\/$/, '');
			const sub = cwdRel.replace(/\\/g, '/').replace(/^\//, '');
			return sub ? `${root}/${sub}` : root;
		};
		const normPath = (p: string) => p.replace(/\\/g, '/');
		return {
			openToSide: (rel) => void openFileInTab(rel, undefined, undefined, { background: true }),
			openInBrowser: async (rel) => {
				const r = (await shell.invoke('shell:openInBrowser', rel)) as { ok?: boolean; error?: string };
				if (!r?.ok) {
					flashComposerAttachErr(r?.error ?? t('explorer.errOpenBrowser'));
				}
			},
			openWithDefault: async (rel) => {
				const r = (await shell.invoke('shell:openDefault', rel)) as { ok?: boolean; error?: string };
				if (!r?.ok) {
					flashComposerAttachErr(r?.error ?? t('explorer.errOpenDefault'));
				}
			},
			revealInOs: async (rel) => {
				const r = (await shell.invoke('shell:revealInFolder', rel)) as { ok?: boolean; error?: string };
				if (!r?.ok) {
					flashComposerAttachErr(r?.error ?? t('explorer.errReveal'));
				}
			},
			openInTerminal: async (cwdRel, rootKey) => {
				setLayoutMode('editor');
				setEditorTerminalVisible(true);
				// info 参考根：cwd 解析为该根下绝对路径（主进程 resolveTerminalCwd 对绝对路径直通）
				const refCwd = joinAbsForRoot(cwdRel, rootKey);
				const effectiveCwd = refCwd ?? cwdRel;
				await appendEditorTerminal(effectiveCwd !== '' ? { cwdRel: effectiveCwd } : undefined);
			},
			copyAbsolutePath: async (rel) => {
				const r = (await shell.invoke('clipboard:writeText', joinAbs(rel))) as { ok?: boolean; error?: string };
				if (!r?.ok) {
					flashComposerAttachErr(r?.error ?? t('explorer.errClipboard'));
				}
			},
			copyRelativePath: async (rel) => {
				const r = (await shell.invoke('clipboard:writeText', rel.replace(/\\/g, '/'))) as {
					ok?: boolean;
					error?: string;
				};
				if (!r?.ok) {
					flashComposerAttachErr(r?.error ?? t('explorer.errClipboard'));
				}
			},
			copyFileName: async (rel) => {
				const base = normPath(rel).split('/').pop() ?? rel;
				const r = (await shell.invoke('clipboard:writeText', base)) as { ok?: boolean; error?: string };
				if (!r?.ok) {
					flashComposerAttachErr(r?.error ?? t('explorer.errClipboard'));
				}
			},
			addToChat: (rel) => {
				// info 文件段写入共享 composer 状态：agent 布局进中央/右侧输入栏，editor 布局直接进
				// 右侧模型对话（editor-rail 渲染同一 composer，hero/bottom ref 双槽位可用）
				setComposerSegments((prev) => {
					const next = [...prev];
					const last = next[next.length - 1];
					if (last?.kind === 'text' && last.text.length > 0 && !/\s$/.test(last.text)) {
						next[next.length - 1] = { ...last, text: `${last.text} ` };
					}
					next.push({ id: newSegmentId(), kind: 'file', path: rel });
					next.push({ id: newSegmentId(), kind: 'text', text: '' });
					return next;
				});
				queueMicrotask(() => {
					if (composerRichBottomRef.current) {
						composerRichBottomRef.current.focus();
					} else {
						composerRichHeroRef.current?.focus();
					}
				});
			},
			addToNewChat: async (rel) => {
				const r = (await shell.invoke('threads:create')) as { id: string };
				await refreshThreads();
				await shell.invoke('threads:select', r.id);
				setCurrentId(r.id);
				setLastTurnUsage(null);
				setAwaitingReply(false);
				setStreamingThreadId(null);
				setStreaming('');
				setStreamingThinking('');
				clearStreamingToolPreviewNow();
				resetLiveAgentBlocks();
				streamStartedAtRef.current = null;
				firstTokenAtRef.current = null;
				setParsedPlan(null);
				setPlanFilePath(null);
				setPlanFileRelPath(null);
				await loadMessages(r.id);
				setComposerSegments([
					{ id: newSegmentId(), kind: 'file', path: rel },
					{ id: newSegmentId(), kind: 'text', text: '' },
				]);
				setInlineResendSegments([]);
				setResendFromUserIndex(null);
				// info 不切布局：新线程在当前布局激活（editor 布局右侧对话标签栏同步新线程）
				queueMicrotask(() => {
					if (composerRichBottomRef.current) {
						composerRichBottomRef.current.focus();
					} else {
						composerRichHeroRef.current?.focus();
					}
				});
			},
			rename: async (rel, isDir, nextName) => {
				// 新名称为空时忽略（未变化场景由弹窗层拦截）
				const next = nextName.trim();
				if (next === '') {
					return false;
				}
				const r = (await shell.invoke('fs:renameEntry', rel, next)) as {
					ok?: boolean;
					newRel?: string;
					error?: string;
				};
				if (!r?.ok) {
					flashComposerAttachErr(r?.error ?? t('explorer.errRename'));
					return false;
				}
				const nr = r.newRel ?? rel;
				// 归一化路径并按路径段构造旧目录前缀（含结尾分隔符），防止同前缀目录误伤
				const oldDir = normPath(rel).replace(/\/+$/, '');
				const oldDirPrefix = `${oldDir}/`;
				const newDir = normPath(nr).replace(/\/+$/, '');
				// 将被重命名条目相关路径映射到新路径：条目本身精确匹配；目录重命名时其下子路径按前缀映射
				const remapUnderRenamed = (p: string): string | null => {
					const np = normPath(p);
					if (np === oldDir) {
						return newDir;
					}
					if (isDir && np.startsWith(oldDirPrefix)) {
						return `${newDir}/${np.slice(oldDirPrefix.length)}`;
					}
					return null;
				};
				// 已打开标签：目录/文件本身及其下子文件一并更新为新路径，dirty/draft 等字段经 spread 保留
				setOpenTabs((prev) =>
					prev.map((tab) => {
						const remapped = remapUnderRenamed(tab.filePath);
						return remapped != null ? { ...tab, filePath: remapped, id: tabIdFromPath(remapped) } : tab;
					})
				);
				// 活动标签 id 由路径派生，路径更新后同步重算
				const activePathPart =
					activeTabId != null && activeTabId.startsWith('tab:') ? activeTabId.slice('tab:'.length) : null;
				const remappedActive = activePathPart != null ? remapUnderRenamed(activePathPart) : null;
				if (remappedActive != null) {
					setActiveTabId(tabIdFromPath(remappedActive));
				}
				// 当前编辑器路径同步（保存落盘依赖该状态）
				const remappedEditorPath = remapUnderRenamed(filePath.trim());
				if (remappedEditorPath != null) {
					setFilePath(remappedEditorPath);
				}
				// 内联 diff 状态按路径键控：目录重命名后同步重映射键与条目内 filePath
				setEditorInlineDiffByPath((prev) => {
					let changed = false;
					const nextMap: Record<string, EditorInlineDiffState> = {};
					for (const [key, state] of Object.entries(prev)) {
						const remapped = remapUnderRenamed(key);
						if (remapped == null) {
							nextMap[key] = state;
							continue;
						}
						changed = true;
						const newKey = normalizeWorkspaceRelPath(remapped);
						nextMap[newKey] = { ...state, filePath: newKey };
					}
					return changed ? nextMap : prev;
				});
				await refreshGit();
				return true;
			},
			delete: async (rel, isDir) => {
				const r = (await shell.invoke('fs:removeEntry', rel, isDir)) as {
					ok?: boolean;
					error?: string;
				};
				if (!r?.ok) {
					flashComposerAttachErr(r?.error ?? t('explorer.errDelete'));
					return false;
				}
				const norm = normPath(rel);
				const curActive = activeTabId;
				setOpenTabs((prev) => {
					const next = prev.filter((tab) => {
						const p = normPath(tab.filePath);
						if (isDir) {
							const pref = norm.endsWith('/') ? norm : `${norm}/`;
							return p !== norm && !p.startsWith(pref);
						}
						return p !== norm;
					});
					const activeGone = curActive != null && !next.some((tab) => tab.id === curActive);
					if (activeGone) {
						const oldIdx = prev.findIndex((tab) => tab.id === curActive);
						const pick = next[Math.min(oldIdx, Math.max(0, next.length - 1))] ?? null;
						queueMicrotask(() => {
							setActiveTabId(pick?.id ?? null);
							if (pick) {
								setFilePath(pick.filePath);
								void (async () => {
									try {
										const rr = (await shell.invoke('fs:readFile', pick.filePath)) as {
											ok?: boolean;
											content?: string;
										};
										if (rr.ok && rr.content !== undefined) {
											setEditorValue(rr.content);
										}
									} catch {
										setEditorValue('');
									}
								})();
							} else {
								setFilePath('');
								setEditorValue('');
							}
						});
					}
					return next;
				});
				await refreshGit();
				return true;
			},
		};
	}, [
		shell,
		workspace,
		t,
		folders,
		openFileInTab,
		appendEditorTerminal,
		setEditorTerminalVisible,
		setLayoutMode,
		setComposerSegments,
		flashComposerAttachErr,
		refreshThreads,
		loadMessages,
		setCurrentId,
		setLastTurnUsage,
		setAwaitingReply,
		setStreamingThreadId,
		setStreaming,
		setStreamingThinking,
		clearStreamingToolPreviewNow,
		resetLiveAgentBlocks,
		setParsedPlan,
		setPlanFilePath,
		setPlanFileRelPath,
		setInlineResendSegments,
		setResendFromUserIndex,
		activeTabId,
		setOpenTabs,
		setActiveTabId,
		setFilePath,
		setEditorValue,
		setEditorInlineDiffByPath,
		refreshGit,
		filePath,
		composerRichBottomRef,
		composerRichHeroRef,
		streamStartedAtRef,
		firstTokenAtRef,
	]);
}
