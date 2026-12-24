/**
 * ExplorerStickyHeader — 滚动视口顶部固定的目录表头（半透明单行）：
 * 点击定位到对应祖先行；视觉沿用树行图标与前景色。
 */

import styled from 'styled-components';
import { ExplorerFileIcon } from '../fileIcons';
import type { ExplorerStickyHeader } from '../explorerStickyHeader';

/** 固定表头宿主（height:0 不占行流，sticky 后浮于内容之上） */
const StickyLayer = styled.div`
	position: sticky;
	top: 0;
	height: 0;
	z-index: 4;
`;

/** 固定表头行（半透明背景，避免遮挡下方内容过重） */
const StickyRow = styled.div`
	display: flex;
	align-items: center;
	gap: 6px;
	height: 22px;
	padding: 0 8px;
	background: var(--void-bg-2);
	opacity: 0.94;
	border-bottom: 1px solid var(--void-border-soft);
	cursor: pointer;
	user-select: none;
`;

/** 固定表头名称 */
const StickyName = styled.span`
	min-width: 0;
	overflow: hidden;
	font-size: 12px;
	color: var(--void-fg-1);
	text-overflow: ellipsis;
	white-space: nowrap;
`;

/** 组件 props */
export type ExplorerStickyHeaderViewProps = {
	/** 粘性祖先行信息 */
	header: ExplorerStickyHeader;
	/** 点击定位提示（title） */
	title: string;
	/** 点击定位回调 */
	onActivate: () => void;
};

/**
 * 粘性目录表头渲染。
 * @param p header/title/onActivate
 */
export function ExplorerStickyHeaderView({ header, title, onActivate }: ExplorerStickyHeaderViewProps) {
	return (
		<StickyLayer>
			<StickyRow
				className="monaco-list-row yuna-explorer-sticky-row"
				title={title}
				data-testid="explorer-sticky-header"
				data-key={header.key}
				role="treeitem"
				aria-selected={false}
				onClick={onActivate}
			>
				<span className="explorer-file-icon">
					<ExplorerFileIcon fileName={header.label} isDirectory expanded />
				</span>
				<StickyName>{header.label}</StickyName>
			</StickyRow>
		</StickyLayer>
	);
}
