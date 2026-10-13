/**
 * ExplorerRow — 资源管理器单行（monaco 树 DOM 结构）：
 * .monaco-list-row > .monaco-tl-row > (.monaco-tl-indent + .monaco-tl-twistie + .monaco-tl-contents
 *   > .explorer-item.monaco-icon-label)。
 * 结构与状态样式全部由 styles/vscodeExplorer.css 提供；本文件仅装配 DOM 与动态色。
 */

import { memo, type CSSProperties, type DragEventHandler } from 'react';
import styled from 'styled-components';
import { ExplorerFileIcon } from '../fileIcons';
import type { ExplorerRow } from '../flattenRows';

/** 缩进步进（workbench.tree.indent 默认 8） */
const INDENT_STEP = 8;
/** 基础缩进（TreeRenderer.DefaultIndent = 8） */
const DEFAULT_INDENT = 8;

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

/** 压缩链前段名称（弱化前景） */
const TrailName = styled.span`
	color: var(--void-fg-3);
`;

/** 末段名称（git 状态着色时注入状态色，否则继承行前景） */
const StatusName = styled.span<{ color: string }>`
	color: ${(p) => p.color};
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
	/** 剪切态（.cut 透明度弱化） */
	cut: boolean;
	/** 焦点行祖先链层数（引导线 active 覆盖） */
	activeDepth: number;
	/** drop 目标行（.drop-target） */
	dropTarget: boolean;
	/** 失联根行（灰态展示，不发起交互） */
	missing?: boolean;
	/** 失联根行名称后缀（如「（未找到）」） */
	missingSuffix?: string;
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
	/** 末段名称着色（git 状态色，无状态走默认前景） */
	const nameColor = p.gitLabel ? gitStatusColor(p.gitLabel) : '';
	/** twistie 左内边距（VS Code indentSize = defaultIndent + depth*indent） */
	const indentSize = DEFAULT_INDENT + row.depth * INDENT_STEP;
	/** 引导线容器宽度（VS Code indentSize + indent - 16） */
	const guideWidth = row.depth * INDENT_STEP;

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
	// twistie 类名（可折叠 + 折叠态）
	const twistieClasses = ['monaco-tl-twistie'];
	if (isDir) {
		twistieClasses.push('collapsible');
		if (!p.expanded) {
			twistieClasses.push('collapsed');
		}
	}

	/** 失联根行：名称灰态 + 后缀；正常行走 git 状态着色 */
	const isMissingRow = Boolean(p.missing);

	return (
		<div
			className={rowClasses.join(' ')}
			data-key={row.key}
			role="treeitem"
			aria-selected={p.selected}
			aria-expanded={isDir ? p.expanded : undefined}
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
					{Array.from({ length: row.depth }, (_, i) => (
						<div key={i} className={i < p.activeDepth ? 'indent-guide active' : 'indent-guide'} style={{ width: INDENT_STEP }} />
					))}
				</div>
				<div className={twistieClasses.join(' ')} style={{ paddingLeft: indentSize }} />
				<div className="monaco-tl-contents">
					<div className={p.cut ? 'explorer-item monaco-icon-label cut' : 'explorer-item monaco-icon-label'}>
						<span className="explorer-file-icon">
							<ExplorerFileIcon fileName={tailName} isDirectory={isDir} expanded={p.expanded} />
						</span>
						<span className="monaco-icon-label-container">
							<span className="monaco-icon-name-container">
								<span className={isMissingRow ? 'label-name yuna-missing-root' : 'label-name'}>
									{trailPrefix ? <TrailName>{trailPrefix}</TrailName> : null}
									{!isMissingRow && nameColor ? <StatusName color={nameColor}>{tailName}</StatusName> : <span>{tailName}</span>}
									{isMissingRow && p.missingSuffix ? <span className="yuna-missing-suffix">{p.missingSuffix}</span> : null}
								</span>
							</span>
						</span>
					</div>
				</div>
			</div>
		</div>
	);
});
