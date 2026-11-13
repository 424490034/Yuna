/**
 * ExplorerInlineInput — 树内 inline 输入行（新建/重命名共用，状态由 useExplorerInlineEdit 持有）：
 * DOM 采用 mono inputbox 结构（.monaco-inputbox > .ibwrapper > input.input），
 * 交互 Enter/失焦提交、Escape 取消、F2 循环切换 主名段-全名段-扩展名段。
 */

import { useEffect, useRef, useCallback, useState, type KeyboardEvent } from 'react';
import styled from 'styled-components';
import { defaultT, useI18nOptional } from '../../i18n';
import { ExplorerFileIcon } from '../fileIcons';
import type { useExplorerInlineEdit } from '../useExplorerInlineEdit';
import { renameSelectRange } from '../nameValidation';

/** 缩进步进默认值（workbench.tree.indent 默认 8） */
const INDENT_STEP = 8;
/** 基础缩进（TreeRenderer.DefaultIndent = 8） */
const DEFAULT_INDENT = 8;

/** F2 选段三态（主名段 → 全名 → 扩展名段） */
type SelectPhase = 'prefix' | 'all' | 'suffix';

/** hook 产出类型（避免循环依赖，用 ReturnType 引用） */
type InlineEditState = ReturnType<typeof useExplorerInlineEdit>;

/** 输入行容器（行高 22 与树行一致；relative 供缩进引导线定位） */
const InlineRow = styled.div`
	position: relative;
	display: flex;
	align-items: center;
	height: 22px;
`;

/** 组件 props：inlineEdit hook 产出 + 行层级 + 主进程校验错误提示 */
export type ExplorerInlineInputProps = {
	state: InlineEditState;
	/** 行层级（根下第一层为 1；输入行缩进与所在层级一致） */
	depth: number;
	/** 主进程校验失败提示（非空时红框展示） */
	errorText?: string;
	/** 所在行的列表 key（写入 data-key：编辑期保持行身份，事件委托可定位回该行） */
	rowKey?: string;
	/** 每层缩进步进（与树行保持一致；缺省 8） */
	indentStep?: number;
};

/**
 * inline 输入行。
 * @param p state/depth/errorText/rowKey/indentStep
 */
