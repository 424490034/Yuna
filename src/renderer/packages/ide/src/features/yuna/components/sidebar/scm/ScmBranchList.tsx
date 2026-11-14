/**
 * SCM 分支列表：当前分支标记、行右键菜单、内联重命名与新建分支输入。
 */

import { useEffect, useRef, type MouseEvent as ReactMouseEvent } from 'react';

/** 分支重命名内联态 */
export interface ScmBranchRenaming {
	/** 原分支名 */
	old: string;
	/** 输入草稿 */
	draft: string;
}

/** 分支列表属性 */
export interface ScmBranchListProps {
	/** 本地分支 */
	branches: readonly string[];
	/** 当前分支 */
	current: string;
	/** 重命名内联态（null = 无） */
	renaming: ScmBranchRenaming | null;
	/** 新建分支输入草稿 */
	newDraft: string;
	/** 新建分支占位文案 */
	newPlaceholder: string;
	/** 检出分支 */
	onCheckout(name: string): void;
	/** 分支行右键菜单 */
	onContextMenu(name: string, event: ReactMouseEvent): void;
	/** 重命名草稿变化 */
	onRenameChange(draft: string): void;
	/** 提交重命名 */
	onRenameSubmit(): void;
	/** 退出重命名 */
	onRenameCancel(): void;
	/** 新建分支草稿变化 */
	onNewDraftChange(value: string): void;
	/** 提交新建分支 */
	onNewSubmit(): void;
	/** 新建分支输入聚焦信号（0 = 不聚焦） */
	focusNewToken?: number;
	/** 聚焦完成回调（用于清除信号，避免后续重渲染再次抢焦点） */
	onNewFocused?(): void;
}

/** 分支列表 */
export function ScmBranchList({
	branches,
	current,
	renaming,
	newDraft,
	newPlaceholder,
	onCheckout,
	onContextMenu,
	onRenameChange,
	onRenameSubmit,
	onRenameCancel,
	onNewDraftChange,
	onNewSubmit,
	focusNewToken = 0,
	onNewFocused,
}: ScmBranchListProps) {
	// 新建分支输入引用（聚焦信号触发）
	const newInputRef = useRef<HTMLInputElement>(null);
	// 聚焦回调最新引用（避免回调变化导致重复聚焦）
	const onNewFocusedRef = useRef(onNewFocused);
	onNewFocusedRef.current = onNewFocused;

	// 收到聚焦信号时聚焦新建输入并通知调用方清除信号
	useEffect(() => {
		if (!focusNewToken) {
			return;
		}
		newInputRef.current?.focus();
		onNewFocusedRef.current?.();
	}, [focusNewToken]);

	return (
		<div className="ref-scm-branch-list">
			{branches.map((name) => (
				<div
					key={name}
					className="ref-scm-branch-item-row"
					onContextMenu={(event) => {
						event.preventDefault();
						event.stopPropagation();
						onContextMenu(name, event);
					}}
				>
					{renaming?.old === name ? (
						<input
							type="text"
							className="ref-scm-branch-rename"
							value={renaming.draft}
							autoFocus
							onChange={(event) => onRenameChange(event.target.value)}
							onKeyDown={(event) => {
								if (event.key === 'Enter') {
									event.preventDefault();
									onRenameSubmit();
								} else if (event.key === 'Escape') {
									onRenameCancel();
								}
							}}
							onBlur={onRenameCancel}
						/>
					) : (
						<button
							type="button"
							className={`ref-scm-branch-item ${name === current ? 'is-current' : ''}`}
							onClick={() => onCheckout(name)}
						>
							{name === current ? '✓ ' : ''}
							{name}
						</button>
					)}
				</div>
			))}
			<input
				ref={newInputRef}
				type="text"
				className="ref-scm-branch-rename"
				value={newDraft}
				placeholder={newPlaceholder}
				onChange={(event) => onNewDraftChange(event.target.value)}
				onKeyDown={(event) => {
					if (event.key === 'Enter') {
						event.preventDefault();
						onNewSubmit();
					}
				}}
			/>
		</div>
	);
}
