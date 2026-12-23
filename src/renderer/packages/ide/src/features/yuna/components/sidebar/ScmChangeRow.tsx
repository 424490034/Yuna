import { useCallback, useMemo, useState, useSyncExternalStore, type MouseEvent as ReactMouseEvent } from 'react';
import { useI18n } from '../../../../../../agent-chat/src/i18n';
import { statusBadgeClass } from './scmShared';
import { FileTypeIcon } from '../../../../../../agent-chat/src/components/common/fileTypeIcons';
import { ScmContextMenu, type ScmMenuItem } from '../../../../../../agent-chat/src/components/sidebar/ScmContextMenu';
import { ScmTreeIndent } from './ScmTreeIndent';
import { PluginSlotOutlet } from '../../../../../../agent-chat/src/extensions/PluginSlotOutlet';
import { getDshCurrentSessionSource } from '../../../../../../agent-chat/src/extensions/dshRuntime/dshUiWorkspaceService';

/** 变更行操作集合（由组组件按 rootKey 装配；discardFolder 供树目录行使用，缺省时不提供目录批量丢弃） */
export type ScmRowActions = {
	stage: (rel: string) => void;
	unstage: (rel: string) => void;
	discard: (rel: string) => void;
	/** 目录级丢弃（挂确认后组合执行 checkout+clean；未装配时目录行不显示丢弃入口） */
	discardFolder?: (rel: string) => void;
	openFile: (rel: string) => void;
	openChange: (rel: string) => void;
	/** 打开合并编辑器（三栏冲突解决；仅冲突分区装配后提供入口） */
	openMergeEditor?: (rel: string) => void;
	copyPath: (rel: string) => void;
	reveal: (rel: string) => void;
};

/** 行选中上下文（组级装配 ScmSelectionApi 后透传到行；缺省时不启用多选/键盘导览） */
export type ScmRowSelection = {
	/** 是否选中 */
	isSelected: (rel: string) => boolean;
	/** 是否焦点行 */
	isFocused: (rel: string) => boolean;
	/** 行点击分流（Ctrl 切换 / Shift 范围 / 普通单击单选） */
	onRowClick: (rel: string, e: ReactMouseEvent) => void;
	/** 当前选中数量（>1 且当前行在选区内时右键展示批量菜单） */
	selectedCount: number;
	/** 批量暂存选中项（入参为触发行的分区，用于裁剪跨分区选区；缺省不展示） */
	onStageSelected?: (section: 'staged' | 'unstaged' | 'conflict' | 'untracked') => void;
	/** 批量取消暂存选中项（入参为触发行的分区，用于裁剪跨分区选区；缺省不展示） */
	onUnstageSelected?: (section: 'staged' | 'unstaged' | 'conflict' | 'untracked') => void;
	/** 中键：聚合多文件 Diff（缺省不支持） */
	onOpenMultiDiff?: (rel: string) => void;
};

type Props = {
	/** 工作区相对路径 */
	rel: string;
	/** porcelain XY 状态（文件树徽标同口径） */
	xy: string;
	/** 分区：staged / unstaged / conflict / untracked（决定默认动作与徽标语义） */
	section: 'staged' | 'unstaged' | 'conflict' | 'untracked';
	/** 行操作（由组组件按 rootKey 装配） */
	actions: ScmRowActions;
	/** 是否在文件名后展示目录文本（列表模式 true；树模式目录已在上级行展示，传 false） */
	showDir?: boolean;
	/** 行选中上下文（组级多选/键盘导览；缺省时行仅可点击打开） */
	selection?: ScmRowSelection;
	/** 树层级深度（0 = 顶层；树模式按层缩进，列表模式恒 0） */
	depth?: number;
};

/**
 * SCM 变更行（各分区共用，布局同口径码管理视图）：
 * 文件图标 + 文件名（列表模式附目录次级文本）+ 行尾内联操作 + 右端状态徽标；
 * 点击行 = 打开 HEAD diff（只读对比视图），右键「打开文件」才进普通编辑。
 */
