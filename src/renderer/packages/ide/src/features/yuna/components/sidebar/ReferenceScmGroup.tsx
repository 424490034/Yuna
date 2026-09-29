import { memo, useCallback, useMemo, useState } from 'react';
import { Dropdown } from 'antd';
import { useI18n } from '../../i18n';
import { useCommitMessageHistory, isCursorAtFirstLine, isCursorAtLastLine } from '../../hooks/useCommitMessageHistory';
import { useCommitInputDiagnostics } from '../../hooks/useCommitInputDiagnostics';
import { useGitOperationRunning } from '../../hooks/useGitCommandLog';
import type { ScmCommitOptions } from '../../hooks/useScmWriteActions';
import type { YunaFolder } from '../../utils/workspaceFolders';
import { ScmTreeView } from './ScmTreeView';
import type { GitPathStatusMap } from './WorkspaceExplorer';
import type { ScmViewMode } from '../../hooks/useScmViewPrefs';
import type { ScmPathSortKey } from '../../utils/scmResourceTree';
import { EditorThemeModal } from '../common/editorThemeModal.styles';

type Shell = NonNullable<Window['yunaShell']>;

/** 参考项目 SCM 写操作子集（由 useReferenceGitActions 提供，rootKey 由组件透传） */
export type ReferenceScmActions = {
	/** 暂存全部变更 */
	stageAll: (rootKey: string) => Promise<boolean>;
	/** 单文件暂存 */
	stageFile: (rootKey: string, rel: string) => Promise<boolean>;
	/** 单文件取消暂存 */
	unstage: (rootKey: string, rel: string) => Promise<boolean>;
	/** 单文件丢弃工作区更改 */
	discardFile: (rootKey: string, rel: string) => Promise<boolean>;
	/** 目录级丢弃（checkout 恢复已跟踪 + clean 清理未跟踪） */
	discardFolder: (rootKey: string, rel: string) => Promise<boolean>;
	/** 提交（includeUnstaged 时先暂存全部；options 承载 amend/signoff 等开关） */
	commit: (rootKey: string, message: string, includeUnstaged: boolean, options?: ScmCommitOptions) => Promise<boolean>;
	/** 推送（有上游直推，无上游按当前分支建立上游后推送） */
	push: (rootKey: string) => Promise<boolean>;
	/** 同步更改（pull → push，同源码管理视图 sync 语义） */
	sync: (rootKey: string) => Promise<boolean>;
	/** 拉取（要求已建立上游） */
	pull: (rootKey: string) => Promise<boolean>;
	/** 抓取全部远端 */
	fetch: (rootKey: string) => Promise<boolean>;
	/** 暂存到储藏 */
	stash: (rootKey: string) => Promise<boolean>;
	/** 本地分支列表 */
	listBranches: (rootKey: string) => Promise<{ branches: string[]; current: string } | null>;
	/** 切换分支 */
	checkoutBranch: (rootKey: string, name: string) => Promise<boolean>;
};

type Props = {
	/** 参考项目 folder（rootKey/name 透传 git 通道与展示） */
	folder: YunaFolder;
	/** shell（提交信息历史 git:logGraph 通道用） */
	shell: Shell | undefined;
	/** 该根变更相对路径列表（空列表时仅展示仓库行 + 提交框） */
	paths: string[];
	/** 该根路径状态表（rel → { xy, label }；行徽标与分区推导源） */
	pathStatus: GitPathStatusMap;
	/** 该根是否 git 仓库（undefined 表示尚未探测） */
	isRepo: boolean | undefined;
	/** 该根写操作进行中（组内全部按钮 loading/禁用） */
	busy: boolean;
	/** SCM 写操作集合 */
	actions: ReferenceScmActions;
	/** 点击变更文件行打开（编辑器 tab 携带 rootKey） */
	onOpenFile: (rel: string, rootKey: string) => void;
	/** 打开 HEAD diff（AppMainWorkspace 经 git:showFile + rootKey 实现） */
	onOpenChange: (rel: string, rootKey: string) => void;
	/** 打开合并编辑器（冲突文件三栏解决，rootKey 透传定位仓库） */
	onOpenMergeEditor: (rel: string, rootKey: string) => void;
	/** 复制文件绝对路径 */
	copyPath: (rel: string, rootKey: string) => void;
	/** 在系统文件管理器中显示 */
	reveal: (rel: string, rootKey: string) => void;
	/** 变更列表视图模式（树/列表，由 GitPane 视图偏好下发） */
	viewMode: ScmViewMode;
	/** 列表模式排序键 */
	sortKey: ScmPathSortKey;
};

