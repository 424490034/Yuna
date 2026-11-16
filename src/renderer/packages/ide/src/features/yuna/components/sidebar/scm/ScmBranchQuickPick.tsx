/**
 * SCM 分支快速选择弹框：Ctrl+P 式居中浮层，搜索、键盘导航与新建分支。
 *
 * 主项目分支右键菜单与内联重命名仍由调用方状态驱动，本组件只负责展示与交互。
 */

import {
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
	type KeyboardEvent as ReactKeyboardEvent,
	type MouseEvent as ReactMouseEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../../i18n';
import { ScmCodicon } from './ScmCodicon';

/** 分支重命名内联态 */
export interface ScmBranchRenamingState {
	/** 原分支名 */
	old: string;
	/** 输入草稿 */
	draft: string;
}

/** 分支快速选择属性 */
export interface ScmBranchQuickPickProps {
	/** 是否打开 */
	open: boolean;
	/** 分支集合 */
	branches: readonly string[];
	/** 当前分支 */
	current: string;
	/** 列表加载中 */
	loading?: boolean;
	/** 加载中文案 */
	loadingLabel?: string;
	/** 加载失败文案 */
	error?: string;
	/** 操作进行中 */
	busy?: boolean;
	/** 检出分支 */
	onSelect(name: string): void;
	/** 关闭 */
	onClose(): void;
	/** 右键分支行 */
	onContextMenu?(name: string, event: ReactMouseEvent): void;
	/** 重命名内联态 */
	renaming?: ScmBranchRenamingState | null;
	/** 重命名草稿变化 */
	onRenameChange?(draft: string): void;
	/** 提交重命名 */
	onRenameSubmit?(): void;
	/** 取消重命名 */
	onRenameCancel?(): void;
	/** 新建分支草稿 */
	newDraft?: string;
	/** 新建分支占位文案 */
	newPlaceholder?: string;
	/** 新建分支草稿变化 */
	onNewDraftChange?(value: string): void;
	/** 提交新建分支 */
	onNewSubmit?(): void | Promise<void>;
	/** 新建分支输入聚焦信号（0 = 不聚焦） */
	focusNewToken?: number;
	/** 聚焦完成回调 */
	onNewFocused?(): void;
	/** 暂停键盘导航（二级菜单打开时避免回车误检分支） */
	keyboardDisabled?: boolean;
}

/** 分支快速选择弹框 */
export function ScmBranchQuickPick({
	open,
	branches,
	current,
	loading = false,
	loadingLabel,
	error,
	busy = false,
	onSelect,
	onClose,
	onContextMenu,
	renaming = null,
	onRenameChange,
	onRenameSubmit,
	onRenameCancel,
	newDraft = '',
	newPlaceholder,
	onNewDraftChange,
	onNewSubmit,
	focusNewToken = 0,
	onNewFocused,
	keyboardDisabled = false,
}: ScmBranchQuickPickProps) {
	const { t } = useI18n();
	const inputRef = useRef<HTMLInputElement>(null);
	const createInputRef = useRef<HTMLInputElement>(null);
	const [query, setQuery] = useState('');
	// 当前高亮行
	const [selected, setSelected] = useState(0);
	// 新建分支输入是否展开
	const [createOpen, setCreateOpen] = useState(false);
	// 新建分支提交中（防止重复创建）
	const [creating, setCreating] = useState(false);
	// 聚焦回调引用（避免重复聚焦）
	const onNewFocusedRef = useRef(onNewFocused);
	onNewFocusedRef.current = onNewFocused;

	// 过滤分支
	const filtered = useMemo(() => {
		const keyword = query.trim().toLowerCase();
		if (!keyword) {
			return [...branches];
		}
		return branches.filter((name) => name.toLowerCase().includes(keyword));
	}, [branches, query]);

	// 打开时重置搜索与高亮并聚焦搜索框
	useEffect(() => {
		if (!open) {
			setQuery('');
			setSelected(0);
			setCreateOpen(false);
			return;
		}
		const id = requestAnimationFrame(() => inputRef.current?.focus());
		return () => cancelAnimationFrame(id);
	}, [open]);

	// 搜索结果变化时收起越界高亮
	useEffect(() => {
		setSelected((prev) => Math.min(prev, Math.max(filtered.length - 1, 0)));
	}, [filtered.length]);

	// 新建输入展开或收到聚焦信号时聚焦
	useEffect(() => {
		if (!open || !createOpen) {
			return;
		}
		const id = requestAnimationFrame(() => createInputRef.current?.focus());
		return () => cancelAnimationFrame(id);
	}, [open, createOpen, focusNewToken]);

	// 消费外部聚焦信号
	useEffect(() => {
		if (!open || !focusNewToken) {
			return;
		}
		setCreateOpen(true);
		onNewFocusedRef.current?.();
	}, [open, focusNewToken]);

	/** 选中分支并关闭 */
	const choose = useCallback(
		(name: string) => {
			if (busy) {
				return;
			}
			onSelect(name);
		},
		[busy, onSelect],
	);

	/** 搜索框键盘导航 */
	const handleKeyDown = useCallback(
		(event: ReactKeyboardEvent<HTMLInputElement>) => {
			if (keyboardDisabled) {
				return;
			}
			if (event.key === 'Escape') {
				event.preventDefault();
				if (createOpen) {
					setCreateOpen(false);
					return;
				}
				onClose();
				return;
			}
			if (createOpen) {
				return;
			}
			if (event.key === 'ArrowDown') {
				event.preventDefault();
				setSelected((prev) => Math.min(prev + 1, Math.max(filtered.length - 1, 0)));
				return;
			}
			if (event.key === 'ArrowUp') {
				event.preventDefault();
				setSelected((prev) => Math.max(prev - 1, 0));
				return;
			}
			if (event.key === 'Enter') {
				event.preventDefault();
				const target = filtered[selected];
				if (target) {
					choose(target);
				}
			}
		},
		[choose, createOpen, filtered, keyboardDisabled, onClose, selected],
	);

	/** 提交新建分支 */
	const handleCreateKeyDown = useCallback(
		(event: ReactKeyboardEvent<HTMLInputElement>) => {
			if (event.key === 'Escape') {
				event.preventDefault();
				setCreateOpen(false);
				return;
			}
			if (event.key === 'Enter') {
				event.preventDefault();
				if (creating) {
					return;
				}
				setCreating(true);
				void Promise.resolve(onNewSubmit?.()).finally(() => {
					setCreating(false);
				});
			}
		},
		[creating, onNewSubmit],
	);

	if (!open) {
		return null;
	}

	const placeholder = t('scm.branchQuickPick.placeholder');

	return createPortal(
		<div className="ref-quick-open-backdrop" role="presentation" onMouseDown={onClose}>
			<div
				className="ref-quick-open-panel"
				role="dialog"
				aria-label={t('scm.branchQuickPick.dialogAria')}
				onMouseDown={(event) => event.stopPropagation()}
			>
				<div className="ref-quick-open-input-wrap">
					<input
						ref={inputRef}
						type="text"
						className="ref-quick-open-input"
						placeholder={placeholder}
						aria-label={placeholder}
						value={query}
						onChange={(event) => {
							setQuery(event.target.value);
							setSelected(0);
						}}
						onKeyDown={handleKeyDown}
					/>
				</div>
				<div className="ref-quick-open-list-wrap">
					{loading ? (
						<div className="ref-quick-open-empty">{loadingLabel ?? t('common.loading')}</div>
					) : error ? (
						<div className="ref-quick-open-empty">{error}</div>
					) : filtered.length === 0 ? (
						<div className="ref-quick-open-empty">{t('scm.branchQuickPick.empty')}</div>
					) : (
						<div className="ref-quick-open-list" role="listbox" aria-label={t('scm.branchQuickPick.listAria')}>
							{filtered.map((name, index) => {
								const isCurrent = name === current;
								const isSelected = index === selected;
								if (renaming?.old === name) {
									return (
										<input
											key={name}
											type="text"
											className="ref-scm-quickpick-rename"
											value={renaming.draft}
											autoFocus
											onChange={(event) => onRenameChange?.(event.target.value)}
											onKeyDown={(event) => {
												if (event.key === 'Enter') {
													event.preventDefault();
													onRenameSubmit?.();
												} else if (event.key === 'Escape') {
													onRenameCancel?.();
												}
											}}
											onBlur={onRenameCancel}
										/>
									);
								}
								return (
									<button
										key={name}
										type="button"
										role="option"
										aria-selected={isSelected}
										className={`ref-quick-open-row ref-quick-open-row--action ${isSelected ? 'is-selected' : ''}`}
										onMouseEnter={() => setSelected(index)}
										onClick={() => choose(name)}
										onContextMenu={(event) => {
											if (!onContextMenu) {
												return;
											}
											event.preventDefault();
											onContextMenu(name, event);
										}}
									>
										<span className="ref-scm-quickpick-branch-icon" aria-hidden>
											<ScmCodicon name="repo" />
										</span>
										<span className="ref-quick-open-row-label">{name}</span>
										{isCurrent ? (
											<span className="ref-scm-quickpick-check" aria-label={t('scm.branchQuickPick.current')}>
												<ScmCodicon name="check" />
											</span>
										) : null}
									</button>
								);
							})}
						</div>
					)}
				</div>
				{onNewDraftChange && onNewSubmit ? (
					<div className="ref-scm-quickpick-footer">
						{createOpen ? (
							<input
								ref={createInputRef}
								type="text"
								className="ref-quick-open-input"
								placeholder={newPlaceholder ?? t('scm.branchQuickPick.newPlaceholder')}
								value={newDraft}
								onChange={(event) => onNewDraftChange(event.target.value)}
								onKeyDown={handleCreateKeyDown}
							/>
						) : (
							<button
								type="button"
								className="ref-scm-quickpick-create"
								disabled={busy || creating}
								onClick={() => setCreateOpen(true)}
							>
								{creating ? (
									<span className="ref-scmv-input-spin" aria-hidden />
								) : (
									<ScmCodicon name="add" />
								)}
								<span>{t('scm.branchQuickPick.create')}</span>
							</button>
						)}
					</div>
				) : null}
			</div>
		</div>,
		document.body,
	);
}
