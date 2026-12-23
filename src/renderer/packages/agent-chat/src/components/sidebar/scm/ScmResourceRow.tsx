import {
	useCallback,
	type KeyboardEvent as ReactKeyboardEvent,
	type MouseEvent as ReactMouseEvent,
	type ReactNode,
} from 'react';
import { FileTypeIcon } from '../../common/fileTypeIcons';
import { ScmCodicon } from './ScmCodicon';
import type { ScmResource } from './types';

/** 行内操作按钮文案集合 */
export interface ScmResourceRowLabels {
	/** 打开更改 */
	openChange: string;
	/** 打开文件 */
	openFile: string;
	/** 暂存 */
	stage: string;
	/** 取消暂存 */
	unstage: string;
	/** 丢弃 */
	discard: string;
}

/** 资源行组件入参 */
export interface ScmResourceRowProps {
	/** 资源数据 */
	resource: ScmResource;
	/** 缩进层级（0 起；-1 表示列表模式不缩进） */
	depth: number;
	/** 是否展示目录次级文本 */
	showDir: boolean;
	/** 是否选中 */
	selected: boolean;
	/** 是否焦点行 */
	focused: boolean;
	/** 是否存在多选上下文 */
	hasSelectionContext: boolean;
	/** 行内操作文案 */
	labels: ScmResourceRowLabels;
	/** 是否展示行内打开动作（默认展示） */
	showOpenAction?: boolean;
	/** 行内打开目标：差异或文件（默认文件） */
	openAction?: 'diff' | 'file';
	/** 行点击（选择分流） */
	onSelect(event: ReactMouseEvent): void;
	/** 打开更改 */
	onOpenChange(): void;
	/** 打开文件 */
	onOpenFile(): void;
	/** 暂存 */
	onStage?(): void;
	/** 取消暂存 */
	onUnstage?(): void;
	/** 放弃更改（工作区/未跟踪文件行内动作，缺省不渲染） */
	onDiscard?(): void;
	/** 右键菜单 */
	onContextMenu(event: ReactMouseEvent): void;
	/** 中键点击 */
	onMiddleClick?(): void;
}

/** 取文件名 */
function baseName(rel: string): string {
	return rel.replace(/\\/g, '/').split('/').pop() ?? rel;
}

/** 取所在目录 */
function dirName(rel: string): string {
	const parts = rel.replace(/\\/g, '/').split('/');
	return parts.slice(0, -1).join('/');
}

/** 由徽标字母推导颜色变体 */
function badgeKind(label: string): 'm' | 'a' | 'd' | 'u' | 'r' | 'misc' {
	const key = label.toLowerCase();
	if (key === 'm' || key === 'a' || key === 'd' || key === 'u' || key === 'r') {
		return key;
	}
	return 'misc';
}

/** 渲染层级缩进占位（每级 8px 由样式控制） */
function renderIndent(depth: number): ReactNode {
	if (depth <= 0) {
		return null;
	}
	return Array.from({ length: depth }, (_, index) => (
		<span key={index} className="ref-scmv-indent-guide" aria-hidden />
	));
}