/** 提交信息留空时按该根变更路径自动生成（沿用主组提交动作的自动生成语义） */
function buildRefCommitMessage(paths: readonly string[]): string {
	const cleaned = paths.map((p) => p.trim()).filter(Boolean);
	if (cleaned.length === 0) {
		return 'chore: update changes';
	}
	const first = cleaned[0]!.split(/[\\/]/).filter(Boolean).pop() ?? cleaned[0]!;
	if (cleaned.length === 1) {
		return `chore: update ${first}`.slice(0, 72);
	}
	return `chore: update ${first} and ${cleaned.length - 1} more`.slice(0, 72);
}

/**
 * porcelain XY → 行分区：`??` 为未跟踪；含 U 或双向改写（AA/DD）为冲突；
 * 第二列为 '.'（v2）或空格（v1，仅 index 变化）为已暂存；其余为未暂存。
 * 与主进程 parseGitStatusZ 的四分区规则同源，渲染层按行轻量推导。
 */
function sectionOf(xy: string): 'staged' | 'unstaged' | 'conflict' | 'untracked' {
	if (xy === '??') {
		return 'untracked';
	}
	if (xy.includes('U') || xy === 'AA' || xy === 'DD') {
		return 'conflict';
	}
	// v1 无变更列为空格、v2 为 '.'：仅 index 变化判定为已暂存
	if (xy.length === 2 && (xy[1] === '.' || xy[1] === ' ')) {
		return 'staged';
	}
	return 'unstaged';
}

/**
 * 参考项目 SCM 分组（多仓库形态）：仓库行（折叠头 + 名称 + 计数 + 行内操作）
 * + 行内提交框 + 三分区分组列表（合并更改/已暂存/更改，组头可折叠）。
 *
 * 行操作（暂存/取消/丢弃/打开变更/复制路径/在文件管理器显示）经 rootKey 透传走 gitRpc
 * 多根通道，与主项目组操作项完全等价；组内操作与主组同款 icon 语义（＋/✓/↑/⎇/⋯）。
 * 非 git 仓库根显示灰态文案且不提供写操作入口。
 */
