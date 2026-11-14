/**
 * ExplorerRow — 资源管理器单行（monaco 树 DOM 结构）：
 * .monaco-list-row > .monaco-tl-row > (.monaco-tl-indent + .monaco-tl-twistie + .monaco-tl-contents
 *   > .explorer-item.monaco-icon-label)。
 * 结构与状态样式全部由 styles/vscodeExplorer.css 提供；本文件仅装配 DOM 与动态色。
 */

import { Fragment, memo, type CSSProperties, type DragEventHandler } from 'react';
import styled from 'styled-components';
import { ExplorerFileIcon } from '../fileIcons';
import { ExplorerMissingBadge, ExplorerReadOnlyBadge, ExplorerRowLoading, ExplorerSymlinkBadge } from './ExplorerRowBadges';
import { buildExpandedKey, type ExplorerRow } from '../flattenRows';

/** git 状态字母 → i18n 状态名查表入参（tooltip 用；键随语言包注入） */
export type GitStatusLabelOf = (label: string) => string;

/** 默认缩进步进（workbench.tree.indent 默认 8） */
const DEFAULT_INDENT_STEP = 8;
/** 基础缩进（TreeRenderer.DefaultIndent = 8） */
const DEFAULT_INDENT = 8;

/** 缩进参考线模式（workbench.tree.renderIndentGuides 取值） */
export type ExplorerIndentGuidesMode = 'always' | 'onHover' | 'none';

/** 命中高亮区间（半开区间 [start, end)，坐标为行显示名原始字符位） */
export type RowMatchRange = { start: number; end: number };

/** git 状态字母 → 主题 git 色（U/M/A/D/C/I；随主题预设适配） */
function gitStatusColor(label: string): string {
	switch (label.toLowerCase()) {
		case 'u':
			return 'var(--void-git-untracked)';
		case 'm':
			return 'var(--void-git-modified)';
		case 'a':
			return 'var(--void-git-added)';
		case 'd':
			return 'var(--void-git-deleted)';
		case 'c':
			return 'var(--void-status-error)';
		case 'i':
			return 'var(--void-git-ignored)';
		default:
			return 'var(--void-fg-0)';
	}
}

/** 压缩链段名称（前段弱化前景；激活段加下划线高亮） */
const SegmentName = styled.span<{ $color: string; $active?: boolean }>`
	color: ${(p) => p.$color};
	border-bottom: ${(p) => (p.$active ? '1px solid var(--void-accent)' : 'none')};
`;

/** 命中区间内文本（过滤高亮前景） */
const MatchSpan = styled.span`
	background: var(--void-accent-soft, rgba(64, 140, 255, 0.16));
	color: var(--void-fg-0);
`;

/** 目录后代命中角标（行右侧数字徽标） */
const MatchBadge = styled.span`
	flex-shrink: 0;
	margin-left: 6px;
	padding: 0 5px;
	border-radius: 9px;
	font-size: 11px;
	line-height: 16px;
	background: var(--void-bg-3);
	color: var(--void-fg-1);
`;

/** git 状态字母徽标（文件行右侧彩色字母，不含忽略态） */
const StatusBadge = styled.span<{ color: string }>`
	flex-shrink: 0;
	margin-left: 6px;
	font-size: 11px;
	font-weight: 600;
	line-height: 16px;
	color: ${(p) => p.color};
`;

/** 目录子项装饰气泡（颜色向父目录聚合时的弱化圆点） */
const BubbleDot = styled.span<{ color: string }>`
	flex-shrink: 0;
	width: 6px;
	height: 6px;
	margin-left: 6px;
	border-radius: 50%;
	background: ${(p) => p.color};
	opacity: 0.75;
`;

/** 截断提示行文本 */
const TruncationHint = styled.span`
	padding-left: 8px;
	font-size: 12px;
	color: var(--void-fg-3);
`;

