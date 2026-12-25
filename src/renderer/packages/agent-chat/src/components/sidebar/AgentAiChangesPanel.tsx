import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { IconCloseSmall } from '../common/icons';
import { useAppShellChromeCore, useAppShellGitActions, useAppShellGitFiles } from '../shell/appShellContexts';
import { normalizeWorkspaceRelPathForMatch } from '../../utils/agentFileChangesFromGit';
import type { AgentTurnFileChanges } from '../../utils/agentTurnFileChanges';
import type { AgentAiChangesDiffSettings } from './AgentAiChangesDiffSection';
import { AgentAiChangesFileTree } from './AgentAiChangesFileTree';

// info 变更 diff 预览含 Monaco DiffEditor：懒加载分包与守卫并行 await，守卫只在创建编辑器前把关，
// 不串行阻塞分包传输，避免拉长 Suspense hydration 暴露窗口
const AgentAiChangesDiffSection = lazy(async () => {
	const [, m] = await Promise.all([
		import('../../../../ide/src/features/yuna/extensions/monacoServiceGraphReady').then((g) =>
			g.ensureMonacoServiceGraphReady(),
		),
		import('./AgentAiChangesDiffSection'),
	]);
	return { default: m.AgentAiChangesDiffSection };
});
import { readLocal, writeLocal } from '../../utils/localStore';

/** diff 视图设置持久化键 */
const DIFF_SETTINGS_STORAGE_KEY = 'yuna.aiChanges.diffSettings';

/** 读取持久化的 diff 视图设置（缺省：双栏 + 不忽略空白 + 不换行） */
function loadDiffSettings(): AgentAiChangesDiffSettings {
	try {
		const raw = readLocal<unknown>(DIFF_SETTINGS_STORAGE_KEY);
		if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
			const parsed = raw as Partial<AgentAiChangesDiffSettings>;
			return {
				renderSideBySide: parsed.renderSideBySide !== false,
				ignoreTrimWhitespace: parsed.ignoreTrimWhitespace === true,
				wordWrap: parsed.wordWrap === true,
			};
		}
	} catch {
		/* 损坏的持久化数据按缺省处理 */
	}
	return { renderSideBySide: true, ignoreTrimWhitespace: false, wordWrap: false };
}

export type AgentAiChangesPanelProps = {
	/** 按轮聚合列表（旧→新） */
	turns: AgentTurnFileChanges[];
	/** 激活轮 id（折叠条点击写入；空时回落最近一轮） */
	activeTurnId: string | null;
	/** 定位文件（点击折叠条文件行时写入） */
	focusPath: string | null;
	/** 定位触发序号（同一路径重复点击也要重新滚动） */
	focusNonce: number;
	/** 宿主注入的头部 tabs 节点（plan 入口 + 关闭按钮；由 AgentRightSidebar 传入避免循环依赖） */
	headerTabs?: ReactNode;
	revertableSnapshotPaths: ReadonlySet<string>;
	revertNotice: string | null;
	onDismissRevertNotice: () => void;
	/** 按轮批量操作进行中 */
	busy: boolean;
	/** 批量保留（作用于勾选文件） */
	onKeepFiles: (paths: string[]) => void;
	/** 批量撤销（作用于勾选文件） */
	onRevertFiles: (paths: string[]) => void;
};