export const ReferenceScmGroup = memo(function ReferenceScmGroup({
	folder,
	shell,
	paths,
	pathStatus,
	isRepo,
	busy,
	actions,
	onOpenFile,
	onOpenChange,
	onOpenMergeEditor,
	copyPath,
	reveal,
	viewMode,
	sortKey,
}: Props) {
	const { t } = useI18n();
	// 仓库组折叠态（仓库行点击切换；行内操作按钮阻断冒泡）
	const [groupOpen, setGroupOpen] = useState(true);
	// 变更分区分组折叠态（key → 是否收起）
	const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
	// 行内提交信息草稿（Ctrl+Enter 提交，留空自动生成）
	const [draft, setDraft] = useState('');
	// 提交信息历史（↑/↓ 切换最近提交消息，VS Code 同款）
	const commitHistory = useCommitMessageHistory(shell, folder.rootKey);
	// 待确认丢弃的目标（文件或目录；isDir 区分丢弃通道；null = 无）
	const [pendingDiscard, setPendingDiscard] = useState<{ rel: string; isDir: boolean } | null>(null);
	// 分支下拉状态（打开时懒加载分支列表）
	const [branchOpen, setBranchOpen] = useState(false);
	const [branches, setBranches] = useState<string[]>([]);
	const [currentBranch, setCurrentBranch] = useState('');
	const [branchLoading, setBranchLoading] = useState(false);
	// 提交选项（修补上次提交 / 添加 signoff 署名）
	const [commitOpts, setCommitOpts] = useState<ScmCommitOptions>({});
	// 该根操作进行中判定（按钮级 loading 数据源：主进程命令事件流）
	const isRunning = useGitOperationRunning(folder.rootKey);
	const isCommitting = isRunning('commit');
	const isSyncing = isRunning('sync') || isRunning('push') || isRunning('pull');
	// 提交信息诊断（空消息/超长行阻断，大仓库警告仅提示）
	const diagnostics = useCommitInputDiagnostics(draft, paths.length, t, commitOpts);
	// 提交按钮禁用：busy / 无变更 / 存在阻断级诊断
	const commitDisabled = busy || paths.length === 0 || diagnostics.blocked;

	// 四分区列表（与主组/主进程 parseGitStatusZ 同源推导）
	const sections = useMemo(() => {
		const conflictRels: string[] = [];
		const stagedRels: string[] = [];
		const unstagedRels: string[] = [];
		const untrackedRels: string[] = [];
		for (const rel of paths) {
			const sec = sectionOf(pathStatus[rel]?.xy ?? '?.M');
			if (sec === 'conflict') {
				conflictRels.push(rel);
			} else if (sec === 'staged') {
				stagedRels.push(rel);
			} else if (sec === 'untracked') {
				untrackedRels.push(rel);
			} else {
				unstagedRels.push(rel);
			}
		}
		return { conflictRels, stagedRels, unstagedRels, untrackedRels };
	}, [paths, pathStatus]);

	/** 行内提交：暂存区为空时先全量暂存（与主组提交流程语义一致）；成功后清空草稿并重置历史浏览态 */
	const handleCommit = useCallback(async () => {
		if (busy || paths.length === 0 || diagnostics.blocked) {
			return;
		}
		const message =
			commitOpts.amend && !draft.trim() ? '' : draft.trim() || buildRefCommitMessage(paths);
		const ok = await actions.commit(folder.rootKey, message, sections.stagedRels.length === 0, commitOpts);
		if (ok) {
			setDraft('');
			setCommitOpts({});
			commitHistory.reset();
		}
	}, [busy, paths, draft, actions, folder.rootKey, sections.stagedRels.length, commitHistory, commitOpts, diagnostics.blocked]);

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

	// 分支下拉展开时懒加载分支列表（非 git 仓库根返回空列表由菜单展示空态）
	const handleBranchOpenChange = useCallback(
		(open: boolean) => {
			setBranchOpen(open);
			if (!open) {
				return;
			}
			setBranchLoading(true);
			void actions
				.listBranches(folder.rootKey)
				.then((r) => {
					setBranches(r?.branches ?? []);
					setCurrentBranch(r?.current ?? '');
				})
				.finally(() => setBranchLoading(false));
		},
		[actions, folder.rootKey]
	);

	/** 选择分支：切分支后收起下拉（成功与否经 toast 反馈，状态由 refreshStatus 拉平） */
	const handleBranchSelect = useCallback(
		(key: string | number) => {
			setBranchOpen(false);
			void actions.checkoutBranch(folder.rootKey, String(key));
		},
		[actions, folder.rootKey]
	);

	/** 行操作装配：rootKey 固定为当前参考根（目录丢弃先挂确认，isDir 区分通道） */
	const rowActions = useMemo(
		() => ({
			stage: (rel: string) => void actions.stageFile(folder.rootKey, rel),
			unstage: (rel: string) => void actions.unstage(folder.rootKey, rel),
			discard: (rel: string) => setPendingDiscard({ rel, isDir: false }),
			discardFolder: (rel: string) => setPendingDiscard({ rel, isDir: true }),
			openFile: (rel: string) => onOpenFile(rel, folder.rootKey),
			openChange: (rel: string) => onOpenChange(rel, folder.rootKey),
			openMergeEditor: (rel: string) => onOpenMergeEditor(rel, folder.rootKey),
			copyPath: (rel: string) => copyPath(rel, folder.rootKey),
			reveal: (rel: string) => reveal(rel, folder.rootKey),
		}),
		[actions, folder.rootKey, onOpenFile, onOpenChange, onOpenMergeEditor, copyPath, reveal]
	);

	/** 丢弃确认：按目标类型走单文件/目录通道（busy 语义由 actions 内部承载），完成后关闭弹窗 */
	const confirmDiscard = useCallback(async () => {
		const target = pendingDiscard;
		if (target === null) {
			return;
		}
		try {
			if (target.isDir) {
				await actions.discardFolder(folder.rootKey, target.rel);
			} else {
				await actions.discardFile(folder.rootKey, target.rel);
			}
		} finally {
			setPendingDiscard(null);
		}
	}, [pendingDiscard, actions, folder.rootKey]);

	/** 非 git 仓库根：分组仅展示灰态文案（无写操作入口、无变更列表） */
	if (isRepo === false) {
		return (
			<div className="ref-scm-ref-group">
				<div className="ref-scm-group-head">
					<span className="ref-scm-group-name" title={folder.name}>
						{folder.name}
					</span>
					<span className="ref-scm-not-repo">{t('app.scmNotARepo')}</span>
				</div>
			</div>
		);
	}

	return (
		<div className="ref-scm-ref-group">
			{/* 仓库行（折叠头）：点击整行折叠/展开组内容，操作按钮阻断冒泡 */}
			<div className="ref-scm-repo-row" onClick={() => setGroupOpen(!groupOpen)}>
				<span className={`ref-search-group-chev ${groupOpen ? '' : 'is-collapsed'}`}>▸</span>
				<span className="ref-scm-repo-name" title={folder.name}>
					{folder.name}
				</span>
				{paths.length > 0 ? <span className="ref-scm-group-count">{paths.length}</span> : null}
				<div className="ref-scm-ref-actions">
					{/* info 仓库行内联操作恒显：分支徽章 / 全部暂存 / 提交 / 同步 / 更多 */}
					<Dropdown
						trigger={['click']}
						open={branchOpen}
						onOpenChange={handleBranchOpenChange}
						// info 挂载到父容器内，避免跨窗口遮挡（Modal getContainer 约定）
						getPopupContainer={(node) => node.parentElement ?? document.body}
						menu={{
							items:
								branchLoading || branches.length === 0
									? [{ key: '__empty__', label: branchLoading ? t('common.loading') : '—', disabled: true }]
									: branches.map((name) => ({
											key: name,
											label: name === currentBranch ? `✓ ${name}` : name,
										})),
							onClick: ({ key }) => handleBranchSelect(key),
						}}
					>
						<button
							type="button"
							className="ref-scm-inline-btn"
							title={t('app.branch')}
							disabled={busy}
							onClick={(e) => e.stopPropagation()}
						>
							⎇
						</button>
					</Dropdown>
					<button
						type="button"
						className="ref-scm-inline-btn"
						title={t('scm.stageAll')}
						disabled={busy}
						onClick={(e) => {
							e.stopPropagation();
							void actions.stageAll(folder.rootKey);
						}}
					>
						＋
					</button>
					<button
						type="button"
						className="ref-scm-inline-btn"
						title={t('scm.commit')}
						disabled={busy || paths.length === 0}
						onClick={(e) => {
							e.stopPropagation();
							void handleCommit();
						}}
					>
						✓
					</button>
					<button
						type="button"
						className="ref-scm-inline-btn"
						title={t('scm.sync')}
						disabled={busy}
						onClick={(e) => {
							e.stopPropagation();
							void actions.sync(folder.rootKey);
						}}
					>
						{isSyncing ? <span className="ref-scm-spin" /> : '⇅'}
					</button>
					{/* 同步操作收纳（⋯）：拉取/抓取/储藏，busy 期间禁用 */}
					<Dropdown
						trigger={['click']}
						// info 挂载到父容器内，避免跨窗口遮挡（Modal getContainer 约定）
						getPopupContainer={(node) => node.parentElement ?? document.body}
						menu={{
							items: [
								{ key: 'pull', label: t('scm.pull'), disabled: busy },
								{ key: 'fetch', label: t('scm.fetch'), disabled: busy },
								{ key: 'stash', label: t('scm.stash'), disabled: busy },
							],
							onClick: ({ key }) => {
								if (key === 'pull') {
									void actions.pull(folder.rootKey);
								} else if (key === 'fetch') {
									void actions.fetch(folder.rootKey);
								} else if (key === 'stash') {
									void actions.stash(folder.rootKey);
								}
							},
						}}
					>
						<button
							type="button"
							className="ref-scm-inline-btn"
							title={t('scm.more')}
							disabled={busy}
							onClick={(e) => e.stopPropagation()}
						>
							⋯
						</button>
					</Dropdown>
				</div>
			</div>
			{groupOpen ? (
				<>
					{/* 行内提交框（每仓库独立提交输入 + 提交按钮） */}
					<div className="ref-scm-commit-box">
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
						<button
							type="button"
							className="ref-scm-commit-btn"
							disabled={commitDisabled}
							onClick={() => void handleCommit()}
						>
							{isCommitting ? <span className="ref-scm-spin" /> : null}
							{t('scm.commit')}
						</button>
						{/* 提交选项（修补/署名）与信息诊断，与主组同款 */}
						<div className="ref-scm-commit-options">
							<label className="ref-scm-commit-option">
								<input
									type="checkbox"
									checked={commitOpts.amend === true}
									onChange={(e) => setCommitOpts((prev) => ({ ...prev, amend: e.target.checked || undefined }))}
								/>
								<span>{t('scm.commitAmend')}</span>
							</label>
							<label className="ref-scm-commit-option">
								<input
									type="checkbox"
									checked={commitOpts.signoff === true}
									onChange={(e) => setCommitOpts((prev) => ({ ...prev, signoff: e.target.checked || undefined }))}
								/>
								<span>{t('scm.commitSignoff')}</span>
							</label>
						</div>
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
					{/* 四分区列表（组头可折叠；分区内按视图偏好渲染树/列表；行操作与主组等价） */}
					{sections.conflictRels.length > 0 ? (
						<>
							{sectionHead('conflict', t('scm.conflicts'), sections.conflictRels.length)}
							{!collapsedSections.conflict ? (
								<ScmTreeView
									paths={sections.conflictRels}
									pathStatus={pathStatus}
									section="conflict"
									actions={rowActions}
									viewMode={viewMode}
									sortKey={sortKey}
								/>
							) : null}
						</>
					) : null}
					{sections.stagedRels.length > 0 ? (
						<>
							{sectionHead('staged', t('scm.staged'), sections.stagedRels.length)}
							{!collapsedSections.staged ? (
								<ScmTreeView
									paths={sections.stagedRels}
									pathStatus={pathStatus}
									section="staged"
									actions={rowActions}
									viewMode={viewMode}
									sortKey={sortKey}
								/>
							) : null}
						</>
					) : null}
					{sections.unstagedRels.length > 0 ? (
						<>
							{sectionHead('unstaged', t('scm.unstaged'), sections.unstagedRels.length)}
							{!collapsedSections.unstaged ? (
								<ScmTreeView
									paths={sections.unstagedRels}
									pathStatus={pathStatus}
									section="unstaged"
									actions={rowActions}
									viewMode={viewMode}
									sortKey={sortKey}
								/>
							) : null}
						</>
					) : null}
					{sections.untrackedRels.length > 0 ? (
						<>
							{sectionHead('untracked', t('scm.untracked'), sections.untrackedRels.length)}
							{!collapsedSections.untracked ? (
								<ScmTreeView
									paths={sections.untrackedRels}
									pathStatus={pathStatus}
									section="untracked"
									actions={rowActions}
									viewMode={viewMode}
									sortKey={sortKey}
								/>
							) : null}
						</>
					) : null}
				</>
			) : null}
			{/* 丢弃更改二次确认弹窗（危险操作集中拦截） */}
			<EditorThemeModal
				open={pendingDiscard != null}
				title={t('scm.discardConfirmTitle')}
				okText={t('scm.confirmOk')}
				cancelText={t('common.cancel')}
				okButtonProps={{ danger: true }}
				confirmLoading={busy}
				getContainer={false}
				zIndex={12000}
				destroyOnHidden
				onOk={() => void confirmDiscard()}
				onCancel={() => setPendingDiscard(null)}
			>
				<p>{t('scm.discardConfirmFileBody', { file: pendingDiscard?.rel ?? '' })}</p>
			</EditorThemeModal>
		</div>
	);
});