/** 组件 props：行数据 + 渲染所需外部状态（选择/焦点/git/拖放由树层接线） */
export type ExplorerRowProps = {
	row: ExplorerRow;
	/** 选中态（.selected） */
	selected: boolean;
	/** 键盘焦点行（.focused） */
	focused: boolean;
	/** 目录是否展开（twistie 方向） */
	expanded: boolean;
	/** git 状态字母（无状态空串） */
	gitLabel: string;
	/** git 状态徽标字母（忽略态不显示徽标，仅置灰） */
	gitBadge?: string;
	/** git 状态字母 → 本地化名称（徽标/气泡 title） */
	gitStatusName?: GitStatusLabelOf;
	/** 目录子项装饰气泡（颜色向父目录聚合时显示） */
	showBubble?: boolean;
	/** 目录气泡标题（聚合状态本地化名；空串不设 title） */
	bubbleTitle?: string;
	/** git 名称着色开关（false 时文件/目录名不做状态着色） */
	gitColorsEnabled: boolean;
	/** git 徽标开关（false 时隐藏字母徽标与气泡） */
	gitBadgesEnabled: boolean;
	/** 文件行是否可展开（文件嵌套） */
	expandable?: boolean;
	/** 目录列表截断提示（截断标记行专用） */
	truncationHint?: string;
	/** 剪切态（.cut 透明度弱化） */
	cut: boolean;
	/** 焦点行祖先链层数（引导线 active 覆盖） */
	activeDepth: number;
	/** drop 目标行（.drop-target） */
	dropTarget: boolean;
	/** 根重排插入线位置（.drop-before/.drop-after） */
	dropPosition?: 'before' | 'after';
	/** 失联根行（灰态展示，不发起交互） */
	missing?: boolean;
	/** 失联根行名称后缀（如「（未找到）」） */
	missingSuffix?: string;
	/** 失联根徽标提示（本地化「无法解析工作区文件夹」） */
	missingTitle?: string;
	/** 过滤命中区间（组合显示名坐标；压缩行含前段；无命中省略） */
	matchRanges?: RowMatchRange[];
	/** 目录后代命中计数（>0 时行右侧渲染角标） */
	matchCount?: number;
	/** 软链接徽标提示（本地化；空串不设 title） */
	symlinkTitle?: string;
	/** 只读锁标记（参考根行） */
	readOnly?: boolean;
	/** 只读锁提示（本地化） */
	readOnlyTitle?: string;
	/** 目录展开加载中（行内 spinner） */
	loading?: boolean;
	/** 加载中提示（本地化） */
	loadingTitle?: string;
	/** 压缩链条激活段索引（仅多段行） */
	activeSegmentIndex?: number;
	/** 缩进步长（workbench.tree.indent；缺省 8） */
	indentStep?: number;
	/** 缩进参考线模式（none 时不渲染参考线） */
	indentGuides?: ExplorerIndentGuidesMode;
	/** 压缩链段无障碍文案中的「压缩」词（本地化；空串时仅段名与路径） */
	compressedLabel?: string;
	/** 虚拟行定位（react-virtual 注入） */
	style: CSSProperties;
	/** 是否可拖拽 */
	draggable: boolean;
	/** 拖拽事件回调 */
	onDragStart: DragEventHandler;
	onDragOver: DragEventHandler;
	onDragLeave: DragEventHandler;
	onDrop: DragEventHandler;
	onDragEnd: DragEventHandler;
};

/**
 * 树行（memo 化：props 不变不重渲）。
 * @param p 行数据与状态
 */