/** 右侧栏 ai-changes 视图：左 diff 区 + 右文件树 + 工具栏（差异视图设置/折叠所有/刷新/隐藏文件树） */
export function AgentAiChangesPanel({
	turns,
	activeTurnId,
	focusPath,
	focusNonce,
	headerTabs,
	revertableSnapshotPaths,
	revertNotice,
	onDismissRevertNotice,
	busy,
	onKeepFiles,
	onRevertFiles,
}: AgentAiChangesPanelProps) {
	const { t } = useAppShellChromeCore();
	const { diffPreviews } = useAppShellGitFiles();
	const { refreshGit } = useAppShellGitActions();

	const [diffSettings, setDiffSettings] = useState<AgentAiChangesDiffSettings>(loadDiffSettings);
	const [settingsMenuOpen, setSettingsMenuOpen] = useState(false);
	const [allCollapsed, setAllCollapsed] = useState(false);
	const [collapsedOverrides, setCollapsedOverrides] = useState<Map<string, boolean>>(new Map());
	const [treeHidden, setTreeHidden] = useState(false);
	const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
	const [filterText, setFilterText] = useState('');
	const sectionRefsRef = useRef<Map<string, HTMLDivElement>>(new Map());

	/** 激活轮（点击折叠条定位；缺省回落最近一轮） */
	const activeTurn = useMemo(
		() => turns.find((turn) => turn.turnId === activeTurnId) ?? turns[turns.length - 1] ?? null,
		[turns, activeTurnId]
	);

	/** 更新并持久化 diff 视图设置 */
	const patchDiffSettings = useCallback((patch: Partial<AgentAiChangesDiffSettings>) => {
		setDiffSettings((prev) => {
			const next = { ...prev, ...patch };
			writeLocal(DIFF_SETTINGS_STORAGE_KEY, next);
			return next;
		});
	}, []);

	/** 按工作区相对路径归一匹配 diff 预览 */
	const previewDiffFor = useCallback(
		(relPath: string): string => {
			const normalized = normalizeWorkspaceRelPathForMatch(relPath);
			const direct = diffPreviews[relPath] ?? diffPreviews[normalized];
			if (direct) {
				return direct.diff ?? '';
			}
			for (const key of Object.keys(diffPreviews)) {
				if (normalizeWorkspaceRelPathForMatch(key) === normalized) {
					return diffPreviews[key]?.diff ?? '';
				}
			}
			return '';
		},
		[diffPreviews]
	);

	/** 折叠所有/展开所有（清空单段覆盖状态） */
	const toggleAllCollapsed = useCallback(() => {
		setCollapsedOverrides(new Map());
		setAllCollapsed((prev) => !prev);
	}, []);

	/** 单段折叠切换 */
	const toggleSection = useCallback((relPath: string) => {
		setCollapsedOverrides((prev) => {
			const next = new Map(prev);
			next.set(relPath, !(next.get(relPath) ?? false));
			return next;
		});
	}, []);

	/** 刷新：重拉 git 状态与 diff 预览 */
	const handleRefresh = useCallback(() => {
		void refreshGit();
	}, [refreshGit]);

	/** 勾选/取消勾选文件 */
	const togglePathSelected = useCallback((relPath: string) => {
		setSelectedPaths((prev) => {
			const next = new Set(prev);
			if (next.has(relPath)) {
				next.delete(relPath);
			} else {
				next.add(relPath);
			}
			return next;
		});
	}, []);

	/** 点击文件树行：定位左侧 diff 段 */
	const handleSelectPath = useCallback((relPath: string) => {
		// info 定位即展开该段（折叠状态下点击行需先可见）
		setCollapsedOverrides((prev) => {
			const next = new Map(prev);
			next.set(relPath, false);
			return next;
		});
		sectionRefsRef.current.get(relPath)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}, []);

	/** focusPath 变化（点击折叠条文件）时滚动定位对应段 */
	useEffect(() => {
		if (!focusPath || focusNonce === 0) {
			return;
		}
		setCollapsedOverrides((prev) => {
			const next = new Map(prev);
			next.set(focusPath, false);
			return next;
		});
		const timer = window.setTimeout(() => {
			sectionRefsRef.current.get(focusPath)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
		}, 60);
		return () => {
			window.clearTimeout(timer);
		};
	}, [focusPath, focusNonce]);

	if (!activeTurn) {
		return (
			<div className="ref-agent-review-shell">
				<div className="ref-agent-review-head">
					<div className="ref-agent-review-title-stack">
						<span className="ref-agent-review-kicker">{t('agent.changes.panelTitle')}</span>
						<span className="ref-agent-review-title">{t('agent.changes.panelTitle')}</span>
					</div>
					{headerTabs}
				</div>
				<div className="ref-right-panel-stage">
					<div className="ref-agent-plan-status-main">
						<div className="ref-agent-plan-status-title">{t('agent.changes.panelTitle')}</div>
						<p className="ref-agent-plan-status-body">{t('agent.changes.empty')}</p>
					</div>
				</div>
			</div>
		);
	}

	const hasSelection = selectedPaths.size > 0;

	return (
		<div className="ref-agent-review-shell ref-aic-shell">
			<div className="ref-agent-review-head">
				<div className="ref-agent-review-title-stack">
					<span className="ref-agent-review-kicker">{t('agent.changes.panelTitle')}</span>
					<span className="ref-agent-review-title" title={activeTurn.userPrompt}>
						{activeTurn.userPrompt || t('agent.changes.panelTitle')}
					</span>
					<span className="ref-aic-head-stats">
						{t('agent.changes.summary', { count: activeTurn.changes.length })}
						{activeTurn.additions > 0 ? <span className="ref-tcb-add"> +{activeTurn.additions}</span> : null}
						{activeTurn.deletions > 0 ? <span className="ref-tcb-del"> -{activeTurn.deletions}</span> : null}
					</span>
				</div>
				<div className="ref-aic-toolbar">
					<div className="ref-aic-toolbar-item">
						<button
							type="button"
							className="ref-aic-tool-btn"
							title={t('agent.changes.diffSettings')}
							aria-label={t('agent.changes.diffSettings')}
							onClick={() => setSettingsMenuOpen((open) => !open)}
						>
							<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
								<line x1="4" y1="7" x2="20" y2="7" />
								<circle cx="9" cy="7" r="2" fill="currentColor" stroke="none" />
								<line x1="4" y1="17" x2="20" y2="17" />
								<circle cx="15" cy="17" r="2" fill="currentColor" stroke="none" />
							</svg>
						</button>
						{settingsMenuOpen ? (
							<>
								<div className="ref-aic-settings-backdrop" onClick={() => setSettingsMenuOpen(false)} />
								<div className="ref-aic-settings-menu" role="menu">
									<button
										type="button"
										className={`ref-aic-settings-row ${diffSettings.renderSideBySide ? 'is-active' : ''}`}
										onClick={() => {
											patchDiffSettings({ renderSideBySide: true });
											setSettingsMenuOpen(false);
										}}
									>
										<span className="ref-aic-settings-check">{diffSettings.renderSideBySide ? '✓' : ''}</span>
										{t('agent.changes.viewDouble')}
									</button>
									<button
										type="button"
										className={`ref-aic-settings-row ${!diffSettings.renderSideBySide ? 'is-active' : ''}`}
										onClick={() => {
											patchDiffSettings({ renderSideBySide: false });
											setSettingsMenuOpen(false);
										}}
									>
										<span className="ref-aic-settings-check">{!diffSettings.renderSideBySide ? '✓' : ''}</span>
										{t('agent.changes.viewSingle')}
									</button>
									<div className="ref-aic-settings-sep" />
									<label className="ref-aic-settings-toggle">
										<span>{t('agent.changes.ignoreWhitespace')}</span>
										<input
											type="checkbox"
											checked={diffSettings.ignoreTrimWhitespace}
											onChange={(e) => patchDiffSettings({ ignoreTrimWhitespace: e.target.checked })}
										/>
									</label>
									<label className="ref-aic-settings-toggle">
										<span>{t('agent.changes.wordWrap')}</span>
										<input
											type="checkbox"
											checked={diffSettings.wordWrap}
											onChange={(e) => patchDiffSettings({ wordWrap: e.target.checked })}
										/>
									</label>
								</div>
							</>
						) : null}
					</div>
					<button
						type="button"
						className="ref-aic-tool-btn"
						title={allCollapsed ? t('agent.changes.expandAll') : t('agent.changes.collapseAll')}
						aria-label={allCollapsed ? t('agent.changes.expandAll') : t('agent.changes.collapseAll')}
						onClick={toggleAllCollapsed}
					>
						<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
							<path d="M7 11l5-5 5 5" />
							<path d="M7 18l5-5 5 5" />
						</svg>
					</button>
					<button
						type="button"
						className="ref-aic-tool-btn"
						title={t('agent.changes.refresh')}
						aria-label={t('agent.changes.refresh')}
						onClick={handleRefresh}
					>
						<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
							<path d="M21 12a9 9 0 1 1-2.64-6.36" />
							<polyline points="21 3 21 9 15 9" />
						</svg>
					</button>
					<button
						type="button"
						className="ref-aic-tool-btn"
						title={treeHidden ? t('agent.changes.showFileTree') : t('agent.changes.hideFileTree')}
						aria-label={treeHidden ? t('agent.changes.showFileTree') : t('agent.changes.hideFileTree')}
						onClick={() => setTreeHidden((hidden) => !hidden)}
					>
						<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
							<rect x="3" y="4" width="18" height="16" rx="2" />
							<line x1="15" y1="4" x2="15" y2="20" />
						</svg>
					</button>
					</div>
					{headerTabs}
				</div>

			{revertNotice ? (
				<div className="ref-tcb-notice ref-aic-notice" role="alert">
					<span className="ref-tcb-notice-text">{revertNotice}</span>
					<button
						type="button"
						className="ref-tcb-notice-close"
						onClick={onDismissRevertNotice}
						aria-label={t('common.dismiss')}
						title={t('common.dismiss')}
					>
						<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
							<line x1="18" y1="6" x2="6" y2="18" />
							<line x1="6" y1="6" x2="18" y2="18" />
						</svg>
					</button>
				</div>
			) : null}

			<div className={`ref-aic-body ${treeHidden ? 'is-tree-hidden' : ''}`}>
				<div className="ref-aic-diff-list">
					{activeTurn.changes.map((change) => {
						const collapsed = collapsedOverrides.get(change.path) ?? allCollapsed;
						return (
							<div
								key={change.path}
								className="ref-aic-diff-section"
								ref={(el) => {
									if (el) {
										sectionRefsRef.current.set(change.path, el);
									} else {
										sectionRefsRef.current.delete(change.path);
									}
								}}
							>
								<button
									type="button"
									className="ref-aic-diff-head"
									onClick={() => toggleSection(change.path)}
									title={change.path}
								>
									<svg
										className={`ref-tcb-chevron ${collapsed ? '' : 'is-open'}`}
										width="11"
										height="11"
										viewBox="0 0 24 24"
										fill="none"
										stroke="currentColor"
										strokeWidth="2.5"
										strokeLinecap="round"
										strokeLinejoin="round"
									>
										<path d="M9 6l6 6-6 6" />
									</svg>
									<span className="ref-aic-diff-path">{change.path}</span>
									<span className="ref-aic-tree-stats">
										{change.additions > 0 ? <span className="ref-tcb-add">+{change.additions}</span> : null}
										{change.deletions > 0 ? <span className="ref-tcb-del">-{change.deletions}</span> : null}
									</span>
								</button>
								<Suspense fallback={null}>
									<AgentAiChangesDiffSection
										change={change}
										diffText={previewDiffFor(change.path)}
										collapsed={collapsed}
										diffSettings={diffSettings}
										emptyLabel={t('agent.changes.noDiff')}
									/>
								</Suspense>
							</div>
						);
					})}
				</div>
				{treeHidden ? null : (
					<AgentAiChangesFileTree
						paths={activeTurn.changes.map((change) => change.path)}
						additionsByPath={new Map(activeTurn.changes.map((change) => [change.path, change.additions]))}
						deletionsByPath={new Map(activeTurn.changes.map((change) => [change.path, change.deletions]))}
						selectedPaths={selectedPaths}
						filterText={filterText}
						onFilterTextChange={setFilterText}
						onTogglePath={togglePathSelected}
						onSelectPath={handleSelectPath}
						filterPlaceholder={t('agent.changes.filterPlaceholder')}
					/>
				)}
			</div>

			{hasSelection ? (
				<div className="ref-aic-batch-bar">
					<button
						type="button"
						className="ref-tcb-btn ref-tcb-btn--keep"
						disabled={busy}
						onClick={() => {
							onKeepFiles(Array.from(selectedPaths));
							setSelectedPaths(new Set());
						}}
					>
						{t('agent.changes.keepSelected')}
					</button>
					<button
						type="button"
						className="ref-tcb-btn ref-tcb-btn--revert"
						disabled={busy || revertableSnapshotPaths.size === 0}
						title={revertableSnapshotPaths.size === 0 ? t('agent.revert.unavailableTooltip') : undefined}
						onClick={() => {
							onRevertFiles(Array.from(selectedPaths));
							setSelectedPaths(new Set());
						}}
					>
						{t('agent.changes.revertSelected')}
					</button>
					<button type="button" className="ref-aic-batch-cancel" onClick={() => setSelectedPaths(new Set())}>
						<IconCloseSmall />
					</button>
				</div>
			) : null}
		</div>
	);
}