export function ScmChangeRow({ rel, xy, section, actions, showDir = true, selection, depth = 0 }: Props) {
	const { t } = useI18n();
	const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
	const dshCurrentSessionSource = getDshCurrentSessionSource();
	const dshCurrentSession = useSyncExternalStore(
		dshCurrentSessionSource.subscribe,
		dshCurrentSessionSource.getSnapshot,
		dshCurrentSessionSource.getSnapshot,
	);
	const forgeTarget = useMemo(
		() => dshCurrentSession.sessionId
			? { sessionId: dshCurrentSession.sessionId, source: { kind: 'local' as const } }
			: null,
		[dshCurrentSession.sessionId],
	);
	const forgeFile = useMemo(() => ({
		path: rel,
		previousPath: null,
		status: xy.startsWith('??')
			? 'added' as const
			: xy.includes('D')
				? 'deleted' as const
				: xy.includes('R')
					? 'renamed' as const
					: 'modified' as const,
		binary: false,
		layer: 'implementation' as const,
		hunks: [],
		digest: `${section}:${xy}:${rel}`,
	}), [rel, section, xy]);
	const fileName = rel.replace(/\\/g, '/').split('/').pop() ?? rel;
	// 徽标字母：冲突恒 U；untracked（??）恒 U；其余取 XY 末位有效字符
	const badge = xy.startsWith('??') || section === 'conflict' ? 'U' : xy.replace(/\./g, '').slice(-1) || 'M';
	// 选中/焦点态（多选上下文缺省时恒否）
	const selected = selection?.isSelected(rel) ?? false;
	const focused = selection?.isFocused(rel) ?? false;

	/** 右键菜单项（按分区与状态裁剪；多选时置顶批量项） */
	const buildMenu = useCallback((): ScmMenuItem[] => {
		const items: ScmMenuItem[] = [];
		// info 多选批量操作（选中 >1 且当前行在选区内）：按分区裁剪（未暂存/未跟踪→暂存；已暂存→取消暂存）
		if (selection && selection.selectedCount > 1 && selection.isSelected(rel)) {
			if (selection.onStageSelected && (section === 'unstaged' || section === 'untracked' || section === 'conflict')) {
				items.push({
					key: 'stageSelected',
					label: t('scm.stageSelected', { count: selection.selectedCount }),
					onClick: () => selection.onStageSelected?.(section),
				});
			}
			if (selection.onUnstageSelected && section === 'staged') {
				items.push({
					key: 'unstageSelected',
					label: t('scm.unstageSelected', { count: selection.selectedCount }),
					onClick: () => selection.onUnstageSelected?.(section),
				});
			}
		}
		// info 批量项与单项之间以分隔线隔开
		const batchHasItems = items.length > 0;
		items.push(
			{ key: 'openFile', label: t('scm.ctx.openFile'), onClick: () => actions.openFile(rel), separatorBefore: batchHasItems },
			{ key: 'openChange', label: t('scm.ctx.openChange'), onClick: () => actions.openChange(rel) },
		);
		// 未暂存/未跟踪分区提供暂存入口（「更改」组含 ?? 条目，未跟踪恒可暂存）
		if (section === 'unstaged' || section === 'untracked') {
			items.push({ key: 'stage', label: t('scm.ctx.stage'), onClick: () => actions.stage(rel) });
		}
		if (section === 'staged') {
			items.push({ key: 'unstage', label: t('scm.ctx.unstage'), onClick: () => actions.unstage(rel) });
		}
		if (section === 'unstaged' || section === 'conflict' || section === 'untracked') {
			items.push({ key: 'discard', label: t('scm.ctx.discard'), onClick: () => actions.discard(rel), danger: true });
		}
		// info 冲突分区提供合并编辑器入口（三栏隔离模型解决冲突，替代手工改标记）
		if (section === 'conflict' && actions.openMergeEditor) {
			items.push({
				key: 'openMergeEditor',
				label: t('scm.openMergeEditor'),
				onClick: () => actions.openMergeEditor?.(rel),
			});
		}
		items.push(
			{ key: 'copyPath', label: t('scm.ctx.copyPath'), onClick: () => actions.copyPath(rel) },
			{ key: 'reveal', label: t('explorer.ctx.revealInExplorer'), onClick: () => actions.reveal(rel) },
		);
		return items;
	}, 		[section, rel, actions, t, selection]);

	return (
		<div
			className={`ref-scm-row ${section === 'conflict' ? 'ref-scm-row--conflict' : ''} ${showDir ? '' : 'ref-scm-row--no-dir'} ${selected ? 'is-selected' : ''} ${focused ? 'is-focused' : ''}`}
			// info 点击行打开 HEAD diff（只读对比；打开普通文件经右键菜单）
			// info 键盘可达：Enter/Space 等价点击（Space 阻止滚动默认行为）
			role={selection ? 'treeitem' : 'button'}
			tabIndex={0}
			aria-label={rel}
			aria-selected={selection ? selected : undefined}
			data-rel={rel}
			onClick={(e) => {
				// info 多选上下文：Ctrl/Shift 仅选择不打开；普通单击先单选再打开
				if (selection) {
					selection.onRowClick(rel, e);
					if (e.shiftKey || e.ctrlKey || e.metaKey) {
						return;
					}
				}
				actions.openChange(rel);
			}}
			// info 中键：聚合多文件 Diff（VS Code 中键多 diff 语义）
			onAuxClick={(e) => {
				if (e.button === 1 && selection?.onOpenMultiDiff) {
					e.preventDefault();
					selection.onOpenMultiDiff(rel);
				}
			}}
			onKeyDown={(e) => {
				if (e.key === 'Enter' || e.key === ' ') {
					e.preventDefault();
					actions.openChange(rel);
				}
			}}
			onContextMenu={(e) => {
				e.preventDefault();
				e.stopPropagation();
				setMenu({ x: e.clientX, y: e.clientY });
			}}
			title={rel}
		>
			<ScmTreeIndent depth={depth} />
			<span className="ref-scm-tl-contents">
				<FileTypeIcon fileName={fileName} isDirectory={false} />
				<span className="ref-scm-name">{fileName}</span>
				{showDir ? (
					<span className="ref-scm-dir">{rel.replace(/\\/g, '/').split('/').slice(0, -1).join('/')}</span>
				) : null}
				{/* 行内操作（hover/focus 显示，同口径码管理视图 inline actions）：打开更改 + 暂存/取消暂存 + 丢弃 */}
				<button
					type="button"
					className="ref-scm-inline-btn"
					title={t('scm.ctx.openChange')}
					onClick={(e) => {
						e.stopPropagation();
						actions.openChange(rel);
					}}
				>
					↔
				</button>
				{/* 「更改」分区内暂存入口（含 ?? 未跟踪行，合并分组后恒显示） */}
				{section === 'unstaged' || section === 'untracked' ? (
					<button
						type="button"
						className="ref-scm-inline-btn"
						title={t('scm.ctx.stage')}
						onClick={(e) => {
							e.stopPropagation();
							actions.stage(rel);
						}}
					>
						+
					</button>
				) : null}
				{section === 'staged' ? (
					<button
						type="button"
						className="ref-scm-inline-btn"
						title={t('scm.ctx.unstage')}
						onClick={(e) => {
							e.stopPropagation();
							actions.unstage(rel);
						}}
					>
						−
					</button>
				) : null}
				{section !== 'staged' ? (
					<button
						type="button"
						className="ref-scm-inline-btn ref-scm-inline-btn--danger"
						title={t('scm.ctx.discard')}
						onClick={(e) => {
							e.stopPropagation();
							actions.discard(rel);
						}}
					>
						↺
					</button>
				) : null}
				<span className={`ref-scm-badge ${statusBadgeClass(xy.startsWith('??') ? '??' : xy)}`}>{badge}</span>
			</span>
			{menu ? (
				<ScmContextMenu
					x={menu.x}
					y={menu.y}
					items={buildMenu()}
					onClose={() => setMenu(null)}
					content={forgeTarget ? (
						<PluginSlotOutlet
							slotId="forge.changes.file.menu"
							context={{
								threadId: dshCurrentSession.sessionId ?? null,
								workspaceRoot: null,
								activeWorkflowId: null,
								t,
							}}
							ownerProps={{
								target: forgeTarget,
								file: forgeFile,
								dismiss: () => setMenu(null),
							}}
						/>
					) : undefined}
				/>
			) : null}
		</div>
	);
}
