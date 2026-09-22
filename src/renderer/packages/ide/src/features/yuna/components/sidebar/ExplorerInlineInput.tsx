import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { FileTypeIcon } from '../common/fileTypeIcons';
import type { ExplorerInlineEdit } from './explorerTypes';

type Props = {
	edit: Exclude<ExplorerInlineEdit, null>;
	/** 输入行缩进（与所在层级树行一致） */
	indentPx: number;
	/** 提交（Enter/失焦） */
	onCommit: (value: string) => void;
	/** 取消（Escape） */
	onCancel: () => void;
	/** 主进程校验失败的错误提示（非空时红框展示） */
	errorText?: string;
};

/**
 * 树内 inline 输入行（与 VS Code 新建/重命名输入框交互一致）：
 * Enter 提交、Escape 取消、失焦提交、F2 循环切换 前缀-全名-后缀 选择段、
 * 输入名实时预览文件类型图标、多级路径（含 `/`）提示。
 */
export function ExplorerInlineInput({ edit, indentPx, onCommit, onCancel, errorText }: Props) {
	const isRename = edit.kind === 'rename';
	const initial = isRename ? edit.initial : '';
	const [value, setValue] = useState(initial);
	const inputRef = useRef<HTMLInputElement>(null);
	// 防重复提交（失焦 + Enter 竞态）
	const committedRef = useRef(false);

	// 挂载后聚焦：重命名全选名称；新建空值
	useEffect(() => {
		const el = inputRef.current;
		if (!el) {
			return undefined;
		}
		el.focus();
		if (isRename) {
			// info 重命名默认选中主名段（不含扩展名，与 VS Code 一致）
			const dot = initial.lastIndexOf('.');
			const end = dot > 0 ? dot : initial.length;
			el.setSelectionRange(0, end);
		}
		return () => el.blur();
	}, [isRename, initial]);

	/** F2 循环选择段：主名 → 全名 → 扩展名 → 主名（与 VS Code F2 行为一致） */
	const cycleSelection = () => {
		const el = inputRef.current;
		if (!el) {
			return;
		}
		const dot = value.lastIndexOf('.');
		const stemEnd = dot > 0 ? dot : value.length;
		const { selectionStart = 0, selectionEnd = 0 } = el;
		if (selectionStart === 0 && selectionEnd === stemEnd) {
			el.setSelectionRange(0, value.length);
		} else if (selectionStart === 0 && selectionEnd === value.length) {
			el.setSelectionRange(stemEnd, value.length);
		} else {
			el.setSelectionRange(0, stemEnd);
		}
	};

	const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
		if (e.key === 'Enter') {
			e.preventDefault();
			if (!committedRef.current) {
				committedRef.current = true;
				onCommit(value);
			}
			return;
		}
		if (e.key === 'Escape') {
			e.preventDefault();
			e.stopPropagation();
			onCancel();
			return;
		}
		if (e.key === 'F2') {
			e.preventDefault();
			cycleSelection();
		}
	};

	return (
		<div
			className={`ref-explorer-row ref-explorer-inline-row ${errorText ? 'has-error' : ''}`}
			style={{ paddingLeft: indentPx }}
			role="treeitem"
			aria-selected
		>
			<span className="ref-explorer-chevron-cell" aria-hidden />
			<span className="ref-explorer-icon-cell" aria-hidden>
				<FileTypeIcon fileName={value || 'file'} isDirectory={edit.kind === 'new-dir'} />
			</span>
			<input
				ref={inputRef}
				className="ref-explorer-inline-input"
				value={value}
				spellCheck={false}
				onChange={(e) => setValue(e.target.value)}
				onKeyDown={handleKeyDown}
				onBlur={() => {
					if (!committedRef.current) {
						committedRef.current = true;
						onCommit(value);
					}
				}}
			/>
			{errorText ? <span className="ref-explorer-inline-error">{errorText}</span> : null}
		</div>
	);
}
