/**
 * ExplorerRowBadges — 树行右侧小徽标（软链接 / 只读锁）与行内加载态。
 * 颜色与字号统一取 --void-* 令牌，避免行内硬编码。
 */

import { keyframes, styled } from 'styled-components';

/** 行内加载旋转动画 */
const spinnerSpin = keyframes`
	from {
		transform: rotate(0deg);
	}
	to {
		transform: rotate(360deg);
	}
`;

/** 软链接徽标（纹理字，弱化前景） */
const SymlinkMark = styled.span`
	flex-shrink: 0;
	margin-left: 6px;
	font-size: 12px;
	line-height: 16px;
	color: var(--void-fg-3);
`;

/** 只读锁徽标（小锁，灰阶弱化） */
const ReadOnlyMark = styled.span`
	flex-shrink: 0;
	margin-left: 6px;
	font-size: 10px;
	line-height: 16px;
	color: var(--void-fg-3);
	filter: grayscale(1);
	opacity: 0.8;
`;

/** 行内加载环（22px 行高内的 12px 小环） */
const LoadingRing = styled.span`
	flex-shrink: 0;
	width: 12px;
	height: 12px;
	margin-right: 4px;
	border: 1.5px solid var(--void-border-soft);
	border-top-color: var(--void-accent);
	border-radius: var(--void-pill);
	animation: ${spinnerSpin} 0.8s linear infinite;
`;

/** 失联根徽标（红色感叹号，提示工作区文件夹无法解析） */
const MissingMark = styled.span`
	flex-shrink: 0;
	margin-left: 6px;
	padding: 0 5px;
	border: 1px solid var(--void-status-error);
	border-radius: 9px;
	font-size: 11px;
	font-weight: 600;
	line-height: 14px;
	color: var(--void-status-error);
`;

/** 徽标 props（title 为本地化提示） */
export type ExplorerBadgeProps = {
	/** 本地化提示 */
	title?: string;
};

/**
 * 软链接徽标。
 * @param p title
 */
export function ExplorerSymlinkBadge({ title }: ExplorerBadgeProps) {
	return (
		<SymlinkMark title={title} data-explorer-symlink="true" aria-label={title}>
			⤱
		</SymlinkMark>
	);
}

/**
 * 只读锁徽标。
 * @param p title
 */
export function ExplorerReadOnlyBadge({ title }: ExplorerBadgeProps) {
	return (
		<ReadOnlyMark title={title} data-explorer-readonly="true" aria-label={title}>
			🔒
		</ReadOnlyMark>
	);
}

/**
 * 行内加载环。
 * @param p title
 */
export function ExplorerRowLoading({ title }: ExplorerBadgeProps) {
	return <LoadingRing className="yuna-explorer-row-loading" title={title} data-explorer-loading="true" aria-label={title} role="status" />;
}

/**
 * 失联根徽标（红色「!」）。
 * @param p title
 */
export function ExplorerMissingBadge({ title }: ExplorerBadgeProps) {
	return (
		<MissingMark title={title} data-explorer-missing="true" aria-label={title}>
			!
		</MissingMark>
	);
}
