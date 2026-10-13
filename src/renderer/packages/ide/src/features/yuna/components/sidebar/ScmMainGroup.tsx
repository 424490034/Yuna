import { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { notifyScmError } from '../../hooks/useScmErrorToast';
import { ScmContextMenu, type ScmMenuItem } from './ScmContextMenu';
import { ScmTreeView } from './ScmTreeView';
import { useCommitMessageHistory, isCursorAtFirstLine, isCursorAtLastLine } from '../../hooks/useCommitMessageHistory';
import { useCommitInputDiagnostics } from '../../hooks/useCommitInputDiagnostics';
import { useGitOperationRunning } from '../../hooks/useGitCommandLog';
import type { GitPathStatusMap } from '../../explorer/types';
import type { ScmCommitOptions, ScmWriteActions } from '../../hooks/useScmWriteActions';
import type { ScmViewMode } from '../../hooks/useScmViewPrefs';
import type { ScmPathSortKey } from '../../utils/scmResourceTree';
import { resolveCommitScope } from '../../utils/scmCommitScope';
import { EditorThemeModal } from '../common/editorThemeModal.styles';

type Shell = NonNullable<Window['yunaShell']>;

type Props = {
	/** 主项目显示名（仓库行折叠头展示，与参考仓库行同级同构） */
	repoName: string;
	/** shell（提交信息历史 git:logGraph 通道用） */
	shell: Shell | undefined;
	/** 当前分支名 */
	branch: string;
	staged: string[];
	unstaged: string[];
	untracked: string[];
	conflicts: string[];
	/** 路径 → { xy, label }（行徽标真实状态源） */
	pathStatus: GitPathStatusMap;
	/** 分支列表与当前分支（组头下拉切换） */
	branchList: string[];
	branchListCurrent: string;
	onCheckoutBranch: (name: string) => void;
	actions: ScmWriteActions;
	/** 组头刷新（git 状态 + 参考根联动，由父层装配） */
	onRefresh: () => void;
	onOpenFile: (rel: string) => void;
	onOpenChange: (rel: string) => void;
	/** 打开合并编辑器（冲突文件三栏解决） */
	onOpenMergeEditor: (rel: string) => void;
	copyPath: (rel: string) => void;
	reveal: (rel: string) => void;
	/** 变更列表视图模式（树/列表，由 GitPane 视图偏好下发） */
	viewMode: ScmViewMode;
	/** 列表模式排序键 */
	sortKey: ScmPathSortKey;
};

/** 留空时按变更路径自动生成提交信息（chore: update X (and N more)） */
function buildAutoMessage(rels: readonly string[]): string {
	const cleaned = rels.map((p) => p.trim()).filter(Boolean);
	const first = cleaned[0]?.split(/[\\/]/).filter(Boolean).pop() ?? cleaned[0] ?? '';
	if (cleaned.length <= 1) {
		return `chore: update ${first}`.slice(0, 72);
	}
	return `chore: update ${first} (and ${cleaned.length - 1} more)`.slice(0, 72);
}

/**
 * SCM 主项目组：staged/unstaged/conflict 三分区 + 组头操作
 * （stage all/unstage all/pull/fetch/push/分支下拉/stash）+ 常驻提交输入框。
 * 提交画布不在此渲染（由 GitPane 底部固定 dock 承载，多仓库可切换）。
 */
export function ScmMainGroup({
	repoName,
	shell,
	branch,
	staged,
	unstaged,
	untracked,
	conflicts,
	pathStatus,
	branchList,
	branchListCurrent,
	onCheckoutBranch,
	actions,
	onRefresh,
	onOpenFile,
	onOpenChange,
	onOpenMergeEditor,
	copyPath,
	reveal,
	viewMode,
	sortKey,
}: Props) {
	const { t } = useI18n();
	// 提交信息草稿（组内常驻输入框）
	const [draft, setDraft] = useState('');
	// 组内容折叠态（仓库行点击切换；行内按钮阻断冒泡，与参考仓库行同级同构）
	const [groupOpen, setGroupOpen] = useState(true);
	// 分支下拉展开态
	const [branchOpen, setBranchOpen] = useState(false);
	// stash 列表展开态（懒加载）
	const [stashOpen, setStashOpen] = useState(false);
	const [stashItems, setStashItems] = useState<Array<{ index: number; message: string }>>([]);
	// 变更分区分组折叠态（key → 是否收起；合并更改/已暂存/更改各一个键）
	const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
	// 提交信息历史（↑/↓ 切换最近提交消息，VS Code 同款）
	const commitHistory = useCommitMessageHistory(shell, 'main');
	// 组头「⋯更多」菜单锚点（null = 收起）
	const [moreMenu, setMoreMenu] = useState<{ x: number; y: number } | null>(null);
	// 分支下拉内新建分支输入草稿
	const [newBranchDraft, setNewBranchDraft] = useState('');
	// 分支行重命名内联态（old = 原分支名）
	const [renaming, setRenaming] = useState<{ old: string; draft: string } | null>(null);
	// 分支行右键菜单（name = 目标分支）
	const [branchMenu, setBranchMenu] = useState<{ x: number; y: number; name: string } | null>(null);
	// 提交选项（修补上次提交 / 添加 signoff 署名）
	const [commitOpts, setCommitOpts] = useState<ScmCommitOptions>({});
	// 仓库是否可修补（无 HEAD 的空仓库不可修补，启动时探测一次）
	const [canAmend, setCanAmend] = useState(false);
	// 主项目操作进行中判定（按钮级 loading 数据源：主进程命令事件流）
	const isRunning = useGitOperationRunning('main');
	const isCommitting = isRunning('commit');
	const isSyncing = isRunning('sync') || isRunning('push') || isRunning('pull');
	const isRefreshing = isRunning('stage') || isRunning('unstage');

	// 提交能力探测：是否有可修补的 HEAD（决定是否展示「修补上次提交」开关）
	useEffect(() => {
		let cancelled = false;
		void (async () => {
			try {
				const r = await actions.commitOptions();
				if (!cancelled) {
					setCanAmend(r?.canAmend === true);
				}
			} catch {
				// 探测失败保持不可修补（不阻断普通提交）
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [actions]);

	// 提交信息诊断（超长行阻断，大仓库警告仅提示；留空不校验，由提交链自动生成信息）
	const diagnostics = useCommitInputDiagnostics(draft, staged.length + unstaged.length + untracked.length, t);

	// 提交范围：暂存区为空且无冲突时走 smart commit，commitCount 为本次提交实际会包含的文件数
	const commitScope = useMemo(
		() => resolveCommitScope({ staged, unstaged, untracked, conflicts, amend: commitOpts.amend === true }),
		[staged, unstaged, untracked, conflicts, commitOpts.amend]
	);

	const rowActions = useMemo(
		() => ({
			stage: (rel: string) => actions.stageFile(rel),
			unstage: (rel: string) => actions.unstage(rel),
			discard: (rel: string) => actions.discardFile(rel),
			// info 树目录行批量丢弃（挂确认后组合执行 checkout+clean）
			discardFolder: (rel: string) => actions.discardFolder(rel),
			openFile: onOpenFile,
			openChange: onOpenChange,
			openMergeEditor: onOpenMergeEditor,
			copyPath,
			reveal,
		}),
		[actions, onOpenFile, onOpenChange, onOpenMergeEditor, copyPath, reveal]
	);

	/**
	 * 提交：留空自动生成（修补时允许留空沿用原信息）；存在阻断级诊断时不提交。
	 * 暂存区为空且无冲突时走 smart commit（先全量暂存再提交）；成功后重置历史浏览态。
	 */
	const handleCommit = async () => {
		if (diagnostics.blocked) {
			return;
		}
		if (!commitOpts.amend && commitScope.commitCount === 0) {
			return;
		}
		const allChanges = [...staged, ...unstaged, ...untracked];
		const message =
			commitOpts.amend && !draft.trim() ? '' : draft.trim() || buildAutoMessage(staged.length > 0 ? staged : allChanges);
		const ok = await actions.commit(message, commitOpts, commitScope.autoStageAll);
		if (ok) {
			setDraft('');
			setCommitOpts({});
			commitHistory.reset();
		}
	};

	// AI 生成提交信息请求态（请求期禁用按钮防重复点击）
	const [aiGenerating, setAiGenerating] = useState(false);
	// 生成选项下拉锚点（null = 收起；▾ 按钮点击时以按钮位置打开）
	const [genMenuPos, setGenMenuPos] = useState<{ x: number; y: number } | null>(null);

	/**
	 * AI 生成提交信息：工作区有变更时调 gitRpc（'commit' 辅助角色模型，未配置由后端报错提示），
	 * 成功后填入草稿输入框（用户可编辑再提交，保留审阅权）；失败经统一 SCM 错误提示。
	 */
	const handleGenerateCommitMessage = useCallback(async () => {
		if (aiGenerating || !shell) {
			return;
		}
		const changeCount = staged.length + unstaged.length + untracked.length;
		if (changeCount === 0) {
			return;
		}
		setAiGenerating(true);
		try {
			const r = (await shell.invoke('git:generateCommitMessage', {
				rootKey: 'main',
			})) as { ok?: boolean; message?: string; error?: string };
			if (r?.ok && typeof r.message === 'string' && r.message.trim()) {
				setDraft(r.message.trim());
			} else if (r?.error === 'no-model-config') {
				// info 未配置 commit 辅助模型：定向提示（resolveErrorText 优先展示 message 字段）
				notifyScmError({
					error: 'commit-model-not-configured',
					message: t('scm.error.commit-model-not-configured'),
					rootKey: 'main',
				});
			} else {
				notifyScmError({
					error: r?.error ?? 'unknown',
					message: t('scm.error.generate-failed'),
					rootKey: 'main',
				});
			}
		} catch {
			notifyScmError({
				error: 'generate-failed',
				message: t('scm.error.generate-failed'),
				rootKey: 'main',
			});
		} finally {
			setAiGenerating(false);
		}
	}, [aiGenerating, shell, staged, unstaged, untracked, t]);

	/** 展开 stash 列表（懒加载） */
	const toggleStashList = useCallback(async () => {
		if (!stashOpen) {
			const r = await actions.stashList();
			setStashItems((r?.items ?? []).map((it) => ({ index: it.index, message: it.message })));
		}
		setStashOpen(!stashOpen);
	}, [stashOpen, actions]);

	/** 「⋯更多」菜单项（勾选态标记展开中的储藏列表；busy 项禁用） */
	const moreItems = useMemo(
		(): ScmMenuItem[] => [
			{ key: 'stageAll', label: t('scm.stageAll'), disabled: actions.busy, onClick: () => actions.stageAll() },
			{ key: 'unstageAll', label: t('scm.unstageAll'), disabled: actions.busy, onClick: () => actions.unstageAll() },
			{ key: 'pull', label: t('scm.pull'), disabled: actions.busy, onClick: () => actions.pull() },
			{ key: 'push', label: t('scm.push'), disabled: actions.busy, onClick: () => void actions.push() },
			{ key: 'fetch', label: t('scm.fetch'), disabled: actions.busy, onClick: () => actions.fetch() },
			{ key: 'stash', label: t('scm.stash'), disabled: actions.busy, onClick: () => void actions.stash() },
			{ key: 'stashList', label: `${t('scm.stashList')}${stashOpen ? ' ✓' : ''}`, onClick: () => void toggleStashList() },
			{ key: 'undoCommit', label: t('scm.undoCommit'), disabled: actions.busy, danger: true, onClick: () => actions.undoCommit() },
		],
		[t, stashOpen, actions, toggleStashList],
	);

	/** 分支行右键菜单项（当前分支不可删改，仅检出提示） */
	const branchMenuItems = useMemo(
		(): ScmMenuItem[] => [
			{ key: 'checkout', label: t('scm.checkout'), onClick: () => onCheckoutBranch(branchMenu?.name ?? '') },
			...(branchMenu && branchMenu.name !== branchListCurrent
				? [
						{ key: 'rename', label: t('scm.renameBranch'), onClick: () => setRenaming({ old: branchMenu.name, draft: branchMenu.name }) },
						{ key: 'delete', label: t('scm.deleteBranch'), danger: true, onClick: () => actions.deleteBranch(branchMenu.name, false) },
					]
				: []),
		],
		[t, branchMenu, branchListCurrent, onCheckoutBranch, actions],
	);

	/** 提交新建分支（回车触发；成功后收起下拉并清空草稿） */
	const submitNewBranch = useCallback(async () => {
		const name = newBranchDraft.trim();
		if (!name) {
			return;
		}
		const ok = await actions.createBranch(name);
		if (ok) {
			setNewBranchDraft('');
			setBranchOpen(false);
		}
	}, [newBranchDraft, actions]);

	/** 提交分支重命名（回车触发；成功后退出内联态） */
	const submitRename = useCallback(async () => {
		if (!renaming) {
			return;
		}
		const name = renaming.draft.trim();
		if (!name || name === renaming.old) {
			setRenaming(null);
			return;
		}
		const ok = await actions.renameBranch(renaming.old, name);
		if (ok) {
			setRenaming(null);
		}
	}, [renaming, actions]);

	/** 提交按钮禁用条件：busy、阻断级诊断，或本次提交实际不会包含任何文件 */
	const commitDisabled = actions.busy || (!commitOpts.amend && commitScope.commitCount === 0) || diagnostics.blocked;

	/** 提交按钮文案（带本次提交文件数，0 时不显示计数） */
	const commitLabel = commitScope.commitCount > 0 ? t('scm.commitWithCount', { count: commitScope.commitCount }) : t('scm.commit');

	/** 提交按钮 title：smart commit 时说明会先全量暂存，使提交范围可见 */
	const commitTitle = useMemo(() => {
		if (commitScope.commitCount === 0) {
			return t('scm.commit');
		}
		if (commitScope.autoStageAll) {
			return t('scm.commitTitleAutoStageAll', { count: commitScope.commitCount });
		}
		return t('scm.commitTitleWithCount', { count: commitScope.commitCount });
	}, [commitScope.autoStageAll, commitScope.commitCount, t]);

	/** 分区分组头（chevron + 标题 + 计数；点击折叠/展开该分区） */
	const sectionHead = (key: string, label: string, count: number) => (
		<button
			type="button"
			className="ref-scm-section-head ref-scm-section-head--toggle"
			aria-expanded={!collapsedSections[key]}
			onClick={() => setCollapsedSections((prev) => ({ ...prev, [key]: !prev[key] }))}
		>
			<span className={`ref-search-group-chev ${collapsedSections[key] ? 'is-collapsed' : ''}`}>▸</span>
			<span className="ref-scm-section-label">{label}</span>
			<span className="ref-scm-section-count">{count}</span>
		</button>
	);

	return (
		<div className="ref-scm-main-group">
			{/* 仓库行（折叠头）：▸ + 项目名 + 分支下拉 + 刷新/提交/更多；点击空白折叠组内容（与参考仓库行同级同构） */}
			<div className="ref-scm-head" onClick={() => setGroupOpen(!groupOpen)}>
				<span className={`ref-search-group-chev ${groupOpen ? '' : 'is-collapsed'}`}>▸</span>
				<span className="ref-scm-repo-name" title={repoName}>
					{repoName}
				</span>
				<button
					type="button"
					className="ref-scm-branch-btn"
					title={branch}
					onClick={(e) => {
						e.stopPropagation();
						setBranchOpen(!branchOpen);
					}}
				>
					{branchListCurrent || branch}
				</button>
				<div className="ref-scm-head-actions">
					{/* info 仓库行内联操作恒显：刷新 / 提交 / 同步（pull→push）/ 更多 */}
					<button
						type="button"
						className="ref-scm-inline-btn"
						title={t('common.refresh')}
						disabled={actions.busy}
						onClick={(e) => {
							e.stopPropagation();
							onRefresh();
						}}
					>
						{isRefreshing ? <span className="ref-scm-spin" /> : '↻'}
					</button>
					<button
						type="button"
						className="ref-scm-inline-btn"
						title={commitTitle}
						disabled={commitDisabled}
						onClick={(e) => {
							e.stopPropagation();
							void handleCommit();
						}}
					>
						{isCommitting ? <span className="ref-scm-spin" /> : '✓'}
					</button>
					<button
						type="button"
						className="ref-scm-inline-btn"
						title={t('scm.sync')}
						disabled={actions.busy}
						onClick={(e) => {
							e.stopPropagation();
							void actions.sync();
						}}
					>
						{isSyncing ? <span className="ref-scm-spin" /> : '⇅'}
					</button>
					<button
						type="button"
						className="ref-scm-inline-btn"
						title={t('scm.more')}
						onClick={(e) => {
							e.stopPropagation();
							setMoreMenu({ x: e.clientX, y: e.clientY });
						}}
					>
						⋯
					</button>
				</div>
			</div>
			{/* 「⋯更多」操作菜单 */}
			{moreMenu ? <ScmContextMenu x={moreMenu.x} y={moreMenu.y} items={moreItems} onClose={() => setMoreMenu(null)} /> : null}
			{groupOpen ? (
				<>
			{/* 分支下拉列表（行右键：检出/重命名/删除；底部新建分支输入行） */}
			{branchOpen ? (
				<div className="ref-scm-branch-list">
					{branchList.map((name) => (
						<div
							key={name}
							className="ref-scm-branch-item-row"
							onContextMenu={(e) => {
								e.preventDefault();
								e.stopPropagation();
								setBranchMenu({ x: e.clientX, y: e.clientY, name });
							}}
						>
							{renaming?.old === name ? (
								<input
									type="text"
									className="ref-scm-branch-rename"
									value={renaming.draft}
									autoFocus
									onChange={(e) => setRenaming({ old: name, draft: e.target.value })}
									onKeyDown={(e) => {
										if (e.key === 'Enter') {
											e.preventDefault();
											void submitRename();
										} else if (e.key === 'Escape') {
											setRenaming(null);
										}
									}}
									onBlur={() => setRenaming(null)}
								/>
							) : (
								<button
									type="button"
									className={`ref-scm-branch-item ${name === branchListCurrent ? 'is-current' : ''}`}
									onClick={() => {
										setBranchOpen(false);
										if (name !== branchListCurrent) {
											onCheckoutBranch(name);
										}
									}}
								>
									{name === branchListCurrent ? '✓ ' : ''}
									{name}
								</button>
							)}
						</div>
					))}
					<input
						type="text"
						className="ref-scm-branch-rename"
						value={newBranchDraft}
						placeholder={t('scm.newBranchPlaceholder')}
						onChange={(e) => setNewBranchDraft(e.target.value)}
						onKeyDown={(e) => {
							if (e.key === 'Enter') {
								e.preventDefault();
								void submitNewBranch();
							}
						}}
					/>
				</div>
			) : null}
			{/* 分支行右键菜单 */}
			{branchMenu ? <ScmContextMenu x={branchMenu.x} y={branchMenu.y} items={branchMenuItems} onClose={() => setBranchMenu(null)} /> : null}
			{/* stash 列表 */}
			{stashOpen ? (
				<div className="ref-scm-branch-list">
					{stashItems.length === 0 ? (
						<div className="ref-scm-branch-item is-empty">{t('scm.stashEmpty')}</div>
					) : (
						stashItems.map((it) => (
							<div key={it.index} className="ref-scm-branch-item">
								<span className="ref-scm-stash-msg" title={it.message}>{it.message}</span>
								<button type="button" className="ref-scm-inline-btn" title={t('scm.stashPop')} onClick={() => void actions.stashPop(it.index)}>↧</button>
								<button type="button" className="ref-scm-inline-btn ref-scm-inline-btn--danger" title={t('scm.stashDrop')} onClick={() => void actions.stashDrop(it.index, it.message)}>×</button>
							</div>
						))
					)}
				</div>
			) : null}
			{/* 常驻提交输入框（紧贴仓库行、位于变更列表上方） */}
			<div className="ref-scm-commit-box">
				{/* 提交选项行（修补上次提交 / 添加 signoff；无可修补 HEAD 时不展示修补开关） */}
				<div className="ref-scm-commit-options">
					{canAmend ? (
						<label className="ref-scm-commit-option">
							<input
								type="checkbox"
								checked={commitOpts.amend === true}
								onChange={(e) => setCommitOpts((prev) => ({ ...prev, amend: e.target.checked || undefined }))}
							/>
							<span>{t('scm.commitAmend')}</span>
						</label>
					) : null}
					<label className="ref-scm-commit-option">
						<input
							type="checkbox"
							checked={commitOpts.signoff === true}
							onChange={(e) => setCommitOpts((prev) => ({ ...prev, signoff: e.target.checked || undefined }))}
						/>
						<span>{t('scm.commitSignoff')}</span>
					</label>
				</div>
				<div className="ref-scm-commit-input-wrap">
					<textarea
						className="ref-scm-commit-input"
						value={draft}
						placeholder={t('scm.commitPlaceholder')}
						// info 行数自适应（多行历史消息完整可见，2-8 行钳制）
						rows={Math.min(8, Math.max(2, draft.split('\n').length))}
						onChange={(e) => setDraft(e.target.value)}
						onKeyDown={(e) => {
							if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
								e.preventDefault();
								void handleCommit();
							} else if (e.key === 'ArrowUp' && !e.shiftKey && isCursorAtFirstLine(e.currentTarget)) {
								// ↑ 首行：切上一条历史提交信息（VS Code 同款）
								e.preventDefault();
								void commitHistory.browse(1, draft).then((msg) => {
									if (msg !== null) {
										setDraft(msg);
									}
								});
							} else if (e.key === 'ArrowDown' && !e.shiftKey && isCursorAtLastLine(e.currentTarget)) {
								// ↓ 末行：切回更新的历史/草稿
								e.preventDefault();
								void commitHistory.browse(-1, draft).then((msg) => {
									if (msg !== null) {
										setDraft(msg);
									}
								});
							}
						}}
					/>
					{/* AI 生成提交信息（✨ 生成 | ▾ 选项）：有变更时可用；成功填入草稿可编辑 */}
					<div className="ref-scm-gen-group">
						<button
							type="button"
							className="ref-scm-inline-btn"
							disabled={aiGenerating || staged.length + unstaged.length + untracked.length === 0}
							title={t('scm.aiGenerate')}
							onClick={() => void handleGenerateCommitMessage()}
						>
							{aiGenerating ? <span className="ref-scm-spin" /> : '✨'}
						</button>
						<button
							type="button"
							className="ref-scm-inline-btn ref-scm-gen-menu-btn"
							disabled={aiGenerating || staged.length + unstaged.length + untracked.length === 0}
							title={t('scm.aiGenerateMenu')}
							onClick={(e) => {
								const rect = e.currentTarget.getBoundingClientRect();
								setGenMenuPos({ x: rect.left, y: rect.bottom + 4 });
							}}
						>
							▾
						</button>
						{genMenuPos ? (
							<ScmContextMenu
								x={genMenuPos.x}
								y={genMenuPos.y}
								items={[
									{
										key: 'auto-generate',
										label: t('scm.aiGenerateAuto'),
										onClick: () => {
											setGenMenuPos(null);
											void handleGenerateCommitMessage();
										},
									},
								]}
								onClose={() => setGenMenuPos(null)}
							/>
						) : null}
					</div>
				</div>
				<button
					type="button"
					className="ref-scm-commit-btn"
					disabled={commitDisabled}
					title={commitTitle}
					onClick={() => void handleCommit()}
				>
					{isCommitting ? <span className="ref-scm-spin" /> : null}
					{commitLabel}
				</button>
				{/* 提交信息诊断：error 阻断提交（按钮已禁用），warning 仅提示 */}
				{diagnostics.diagnostics.length > 0 ? (
					<div className="ref-scm-commit-diagnostics">
						{diagnostics.diagnostics.map((d, i) => (
							<div
								key={`${d.severity}-${i}`}
								className={`ref-scm-commit-diag ref-scm-commit-diag--${d.severity}`}
								data-testid={d.severity === 'error' ? 'commit-diag-error' : 'commit-diag-warning'}
							>
								{d.message}
							</div>
						))}
					</div>
				) : null}
			</div>
			{/* 四分区变更列表（组头点击可折叠/展开；分区内按视图偏好渲染树/列表） */}
			{conflicts.length > 0 ? (
				<>
					{sectionHead('conflict', t('scm.conflicts'), conflicts.length)}
					{!collapsedSections.conflict ? (
						<ScmTreeView paths={conflicts} pathStatus={pathStatus} section="conflict" actions={rowActions} viewMode={viewMode} sortKey={sortKey} />
					) : null}
				</>
			) : null}
			{staged.length > 0 ? (
				<>
					{sectionHead('staged', t('scm.staged'), staged.length)}
					{!collapsedSections.staged ? (
						<ScmTreeView paths={staged} pathStatus={pathStatus} section="staged" actions={rowActions} viewMode={viewMode} sortKey={sortKey} />
					) : null}
				</>
			) : null}
			{unstaged.length > 0 ? (
				<>
					{sectionHead('unstaged', t('scm.unstaged'), unstaged.length)}
					{!collapsedSections.unstaged ? (
						<ScmTreeView paths={unstaged} pathStatus={pathStatus} section="unstaged" actions={rowActions} viewMode={viewMode} sortKey={sortKey} />
					) : null}
				</>
			) : null}
			{untracked.length > 0 ? (
				<>
					{sectionHead('untracked', t('scm.untracked'), untracked.length)}
					{!collapsedSections.untracked ? (
						<ScmTreeView paths={untracked} pathStatus={pathStatus} section="untracked" actions={rowActions} viewMode={viewMode} sortKey={sortKey} />
					) : null}
				</>
			) : null}
			{staged.length === 0 && unstaged.length === 0 && untracked.length === 0 && conflicts.length === 0 ? (
				<div className="ref-scm-empty">{t('app.gitNoChanges')}</div>
			) : null}
					</>
				) : null}
			{/* 危险操作二次确认弹窗（discard/discardAll/undoCommit/stashDrop 集中拦截） */}
			<EditorThemeModal
				open={actions.pendingDanger != null}
				title={actions.pendingDanger?.title ?? ''}
				okText={t('scm.confirmOk')}
				cancelText={t('common.cancel')}
				okButtonProps={{ danger: true }}
				confirmLoading={actions.busy}
				zIndex={12000}
				destroyOnHidden
				onOk={() => void actions.confirmDanger()}
				onCancel={actions.cancelDanger}
			>
				<p>{actions.pendingDanger?.body ?? ''}</p>
			</EditorThemeModal>
		</div>
	);
}