export const ExplorerRowView = memo(function ExplorerRowView(p: ExplorerRowProps) {
	const { row } = p;
	/** 压缩链（无压缩时为 [node]） */
	const trail = row.trail;
	/** 末段名称（压缩行取链尾） */
	const tailName = trail[trail.length - 1].name;
	/** 前段名称串（压缩链 >1 时弱化显示） */
	const trailPrefix = trail.length > 1 ? `${trail.slice(0, -1).map((n) => n.name).join('/')}/` : '';
	/** 目录行判定 */
	const isDir = row.node.kind === 'dir';
	/** 软链接判定（压缩链任一段为链接即标识） */
	const isSymlink = row.trail.some((n) => n.symlink === true);
	/** 可展开判定（目录或含嵌套子项的文件行） */
	const expandable = p.expandable ?? isDir;
	/** 缩进步长（设置注入；缺省 8） */
	const indentStep = p.indentStep ?? DEFAULT_INDENT_STEP;
	/** twistie 左内边距（VS Code indentSize = defaultIndent + depth*indent） */
	const indentSize = DEFAULT_INDENT + row.depth * indentStep;
	/** 引导线容器宽度（VS Code indentSize + indent - 16） */
	const guideWidth = row.depth * indentStep;
	/** 是否渲染缩进参考线（none 模式整列不渲染） */
	const showGuides = (p.indentGuides ?? 'onHover') !== 'none';
	/** 截断提示行：仅渲染弱化文案，不参与图标/状态 */
	if (p.truncationHint) {
		return (
			<div
				className="monaco-list-row"
				data-key={row.key}
				style={p.style}
				role="treeitem"
				aria-label={p.truncationHint}
				aria-level={row.depth + 1}
				aria-selected={false}
			>
				<div className="monaco-tl-row">
					<div className="monaco-tl-indent" style={{ width: guideWidth }} />
					<div className="monaco-tl-twistie" style={{ paddingLeft: indentSize }} />
					<div className="monaco-tl-contents">
						<TruncationHint>{p.truncationHint}</TruncationHint>
					</div>
				</div>
			</div>
		);
	}
	/** 末段名称着色（git 状态色，无状态或着色开关关闭走默认前景） */
	const nameColor = p.gitColorsEnabled && p.gitLabel ? gitStatusColor(p.gitLabel) : '';

	// 行类名（选中/焦点/拖放目标/截断标记）
	const rowClasses = ['monaco-list-row'];
	if (p.selected) {
		rowClasses.push('selected');
	}
	if (p.focused) {
		rowClasses.push('focused');
	}
	if (p.dropTarget) {
		rowClasses.push('drop-target');
	}
	if (p.dropPosition === 'before') {
		rowClasses.push('drop-before');
	} else if (p.dropPosition === 'after') {
		rowClasses.push('drop-after');
	}
	// twistie 类名（可折叠 + 折叠态）
	const twistieClasses = ['monaco-tl-twistie'];
	if (expandable) {
		twistieClasses.push('collapsible');
		if (!p.expanded) {
			twistieClasses.push('collapsed');
		}
	}

	/** 失联根行：名称灰态 + 后缀；正常行走 git 状态着色 */
	const isMissingRow = Boolean(p.missing);
	/** 是否有命中区间（过滤高亮态） */
	const hasMatch = (p.matchRanges?.length ?? 0) > 0;
	/** 组合显示名（前段弱化 + 末段着色整体串；命中切分坐标基准） */
	const fullLabel = `${trailPrefix}${tailName}`;
	/** 命中切分产物：区间外的普通文本与区间内高亮文本交错序列 */
	const labelParts: Array<{ text: string; hit: boolean }> = [];
	if (hasMatch) {
		/** 游标（上一区间结束位） */
		let cursor = 0;
		for (const r of p.matchRanges ?? []) {
			if (r.start > cursor) {
				labelParts.push({ text: fullLabel.slice(cursor, r.start), hit: false });
			}
			labelParts.push({ text: fullLabel.slice(r.start, r.end), hit: true });
			cursor = Math.max(cursor, r.end);
		}
		if (cursor < fullLabel.length) {
			labelParts.push({ text: fullLabel.slice(cursor), hit: false });
		}
	}

	/** 名称内容（按优先级：命中切分 > 失联根 > 压缩链分段 > git 着色 > 默认） */
	const renderName = () => {
		if (hasMatch) {
			return labelParts.map((part, i) => (part.hit ? <MatchSpan key={i}>{part.text}</MatchSpan> : <span key={i}>{part.text}</span>));
		}
		if (isMissingRow) {
			return (
				<>
					{tailName}
					{p.missingSuffix ? <span className="yuna-missing-suffix">{p.missingSuffix}</span> : null}
				</>
			);
		}
		if (trail.length > 1) {
			return trail.map((segment, i) => {
				/** 末段判定（git 状态色只作用于末段） */
				const isTail = i === trail.length - 1;
				/** 激活段（分段键盘焦点） */
				const isActive = p.activeSegmentIndex === i;
				return (
					<Fragment key={buildExpandedKey(segment.rootKey, segment.rel)}>
						{i > 0 ? <span>/</span> : null}
						<SegmentName
							$color={isTail ? nameColor || 'inherit' : 'var(--void-fg-3)'}
							$active={isActive}
							data-segment-index={i}
							data-segment-active={isActive ? 'true' : undefined}
							aria-label={`${segment.name}${p.compressedLabel ? `, ${p.compressedLabel}, ` : ', '}${segment.rel}`}
						>
							{segment.name}
						</SegmentName>
					</Fragment>
				);
			});
		}
		return nameColor ? <SegmentName $color={nameColor}>{tailName}</SegmentName> : <span>{tailName}</span>;
	};

	/** 无障碍行名（压缩行取完整链名，否则末段名） */
	const rowLabel = trail.length > 1 ? trail.map((n) => n.name).join('/') : tailName;

	return (
		<div
			className={rowClasses.join(' ')}
			data-key={row.key}
			role="treeitem"
			aria-label={rowLabel}
			aria-level={row.depth + 1}
			aria-selected={p.selected}
			aria-expanded={expandable ? p.expanded : undefined}
			style={p.style}
			draggable={p.draggable}
			onDragStart={p.onDragStart}
			onDragOver={p.onDragOver}
			onDragLeave={p.onDragLeave}
			onDrop={p.onDrop}
			onDragEnd={p.onDragEnd}
		>
			<div className="monaco-tl-row">
				<div className="monaco-tl-indent" style={{ width: guideWidth }}>
					{showGuides
						? Array.from({ length: row.depth }, (_, i) => (
								<div key={i} className={i < p.activeDepth ? 'indent-guide active' : 'indent-guide'} style={{ width: indentStep }} />
						  ))
						: null}
				</div>
				<div className={twistieClasses.join(' ')} style={{ paddingLeft: indentSize }} />
				<div className="monaco-tl-contents">
					<div className={p.cut ? 'explorer-item monaco-icon-label cut' : 'explorer-item monaco-icon-label'}>
						{p.loading ? <ExplorerRowLoading title={p.loadingTitle} /> : null}
						<span className="explorer-file-icon">
							<ExplorerFileIcon fileName={tailName} isDirectory={isDir} expanded={p.expanded} />
						</span>
						<span className="monaco-icon-label-container">
							<span className="monaco-icon-name-container">
								<span className={isMissingRow && !hasMatch ? 'label-name yuna-missing-root' : 'label-name'}>
									{renderName()}
								</span>
							</span>
						</span>
						{isSymlink ? <ExplorerSymlinkBadge title={p.symlinkTitle} /> : null}
						{isMissingRow ? <ExplorerMissingBadge title={p.missingTitle} /> : null}
						{p.readOnly ? <ExplorerReadOnlyBadge title={p.readOnlyTitle} /> : null}
					{p.gitBadgesEnabled && p.gitBadge ? (
						<StatusBadge color={gitStatusColor(p.gitBadge)} title={p.gitStatusName?.(p.gitBadge)}>
							{p.gitBadge}
						</StatusBadge>
					) : null}
					{isDir && p.gitBadgesEnabled && p.showBubble && nameColor ? (
						<BubbleDot color={nameColor} title={p.bubbleTitle || undefined} />
					) : null}
						{isDir && (p.matchCount ?? 0) > 0 ? <MatchBadge>{p.matchCount}</MatchBadge> : null}
					</div>
				</div>
			</div>
		</div>
	);
});