/** 单个资源行：图标 + 名称 + 目录 + 行内操作 + 状态徽标 */
export function ScmResourceRow({
	resource,
	depth,
	showDir,
	selected,
	focused,
	hasSelectionContext,
	labels,
	showOpenAction = true,
	openAction = 'file',
	onSelect,
	onOpenChange,
	onOpenFile,
	onStage,
	onUnstage,
	onDiscard,
	onContextMenu,
	onMiddleClick,
}: ScmResourceRowProps) {
	const fileName = baseName(resource.rel);
	const directory = dirName(resource.rel);
	const badgeText = resource.state === 'merge' ? '!' : resource.label;
	const isDeleted = resource.xy.includes('D');
	const kind = badgeKind(resource.label);

	/** 左键选择并按需打开更改；中键仅触发中键动作 */
	const handleClick = useCallback(
		(event: ReactMouseEvent<HTMLDivElement>) => {
			if (event.button === 1) {
				event.preventDefault();
				onMiddleClick?.();
				return;
			}
			onSelect(event);
			if (!event.ctrlKey && !event.metaKey && !event.shiftKey) {
				onOpenChange();
			}
		},
		[onSelect, onOpenChange, onMiddleClick],
	);

	/** 中键辅助动作（浏览器 auxclick 通道） */
	const handleAuxClick = useCallback(
		(event: ReactMouseEvent<HTMLDivElement>) => {
			if (event.button === 1) {
				event.preventDefault();
				onMiddleClick?.();
			}
		},
		[onMiddleClick],
	);

	/** 键盘 Enter 打开更改；Space 对叶子行不响应 */
	const handleKeyDown = useCallback(
		(event: ReactKeyboardEvent<HTMLDivElement>) => {
			if (event.key === 'Enter') {
				event.preventDefault();
				event.stopPropagation();
				onOpenChange();
			} else if (event.key === ' ') {
				event.preventDefault();
				event.stopPropagation();
			}
		},
		[onOpenChange],
	);

	return (
		<div
			className={`ref-scmv-row${selected ? ' is-selected' : ''}${focused ? ' is-focused' : ''}`}
			role={hasSelectionContext ? 'treeitem' : 'button'}
			tabIndex={focused ? 0 : -1}
			data-rel={resource.rel}
			aria-selected={selected}
			title={resource.rel}
			onClick={handleClick}
			onAuxClick={handleAuxClick}
			onKeyDown={handleKeyDown}
			onContextMenu={onContextMenu}
		>
			{renderIndent(depth)}
			<FileTypeIcon fileName={fileName} isDirectory={false} />
			<span className={`ref-scmv-row-name${isDeleted ? ' is-deleted' : ''}`}>{fileName}</span>
			{showDir ? <span className="ref-scmv-row-dir">{directory}</span> : null}
			<div className="ref-scmv-row-actions">
				{showOpenAction ? (
					<button
						type="button"
						className="ref-scmv-row-action"
						data-icon={openAction === 'file' ? 'open-file' : 'open-change'}
						title={openAction === 'file' ? labels.openFile : labels.openChange}
						aria-label={openAction === 'file' ? labels.openFile : labels.openChange}
						onClick={(event) => {
							// 行内按钮不触发行选择与打开
							event.stopPropagation();
							if (openAction === 'file') {
								onOpenFile();
							} else {
								onOpenChange();
							}
						}}
					>
						<ScmCodicon name={openAction === 'file' ? 'openFile' : 'openChange'} />
					</button>
				) : null}
				{onDiscard ? (
					<button
						type="button"
						className="ref-scmv-row-action"
						data-icon="discard"
						title={labels.discard}
						aria-label={labels.discard}
						onClick={(event) => {
							// 行内按钮不触发行选择与打开
							event.stopPropagation();
							onDiscard();
						}}
					>
						<ScmCodicon name="discard" />
					</button>
				) : null}
				{onStage ? (
					<button
						type="button"
						className="ref-scmv-row-action"
						data-icon="stage"
						title={labels.stage}
						aria-label={labels.stage}
						onClick={(event) => {
							// 行内按钮不触发行选择与打开
							event.stopPropagation();
							onStage();
						}}
					>
						<ScmCodicon name="add" />
					</button>
				) : null}
				{onUnstage ? (
					<button
						type="button"
						className="ref-scmv-row-action"
						data-icon="unstage"
						title={labels.unstage}
						aria-label={labels.unstage}
						onClick={(event) => {
							// 行内按钮不触发行选择与打开
							event.stopPropagation();
							onUnstage();
						}}
					>
						<ScmCodicon name="remove" />
					</button>
				) : null}
			</div>
			<span className={`ref-scmv-row-badge ref-scmv-row-badge--${kind}`}>{badgeText}</span>
		</div>
	);
}
