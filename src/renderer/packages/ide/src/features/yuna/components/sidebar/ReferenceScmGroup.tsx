import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Dropdown } from 'antd';
import { getYunaRootPopupContainer } from '../../utils/yunaPopupContainer';
import { useI18n } from '../../i18n';
import { notifyScmError } from '../../hooks/useScmErrorToast';
import { useCommitMessageHistory, isCursorAtFirstLine, isCursorAtLastLine } from '../../hooks/useCommitMessageHistory';
import { useCommitInputDiagnostics } from '../../hooks/useCommitInputDiagnostics';
import { useGitOperationRunning } from '../../hooks/useGitCommandLog';
import type { ScmCommitOptions } from '../../hooks/useScmWriteActions';
import type { ReferencePendingDanger } from '../../hooks/useReferenceGitActions';
import type { YunaFolder } from '../../utils/workspaceFolders';
import { ScmTreeView } from './ScmTreeView';
import { ScmContextMenu } from './ScmContextMenu';
import type { ScmRowSelection } from './ScmChangeRow';
import { useScmSelection } from '../../hooks/useScmSelection';
import type { GitPathStatusMap } from '../../explorer/types';
import type { ScmViewMode } from '../../hooks/useScmViewPrefs';
import { useScmViewPrefs } from '../../hooks/useScmViewPrefs';
import type { ScmPathSortKey } from '../../utils/scmResourceTree';
import type { GitSyncSummary } from '../../hooks/useGitIntegration';
import { syncTooltip, type SectionAction } from './scmShared';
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
	/** 批量暂存（多选；单次 busy 内顺序执行） */
	stageFiles: (rootKey: string, rels: readonly string[]) => Promise<boolean>;
	/** 批量取消暂存（多选；单次 busy 内顺序执行） */
	unstageFiles: (rootKey: string, rels: readonly string[]) => Promise<boolean>;
	/** 单文件丢弃工作区更改 */
	discardFile: (rootKey: string, rel: string) => Promise<boolean>;
	/** 目录级丢弃（checkout 恢复已跟踪 + clean 清理未跟踪） */
	discardFolder: (rootKey: string, rel: string) => Promise<boolean>;
	/** 提交（includeUnstaged 时先暂存全部；options 承载 amend/signoff 等开关） */
	commit: (rootKey: string, message: string, includeUnstaged: boolean, options?: ScmCommitOptions) => Promise<boolean>;
	/** 取消暂存全部（git reset HEAD，与主组 unstageAll 同语义） */
	unstageAll: (rootKey: string) => Promise<boolean>;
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
	/** stash 列表（index 为 pop/drop 所需序号） */
	stashList: (rootKey: string) => Promise<{ items?: Array<{ index: number; ref: string; date: string; message: string }> } | null>;
	/** 弹出指定 stash */
	stashPop: (rootKey: string, index: number) => Promise<boolean>;
	/** 丢弃指定 stash（危险操作：先挂起确认） */
	stashDrop: (rootKey: string, index: number, label?: string) => void;
	/** 撤销上次提交（危险操作：先挂起确认；成功经 onUndone 回传提交信息供输入框回填） */
	undoCommit: (rootKey: string, onUndone?: (commitMessage: string) => void) => void;
	/** 待确认危险操作（本组弹窗按 rootKey 过滤） */
	pendingDanger: ReferencePendingDanger | null;
	/** 执行挂起的危险操作 */
	confirmDanger: () => Promise<void>;
	/** 取消挂起的危险操作 */
	cancelDanger: () => void;
	/** 本地分支列表 */
	listBranches: (rootKey: string) => Promise<{ branches: string[]; current: string } | null>;
	/** 切换分支 */
	checkoutBranch: (rootKey: string, name: string) => Promise<boolean>;
	/** 中止该根运行中的 git 命令（提交进行中「取消」） */
	abort: (rootKey: string) => Promise<boolean>;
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
	/** 聚合多文件 Diff（中键行 / 多选触发；缺省不支持） */
	onOpenMultiDiff?: (rels: readonly string[], rootKey: string) => void;
	/** 自动定位目标行（活动文件 rel；落在某分区时该分区展开并滚动到该行） */
	revealRel?: string;
	/** 与上游的领先/落后（仓库头 Sync 计数展示） */
	sync?: GitSyncSummary;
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
 * porcelain XY → 行分区（可双归属，与主进程 parseGitStatusZ 的四分区规则同源）：
 * - `??` 仅未跟踪；冲突七态（含 U / AA / DD）仅冲突；
 * - 其余按 X（index）/ Y（worktree）两位独立判定：某位为 v1 空格或 v2 '.' 即该位无变化，
 *   双位都有变化（如 `MM`/`AM`）同时进「已暂存的更改」与「更改」（与 git 真实状态一致）。
 */