export function ExplorerInlineInput({ state, depth, errorText, rowKey, indentStep = INDENT_STEP }: ExplorerInlineInputProps) {
	/** 翻译函数（无 Provider 时回退默认语言，便于独立渲染） */
	const t = useI18nOptional()?.t ?? defaultT;
	/** 编辑态快照 */
	const { edit, draftName, setDraftName, commit, cancel, inputRef, errorMessage } = state;
	/** F2 段循环状态（三态循环：主名段 → 全名 → 扩展名段） */
	const phaseRef = useRef<SelectPhase>('prefix');
	/** 防重复提交（失焦 + Enter 竞态） */
	const committedRef = useRef(false);
	/** 输入框聚焦态（驱动 .focused 类） */
	const [focused, setFocused] = useState(false);
	/** 最近一次聚焦时刻（初始焦点稳定窗判定：窗内且未输入的 blur 视为手势焦点抖动） */
	const focusAtRef = useRef(0);
	/** 是否已产生过用户输入（输入后 blur 归为用户主动操作） */
	const typedRef = useRef(false);
	/** 被动抖动重聚焦次数上限（防焦点循环） */
	const earlyBlurRetriesRef = useRef(0);
	/** 提交回调最新引用（卸载收尾读取，避免闭包过期） */
	const commitRef = useRef(commit);
	commitRef.current = commit;
	/** 图标预览是否目录态（新建文件夹/重命名目录条目） */
	const isDir = edit?.kind === 'new-dir' || (edit?.kind === 'rename' && edit.isDir);
	/** twistie 左内边距（与树行一致，步进取视图设置） */
	const indentSize = DEFAULT_INDENT + depth * indentStep;
	/** 引导线容器宽度 */
	const guideWidth = depth * indentStep;

	// 挂载后聚焦：重命名按文件三态初值（主名段）或目录全选，新建空值
	useEffect(() => {
		const el = inputRef.current;
		if (!el) {
			return undefined;
		}
		el.focus();
		focusAtRef.current = Date.now();
		typedRef.current = false;
		earlyBlurRetriesRef.current = 0;
		if (edit?.kind === 'rename') {
			if (isDir) {
				// 目录重命名直接全选，不参与 F2 三态循环
				el.setSelectionRange(0, edit.initial.length);
				phaseRef.current = 'all';
			} else {
				// 文件重命名默认选中主名段（不含扩展名），下一次 F2 切全名
				const range = renameSelectRange(edit.initial, 'base');
				el.setSelectionRange(range.start, range.end);
				phaseRef.current = 'prefix';
			}
		}
		return () => el.blur();
	}, [edit, inputRef, isDir]);

	/**
	 * 失焦处理：按 Enter 语义提交（滚动离开编辑行时不丢失用户输入），仅 Esc 显式取消。
	 * 初始焦点稳定窗（聚焦后 350ms 内且未输入任何字符）内的 blur 视为同手势焦点重排
	 * （菜单卸载、浏览器默认聚焦行为导致的抖动）：重新聚焦一次，防编辑框闪现即逝。
	 */
	const handleBlur = useCallback(() => {
		setFocused(false);
		const isEarlyJitter =
			!typedRef.current && Date.now() - focusAtRef.current < 350 && earlyBlurRetriesRef.current < 2;
		if (isEarlyJitter) {
			earlyBlurRetriesRef.current += 1;
			const el = inputRef.current;
			if (el) {
				// info 下一帧重聚焦：等本手势的默认焦点行为结束，避免聚焦被再次抢走
				requestAnimationFrame(() => {
					if (inputRef.current === el) {
						el.focus();
					}
				});
			}
			return;
		}
		// 滚动离开编辑行（虚拟列表卸载）等项目失焦：按 Enter 语义提交，而非静默取消
		if (!committedRef.current) {
			committedRef.current = true;
			commit();
		}
	}, [commit, inputRef]);

	// 卸载收尾：虚拟列表滚动离开导致行被移除时，按 Enter 语义提交（Esc 已置位则跳过）
	useEffect(() => {
		return () => {
			if (!committedRef.current) {
				committedRef.current = true;
				commitRef.current();
			}
		};
	}, []);

	/** 按段应用选中范围（prefix=主名段 / all=全名 / suffix=扩展名段） */
	const applySelection = useCallback(
		(phase: SelectPhase) => {
			const el = inputRef.current;
			if (!el) {
				return;
			}
			if (phase === 'all') {
				el.setSelectionRange(0, draftName.length);
				return;
			}
			const range = renameSelectRange(draftName, phase === 'suffix' ? 'ext' : 'base');
			el.setSelectionRange(range.start, range.end);
		},
		[draftName, inputRef],
	);

	/** F2 段循环选择：主名段 → 全名 → 扩展名段 → 主名段（目录不响应） */
	const cycleSelection = useCallback(() => {
		if (isDir) {
			return;
		}
		const next: SelectPhase = phaseRef.current === 'prefix' ? 'all' : phaseRef.current === 'all' ? 'suffix' : 'prefix';
		phaseRef.current = next;
		applySelection(next);
	}, [isDir, applySelection]);

	/** 键盘分派：Enter 提交 / Escape 取消 / F2 段循环 */
	const handleKeyDown = useCallback(
		(e: KeyboardEvent<HTMLInputElement>) => {
			if (e.key === 'Enter') {
				e.preventDefault();
				if (!committedRef.current) {
					committedRef.current = true;
					commit();
				}
				return;
			}
			if (e.key === 'Escape') {
				e.preventDefault();
				e.stopPropagation();
				// 显式取消优先：阻止随后卸载触发的失焦提交
				committedRef.current = true;
				cancel();
				return;
			}
			if (e.key === 'F2') {
				e.preventDefault();
				cycleSelection();
			}
		},
		[commit, cancel, cycleSelection],
	);

	/** 显示名（图标预览用；新建空值时按通用文件名渲染） */
	const previewName = draftName || 'file';
	/** 错误文案（hook 错误优先，其次外部 errorText） */
	const shownError = errorMessage || errorText;

	return (
		<InlineRow className="explorer-inline-row yuna-row-edited" role="treeitem" aria-level={depth + 1} data-testid="explorer-inline-input" data-key={rowKey}>
			<div className="monaco-tl-indent" style={{ width: guideWidth }} />
			<div className="monaco-tl-twistie" style={{ paddingLeft: indentSize }} />
			<div className="monaco-tl-contents">
				<div className="explorer-item monaco-icon-label explorer-item-edited">
					<span className="explorer-file-icon">
						<ExplorerFileIcon fileName={previewName} isDirectory={isDir} />
					</span>
					<div className={focused ? 'monaco-inputbox focused' : 'monaco-inputbox idle'}>
						<div className="ibwrapper">
							<input
								ref={inputRef}
								className="input"
								value={draftName}
								spellCheck={false}
								aria-label={t('explorer.inlineInputLabel')}
								onChange={(e) => {
									typedRef.current = true;
									setDraftName(e.target.value);
								}}
								onKeyDown={handleKeyDown}
								onFocus={() => setFocused(true)}
								onBlur={handleBlur}
							/>
						</div>
					</div>
				</div>
			</div>
			{shownError ? <span className="monaco-inputbox-message">{shownError}</span> : null}
		</InlineRow>
	);
}