function sectionsOf(xy: string): Array<'staged' | 'unstaged' | 'conflict' | 'untracked'> {
	if (xy === '??') {
		return ['untracked'];
	}
	if (xy.includes('U') || xy === 'AA' || xy === 'DD') {
		return ['conflict'];
	}
	const out: Array<'staged' | 'unstaged'> = [];
	const x = xy[0];
	const y = xy[1];
	// info v1 无变更列为空格、v2 为 '.'：按位判定（X=索引侧 / Y=工作区侧）
	if (x !== undefined && x !== ' ' && x !== '.') {
		out.push('staged');
	}
	if (y !== undefined && y !== ' ' && y !== '.') {
		out.push('unstaged');
	}
	// info 防御：异常 XY（缺失/全空）归未暂存，保证条目不丢失
	if (out.length === 0) {
		out.push('unstaged');
	}
	return out;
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
	onOpenMultiDiff,
	revealRel,
	sync,
}: Props) {
	const { t } = useI18n();
	// 组容器 ref（键盘导览取可见行 DOM 顺序 + 聚焦行元素）
	const groupRef = useRef<HTMLDivElement>(null);
	// 多选与键盘导览状态（组级；跨分区共享）
	const selection = useScmSelection();
	// 行内操作是否恒显（scm.alwaysShowActions）
	const { alwaysShowActions } = useScmViewPrefs();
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
	// 提交动作下拉位置（提交 / 修补上次提交 / 签名）
	const [commitMenuPos, setCommitMenuPos] = useState<{ x: number; y: number } | null>(null);
	// AI 生成提交信息请求态（请求期禁用按钮防重复点击）
	const [aiGenerating, setAiGenerating] = useState(false);
	// 生成选项下拉锚点（null = 收起；▾ 按钮点击时以按钮位置打开）
	const [genMenuPos, setGenMenuPos] = useState<{ x: number; y: number } | null>(null);
	// stash 列表展开态（懒加载）
	const [stashOpen, setStashOpen] = useState(false);
	// stash 列表条目（index + 消息，pop/drop 所需）
	const [stashItems, setStashItems] = useState<Array<{ index: number; message: string }>>([]);
	// 该根操作进行中判定（按钮级 loading 数据源：主进程命令事件流）
	const isRunning = useGitOperationRunning(folder.rootKey);
	const isCommitting = isRunning('commit');
	const isSyncing = isRunning('sync') || isRunning('push') || isRunning('pull');
	// 提交信息诊断（超长行阻断，大仓库警告仅提示；留空不校验，由提交链自动生成信息）
	const diagnostics = useCommitInputDiagnostics(draft, paths.length, t);
	// 提交按钮禁用：busy / 无变更 / 存在阻断级诊断
	const commitDisabled = busy || paths.length === 0 || diagnostics.blocked;

	// 四分区列表（与主组/主进程 parseGitStatusZ 同源推导；双位变更条目同时进已暂存与更改）
	const sections = useMemo(() => {
		const conflictRels: string[] = [];
		const stagedRels: string[] = [];
		const unstagedRels: string[] = [];
		const untrackedRels: string[] = [];
		for (const rel of paths) {
			// info pathStatus 缺失时按未暂存显示（' M' 工作区修改），避免错归已暂存
			const secs = sectionsOf(pathStatus[rel]?.xy ?? ' M');
			for (const sec of secs) {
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
		}
		return { conflictRels, stagedRels, unstagedRels, untrackedRels };
	}, [paths, pathStatus]);

	// info 「更改」分区 = 未暂存 ∪ 未跟踪（取消独立「未跟踪更改」分区）
	const changesRels = useMemo(() => [...sections.unstagedRels, ...sections.untrackedRels], [sections]);

	/** 行内提交：暂存区为空时先全量暂存（与主组提交流程语义一致）；成功后清空草稿并重置历史浏览态 */
	const handleCommit = useCallback(
		async (options?: ScmCommitOptions) => {
			if (busy || paths.length === 0 || diagnostics.blocked) {
				return;
			}
			const amend = options?.amend === true;
			const message = amend && !draft.trim() ? '' : draft.trim() || buildRefCommitMessage(paths);
			// info 修补只提交暂存区（不触发全量暂存）；普通提交暂存区为空时先全量暂存
			const includeUnstaged = !amend && sections.stagedRels.length === 0;
			const ok = await actions.commit(folder.rootKey, message, includeUnstaged, options);
			if (ok) {
				setDraft('');
				commitHistory.reset();
			}
		},
		[busy, paths, draft, actions, folder.rootKey, sections.stagedRels.length, commitHistory, diagnostics.blocked]
	);

	/**
	 * AI 生成提交信息：该根有变更时调 gitRpc（'commit' 辅助角色模型，未配置由后端报错提示），
	 * 成功后填入草稿输入框（用户可编辑再提交，保留审阅权）；失败经统一 SCM 错误提示。
	 */
	const handleGenerateCommitMessage = useCallback(async () => {
		if (aiGenerating || !shell) {
			return;
		}
		if (paths.length === 0) {
			return;
		}
		setAiGenerating(true);
		try {
			const r = (await shell.invoke('git:generateCommitMessage', {
				rootKey: folder.rootKey,
			})) as { ok?: boolean; message?: string; error?: string };
			if (r?.ok && typeof r.message === 'string' && r.message.trim()) {
				setDraft(r.message.trim());
			} else if (r?.error === 'no-model-config') {
				// info 未配置 commit 辅助模型：定向提示（resolveErrorText 优先展示 message 字段）
				notifyScmError({
					error: 'commit-model-not-configured',
					message: t('scm.error.commit-model-not-configured'),
					rootKey: folder.rootKey,
				});
			} else {
				notifyScmError({
					error: r?.error ?? 'unknown',
					message: t('scm.error.generate-failed'),
					rootKey: folder.rootKey,
				});
			}
		} catch {
			notifyScmError({
				error: 'generate-failed',
				message: t('scm.error.generate-failed'),
				rootKey: folder.rootKey,
			});
		} finally {
			setAiGenerating(false);
		}
	}, [aiGenerating, shell, paths.length, folder.rootKey, t]);

	/** 展开 stash 列表（懒加载，与主组同款语义） */
	const toggleStashList = useCallback(async () => {
		if (!stashOpen) {
			const r = await actions.stashList(folder.rootKey);
			setStashItems((r?.items ?? []).map((it) => ({ index: it.index, message: it.message })));
		}
		setStashOpen(!stashOpen);
	}, [stashOpen, actions, folder.rootKey]);

	/** 分区头行内操作组（对应源码管理视图分组操作；rootKey 透传多根 git 通道） */
	const sectionActions = useMemo(
		(): Record<string, SectionAction[]> => ({
			conflict: [
				{
					key: 'stageConflicts',
					label: t('scm.stageAllConflicts'),
					icon: '+',
					disabled: busy || sections.conflictRels.length === 0,
					onClick: () => {
						void actions.stageFiles(folder.rootKey, sections.conflictRels);
					},
				},
			],
			staged: [
				{
					key: 'unstageAll',
					label: t('scm.unstageAll'),
					icon: '−',
					disabled: busy || sections.stagedRels.length === 0,
					onClick: () => {
						void actions.unstageFiles(folder.rootKey, sections.stagedRels);
					},
				},
			],
			unstaged: [
				{
					key: 'stageAll',
					label: t('scm.stageAll'),
					icon: '+',
					disabled: busy,
					onClick: () => {
						void actions.stageAll(folder.rootKey);
					},
				},
			],
			untracked: [
				{
					key: 'stageUntracked',
					label: t('scm.stageAllUntracked'),
					icon: '+',
					disabled: busy || sections.untrackedRels.length === 0,
					onClick: () => {
						void actions.stageFiles(folder.rootKey, sections.untrackedRels);
					},
				},
			],
		}),
		[t, busy, actions, folder.rootKey, sections]
	);

	/** 分区分组头（chevron + 标题 + 计数 + 行内操作；点击折叠/展开该分区） */
	const sectionHead = (key: string, label: string, count: number, actions2?: SectionAction[]) => (
		<div className="ref-scm-section-head">
			<button
				type="button"
				className="ref-scm-section-head--toggle"
				aria-expanded={!collapsedSections[key]}
				onClick={() => setCollapsedSections((prev) => ({ ...prev, [key]: !prev[key] }))}
			>
				<span className={`ref-search-group-chev ${collapsedSections[key] ? 'is-collapsed' : ''}`}>▸</span>
				<span className="ref-scm-section-label">{label}</span>
				<span className="ref-scm-section-count">{count}</span>
			</button>
			{/* info 分区级操作按钮组（悬停显示；恒显语义由 scm.alwaysShowActions 控制） */}
			{actions2 && actions2.length > 0 ? (
				<div className="ref-scm-section-actions">
					{actions2.map((action) => (
						<button
							key={action.key}
							type="button"
							className="ref-scm-inline-btn"
							title={action.label}
							disabled={action.disabled}
							onClick={action.onClick}
						>
							{action.icon}
						</button>
					))}
				</div>
			) : null}
		</div>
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

	// 行选中上下文（多选/键盘导览；中键触发聚合多文件 Diff）
	const rowSelection = useMemo<ScmRowSelection>(
		() => ({
			isSelected: selection.isSelected,
			isFocused: (rel: string) => selection.focusRel === rel,
			onRowClick: (rel: string, e) => selection.onRowClick(rel, e, groupRef.current),
			selectedCount: selection.selectedRels.size,
			// info 批量暂存/取消暂存：按触发行分区裁剪选区，单次批量写（rootKey 透传多根通道）
			// info 「更改」= 未暂存 ∪ 未跟踪（VS Code 分组语义），批量暂存池随之合并
			onStageSelected: (section) => {
				const pool =
					section === 'staged'
						? sections.stagedRels
						: section === 'unstaged'
							? [...sections.unstagedRels, ...sections.untrackedRels]
							: section === 'untracked'
								? sections.untrackedRels
								: sections.conflictRels;
				const rels = Array.from(selection.selectedRels).filter((rel) => pool.includes(rel));
				if (rels.length > 0) {
					void actions.stageFiles(folder.rootKey, rels);
				}
			},
			onUnstageSelected: (section) => {
				const pool = section === 'staged' ? sections.stagedRels : section === 'unstaged' ? sections.unstagedRels : section === 'untracked' ? sections.untrackedRels : sections.conflictRels;
				const rels = Array.from(selection.selectedRels).filter((rel) => pool.includes(rel));
				if (rels.length > 0) {
					void actions.unstageFiles(folder.rootKey, rels);
				}
			},
			onOpenMultiDiff: onOpenMultiDiff
				? (rel: string) => {
						const rels =
							selection.selectedRels.size > 1 && selection.selectedRels.has(rel)
								? Array.from(selection.selectedRels)
								: [rel];
						onOpenMultiDiff(rels, folder.rootKey);
					}
				: undefined,
		}),
		[selection, onOpenMultiDiff, folder.rootKey, actions, sections]
	);

	/** 自动定位：活动文件 rel 落在某分区时返回该 rel（否则 undefined） */
	const revealIn = (rels: readonly string[]): string | undefined => (revealRel && rels.includes(revealRel) ? revealRel : undefined);

	// info 变更集变化后清理失效选中（已暂存/丢弃/移出的 rel 不再计入选区与批量载荷）
	const pruneSelection = selection.prune;
	useEffect(() => {
		pruneSelection(new Set<string>([...sections.conflictRels, ...sections.stagedRels, ...sections.unstagedRels, ...sections.untrackedRels]));
	}, [pruneSelection, sections]);

	// info 自动定位：目标行所在分区若被折叠则展开（未跟踪并入「更改」组，映射 unstaged 折叠键）
	useEffect(() => {
		if (!revealRel) {
			return;
		}
		const key = sections.conflictRels.includes(revealRel)
			? 'conflict'
			: sections.stagedRels.includes(revealRel)
				? 'staged'
				: sections.unstagedRels.includes(revealRel) || sections.untrackedRels.includes(revealRel)
					? 'unstaged'
					: null;
		if (key) {
			setCollapsedSections((prev) => (prev[key] ? { ...prev, [key]: false } : prev));
		}
	}, [revealRel, sections]);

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
		<div
			className={`ref-scm-ref-group ${alwaysShowActions ? 'ref-scm-show-actions' : ''}`}
			ref={groupRef}
			// info 键盘导览：↑↓ 移动焦点 / Escape 清空（输入控件内由 hook 自行忽略）
			onKeyDown={(e) => {
				if (selection.onKeyDown(e, groupRef.current)) {
					e.preventDefault();
				}
			}}
		>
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
						// info 挂载到窗口根容器：防跨窗口遮挡，且不被仓库行 overflow 裁剪（Modal getContainer 同约定）
						getPopupContainer={getYunaRootPopupContainer}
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
						title={isCommitting ? t('scm.cancelCommit') : t('scm.commit')}
						disabled={!isCommitting && (busy || paths.length === 0)}
						onClick={(e) => {
							e.stopPropagation();
							if (isCommitting) {
								void actions.abort(folder.rootKey);
							} else {
								void handleCommit();
							}
						}}
					>
						{isCommitting ? '✕' : '✓'}
					</button>
					{/* info 领先/落后计数（↓=待拉取 incoming，↑=待推送 outgoing） */}
					{sync && sync.hasUpstream && (sync.ahead > 0 || sync.behind > 0) ? (
						<span className="ref-scm-sync-count" aria-label={syncTooltip(t, sync, t('scm.sync'))}>
							{sync.behind > 0 ? <span className="ref-scm-sync-count__behind">↓{sync.behind}</span> : null}
							{sync.ahead > 0 ? <span className="ref-scm-sync-count__ahead">↑{sync.ahead}</span> : null}
						</span>
					) : null}
					<button
						type="button"
						className="ref-scm-inline-btn"
						title={syncTooltip(t, sync, t('scm.sync'))}
						disabled={busy}
						onClick={(e) => {
							e.stopPropagation();
							void actions.sync(folder.rootKey);
						}}
					>
						{isSyncing ? <span className="ref-scm-spin" /> : '⇅'}
					</button>
					{/* 「⋯更多」操作菜单（暂存全部/取消暂存全部/拉取/推送/抓取/储藏/储藏列表/撤销提交） */}
				<Dropdown
					trigger={['click']}
					// info 挂载到窗口根容器：防跨窗口遮挡，且不被仓库行 overflow 裁剪（Modal getContainer 同约定）
					getPopupContainer={getYunaRootPopupContainer}
					menu={{
						items: [
							{ key: 'stageAll', label: t('scm.stageAll'), disabled: busy },
							{ key: 'unstageAll', label: t('scm.unstageAll'), disabled: busy },
							{ key: 'pull', label: t('scm.pull'), disabled: busy },
							{ key: 'push', label: t('scm.push'), disabled: busy },
							{ key: 'fetch', label: t('scm.fetch'), disabled: busy },
							{ key: 'stash', label: t('scm.stash'), disabled: busy },
							{ key: 'stashList', label: `${t('scm.stashList')}${stashOpen ? ' ✓' : ''}`, disabled: busy },
							{ key: 'undoCommit', label: t('scm.undoCommit'), danger: true, disabled: busy },
						],
						onClick: ({ key }) => {
							if (key === 'stageAll') {
								void actions.stageAll(folder.rootKey);
							} else if (key === 'unstageAll') {
								void actions.unstageAll(folder.rootKey);
							} else if (key === 'pull') {
								void actions.pull(folder.rootKey);
							} else if (key === 'push') {
								void actions.push(folder.rootKey);
							} else if (key === 'fetch') {
								void actions.fetch(folder.rootKey);
							} else if (key === 'stash') {
								void actions.stash(folder.rootKey);
							} else if (key === 'stashList') {
								void toggleStashList();
							} else if (key === 'undoCommit') {
								// info 撤销成功后被撤销提交信息覆盖回填输入框
								actions.undoCommit(folder.rootKey, (msg) => setDraft(msg));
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
					{/* stash 列表（⋯ 菜单「查看储藏列表」展开；pop/drop 行内操作） */}
					{stashOpen ? (
						<div className="ref-scm-branch-list">
							{stashItems.length === 0 ? (
								<div className="ref-scm-branch-item is-empty">{t('scm.stashEmpty')}</div>
							) : (
								stashItems.map((it) => (
									<div key={it.index} className="ref-scm-branch-item">
										<span className="ref-scm-stash-msg" title={it.message}>{it.message}</span>
										<button type="button" className="ref-scm-inline-btn" title={t('scm.stashPop')} onClick={() => void actions.stashPop(folder.rootKey, it.index)}>↧</button>
										<button type="button" className="ref-scm-inline-btn ref-scm-inline-btn--danger" title={t('scm.stashDrop')} onClick={() => actions.stashDrop(folder.rootKey, it.index, it.message)}>×</button>
									</div>
								))
							)}
						</div>
					) : null}
					{/* 行内提交框（每仓库独立提交输入 + AI 生成 + 提交按钮） */}
					<div className="ref-scm-commit-box">
						<div className="ref-scm-editor">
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
								disabled={aiGenerating || paths.length === 0}
								title={t('scm.aiGenerate')}
								onClick={() => void handleGenerateCommitMessage()}
							>
								{aiGenerating ? <span className="ref-scm-spin" /> : '✨'}
							</button>
							<button
								type="button"
								className="ref-scm-inline-btn ref-scm-gen-menu-btn"
								disabled={aiGenerating || paths.length === 0}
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
						<div className="ref-scm-commit-btn-row">
							<button
								type="button"
								className="ref-scm-commit-btn"
								disabled={!isCommitting && commitDisabled}
								title={isCommitting ? t('scm.cancelCommit') : t('scm.commit')}
								onClick={() => (isCommitting ? void actions.abort(folder.rootKey) : void handleCommit())}
							>
								{isCommitting ? t('scm.cancelCommit') : t('scm.commit')}
							</button>
							{/* info 提交动作下拉（提交 / 修补上次提交 / 签名） */}
							<button
								type="button"
								className="ref-scm-commit-menu-btn"
								disabled={commitDisabled || isCommitting}
								title={t('scm.commitMenu')}
								onClick={(e) => {
									const rect = e.currentTarget.getBoundingClientRect();
									setCommitMenuPos({ x: rect.left, y: rect.bottom + 4 });
								}}
							>
								▾
							</button>
						</div>
						{commitMenuPos ? (
							<ScmContextMenu
								x={commitMenuPos.x}
								y={commitMenuPos.y}
								items={[
									{
										key: 'commit',
										label: t('scm.commit'),
										onClick: () => {
											setCommitMenuPos(null);
											void handleCommit();
										},
									},
									{
										key: 'commitAmend',
										label: t('scm.commitAmend'),
										onClick: () => {
											setCommitMenuPos(null);
											void handleCommit({ amend: true });
										},
									},
									{
										key: 'commitSignoff',
										label: t('scm.commitSignoff'),
										onClick: () => {
											setCommitMenuPos(null);
											void handleCommit({ signoff: true });
										},
									},
								]}
								onClose={() => setCommitMenuPos(null)}
							/>
						) : null}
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
							{sectionHead('conflict', t('scm.conflicts'), sections.conflictRels.length, sectionActions.conflict)}
							{!collapsedSections.conflict ? (
								<ScmTreeView
									paths={sections.conflictRels}
									pathStatus={pathStatus}
									section="conflict"
									actions={rowActions}
									viewMode={viewMode}
									sortKey={sortKey}
									selection={rowSelection}
									revealRel={revealIn(sections.conflictRels)}
								/>
							) : null}
						</>
					) : null}
					{sections.stagedRels.length > 0 ? (
						<>
							{sectionHead('staged', t('scm.staged'), sections.stagedRels.length, sectionActions.staged)}
							{!collapsedSections.staged ? (
								<ScmTreeView
									paths={sections.stagedRels}
									pathStatus={pathStatus}
									section="staged"
									actions={rowActions}
									viewMode={viewMode}
									sortKey={sortKey}
									selection={rowSelection}
									revealRel={revealIn(sections.stagedRels)}
								/>
							) : null}
						</>
					) : null}
					{changesRels.length > 0 ? (
						<>
							{sectionHead('unstaged', t('scm.unstaged'), changesRels.length, sectionActions.unstaged)}
							{!collapsedSections.unstaged ? (
								<ScmTreeView
									paths={changesRels}
									pathStatus={pathStatus}
									section="unstaged"
									actions={rowActions}
									viewMode={viewMode}
									sortKey={sortKey}
									selection={rowSelection}
									revealRel={revealIn(changesRels)}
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
				zIndex={12000}
				destroyOnHidden
				onOk={() => void confirmDiscard()}
				onCancel={() => setPendingDiscard(null)}
			>
				<p>{t('scm.discardConfirmFileBody', { file: pendingDiscard?.rel ?? '' })}</p>
			</EditorThemeModal>
			{/* 危险操作二次确认弹窗（撤销提交 / 丢弃储藏；按 rootKey 过滤仅本组挂起时展示） */}
			<EditorThemeModal
				open={actions.pendingDanger?.rootKey === folder.rootKey}
				title={actions.pendingDanger?.title ?? ''}
				okText={t('scm.confirmOk')}
				cancelText={t('common.cancel')}
				okButtonProps={{ danger: true }}
				confirmLoading={busy}
				zIndex={12000}
				destroyOnHidden
				onOk={() => void actions.confirmDanger()}
				onCancel={actions.cancelDanger}
			>
				<p>{actions.pendingDanger?.body ?? ''}</p>
			</EditorThemeModal>
		</div>
	);
});
