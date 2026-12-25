/**
 * SCM 提交信息输入框：Monaco 轻量编辑器 + 生成按钮 + 校验提示。
 * 键盘行为与编辑器一致：Ctrl/Cmd+Enter 提交，Esc 清除校验/内容，Alt/首末行方向键浏览历史。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as monaco from 'monaco-editor';
import { useI18n } from '../../../i18n';
import { ScmCodicon } from './ScmCodicon';

/** 提交信息校验级别与文案 */
export interface ScmCommitValidation {
	/** 提示级别 */
	severity: 'info' | 'warning' | 'error';
	/** 已本地化的提示文本 */
	message: string;
}

/** 提交信息输入框属性 */
export interface ScmCommitInputProps {
	/** 当前提交信息（受控） */
	value: string;
	/** 输入变化回调 */
	onChange: (value: string) => void;
	/** 提交回调（Ctrl/Cmd+Enter 或父层触发） */
	onCommit: () => void;
	/** 当前分支名（用于占位文案） */
	branch: string;
	/** 是否禁用输入 */
	disabled: boolean;
	/** 是否正在提交等忙碌状态 */
	busy: boolean;
	/** 是否正在生成提交信息 */
	generating?: boolean;
	/** 生成提交信息回调；缺省时不渲染生成按钮 */
	onGenerate?: () => void;
	/** 当前校验提示；父层控制其生命周期 */
	validation?: ScmCommitValidation | null;
	/** 清除校验回调（Esc 时触发） */
	onClearValidation?: () => void;
	/** 最小显示行数（默认 1） */
	minLineCount?: number;
	/** 最大显示行数（默认 10） */
	maxLineCount?: number;
	/** 编辑器字号（默认 13） */
	fontSize?: number;
	/** 占位文案 i18n key；缺省按分支自动选择 */
	placeholderKey?: string;
	/** 浏览上一条历史提交信息 */
	onHistoryPrevious?: () => void;
	/** 浏览下一条历史提交信息 */
	onHistoryNext?: () => void;
}

/** 最新回调集合（编辑器只创建一次，事件内读取最新值） */
interface CommitInputCallbacks {
	/** 输入变化 */
	onChange: (value: string) => void;
	/** 提交 */
	onCommit: () => void;
	/** 清除校验 */
	onClearValidation?: () => void;
	/** 上一条历史 */
	onHistoryPrevious?: () => void;
	/** 下一条历史 */
	onHistoryNext?: () => void;
}

/** 最新运行状态（键盘处理读取） */
interface CommitInputState {
	/** 当前校验 */
	validation: ScmCommitValidation | null;
	/** 是否禁用 */
	disabled: boolean;
	/** 是否忙碌 */
	busy: boolean;
}

/** 尺寸与字号快照（创建后的事件处理复用） */
interface CommitInputLayout {
	/** 最小行数 */
	minLineCount: number;
	/** 最大行数 */
	maxLineCount: number;
	/** 行高 */
	lineHeight: number;
	/** 字号 */
	fontSize: number;
}

/** 判断是否 macOS（决定占位文案里的快捷键标签） */
function detectMac(): boolean {
	if (typeof navigator === 'undefined') {
		return false;
	}
	const platform = navigator.platform ?? '';
	const ua = navigator.userAgent ?? '';
	return /Mac|iPhone|iPod|iPad/i.test(platform) || /Mac OS X/i.test(ua);
}

/** 建议浮层是否可见（可见时 Escape 交给建议控件处理） */
function isSuggestVisible(host: HTMLElement): boolean {
	return host.querySelector('.suggest-widget.visible') !== null;
}

/** 校验提示的级别样式类 */
function severityClass(severity: ScmCommitValidation['severity']): string {
	return `ref-scmv-validation is-${severity}`;
}

/** 读取主题界面字体：提交框沿用 UI 字体，避免与占位提示字体不一致 */
function readUiFontFamily(): string {
	if (typeof document === 'undefined') {
		return 'inherit';
	}
	const value = getComputedStyle(document.documentElement).getPropertyValue('--void-ui-font-family').trim();
	return value || 'inherit';
}

/** SCM 提交信息输入框 */
export function ScmCommitInput({
	value,
	onChange,
	onCommit,
	branch,
	disabled,
	busy,
	generating = false,
	onGenerate,
	validation = null,
	onClearValidation,
	minLineCount = 1,
	maxLineCount = 10,
	fontSize = 13,
	placeholderKey,
	onHistoryPrevious,
	onHistoryNext,
}: ScmCommitInputProps) {
	const { t } = useI18n();
	// 编辑器宿主节点
	const hostRef = useRef<HTMLDivElement | null>(null);
	// 编辑器实例
	const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
	// Monaco 创建失败（服务覆盖未就绪）时降级为原生文本框，避免整页白屏
	const [editorFailed, setEditorFailed] = useState(false);
	// info 官方服务图终态标记：未落定前不创建编辑器（防服务集合被桩冻结）
	const [serviceGraphReady, setServiceGraphReady] = useState(false);
	// 行高（随字号变化）
	const lineHeight = useMemo(() => Math.round(fontSize * 1.5), [fontSize]);
	// 是否 macOS
	const isMac = useMemo(detectMac, []);
	// 快捷键标签
	const shortcut = isMac ? 'Cmd+Enter' : 'Ctrl+Enter';
	// 占位文案
	const placeholder = useMemo(() => {
		const autoKey = branch ? 'scm.inputPlaceholder' : 'scm.inputPlaceholderNoBranch';
		return t(placeholderKey ?? autoKey, { key: shortcut, branch });
	}, [t, placeholderKey, branch, shortcut]);

	// 最新回调快照
	const callbacksRef = useRef<CommitInputCallbacks>({ onChange, onCommit, onClearValidation, onHistoryPrevious, onHistoryNext });
	callbacksRef.current = { onChange, onCommit, onClearValidation, onHistoryPrevious, onHistoryNext };
	// 最新状态快照
	const stateRef = useRef<CommitInputState>({ validation, disabled, busy });
	stateRef.current = { validation, disabled, busy };
	// 占位文案快照（创建时读取，后续由 updateOptions 同步）
	const placeholderRef = useRef(placeholder);
	placeholderRef.current = placeholder;
	// 外部值快照（区分编辑器内改动与外部回写）
	const valueRef = useRef(value);
	valueRef.current = value;
	// 布局参数快照
	const layoutRef = useRef<CommitInputLayout>({ minLineCount, maxLineCount, lineHeight, fontSize });
	layoutRef.current = { minLineCount, maxLineCount, lineHeight, fontSize };

	/** 按模型行数计算高度并同步编辑器布局 */
	const applyHeight = useCallback((target?: monaco.editor.IStandaloneCodeEditor | null) => {
		const editor = target ?? editorRef.current;
		const host = hostRef.current;
		if (!editor || !host) {
			return;
		}
		const lineCount = editor.getModel()?.getLineCount() ?? 1;
		const { minLineCount: min, maxLineCount: max, lineHeight: lh } = layoutRef.current;
		const minHeight = min * lh + 4;
		const maxHeight = max * lh + 4;
		// info 与 VS Code SCM 输入框一致：按内容高度夹取，换行后的真实高度也参与计算
		const contentHeight =
			typeof editor.getContentHeight === 'function'
				? editor.getContentHeight() + 4
				: lineCount * lh + 4;
		const height = Math.min(maxHeight, Math.max(minHeight, contentHeight));
		// 动态高度只能写内联尺寸，静态外观仍由样式类承担
		host.style.height = `${height}px`;
		editor.layout({ width: host.clientWidth, height });
	}, []);

	/** 创建编辑器并绑定内容、键盘与尺寸监听（仅执行一次） */
	useEffect(() => {
		const host = hostRef.current;
		if (!host || editorFailed || !serviceGraphReady) {
			return;
		}
		const initial = layoutRef.current;
		let editor: monaco.editor.IStandaloneCodeEditor;
		try {
			editor = monaco.editor.create(host, {
				value: valueRef.current,
				language: 'plaintext',
				placeholder: placeholderRef.current,
				ariaLabel: placeholderRef.current,
				automaticLayout: false,
				// info 关闭富文本悬浮/链接/内联提示，避免缺失 Markdown 服务时选区崩溃
				hover: { enabled: false },
				links: false,
				colorDecorators: false,
				inlineSuggest: { enabled: false },
				codeLens: false,
				occurrencesHighlight: 'off',
				selectionHighlight: false,
				quickSuggestions: false,
				suggestOnTriggerCharacters: false,
				contextmenu: true,
				fixedOverflowWidgets: true,
				minimap: { enabled: false },
				lineNumbers: 'off',
				lineNumbersMinChars: 0,
				lineDecorationsWidth: 6,
				folding: false,
				glyphMargin: false,
				scrollBeyondLastLine: false,
				wordWrap: 'on',
				wrappingIndent: 'none',
				wrappingStrategy: 'advanced',
				renderWhitespace: 'none',
				renderLineHighlight: 'none',
				overviewRulerLanes: 0,
				overviewRulerBorder: false,
				hideCursorInOverviewRuler: true,
				selectOnLineNumbers: false,
				scrollbar: {
					vertical: 'hidden',
					horizontal: 'hidden',
					alwaysConsumeMouseWheel: false,
				},
				acceptSuggestionOnEnter: 'smart',
				dragAndDrop: true,
				dropIntoEditor: { enabled: true },
				formatOnType: true,
				guides: { indentation: false },
				defaultColorDecorators: 'never',
				allowVariableLineHeights: false,
				allowVariableFonts: false,
				fontSize: initial.fontSize,
				lineHeight: initial.lineHeight,
				fontFamily: readUiFontFamily(),
				padding: { top: 2, bottom: 2 },
				readOnly: stateRef.current.disabled || stateRef.current.busy,
			});
		} catch {
			// info 扩展宿主/Monaco 服务覆盖未就绪时降级为原生文本框，防止整页白屏
			setEditorFailed(true);
			return;
		}
		editorRef.current = editor;
		applyHeight(editor);

		// 内容变化：更新占位显隐、重算高度并向外回传
		const contentSub = editor.onDidChangeModelContent(() => {
			const next = editor.getModel()?.getValue() ?? '';
			applyHeight(editor);
			if (next !== valueRef.current) {
				callbacksRef.current.onChange(next);
			}
		});
		// info 换行导致内容高度变化时同步布局
		const contentSizeSub = editor.onDidContentSizeChange((event) => {
			if (event.contentHeightChanged) {
				applyHeight(editor);
			}
		});

		// 键盘兜底：Esc、Alt+上下、首末行上下方向键
		const keySub = editor.onKeyDown((event) => {
			const current = stateRef.current;
			const suggestVisible = isSuggestVisible(host);
			if (suggestVisible || current.disabled || current.busy) {
				return;
			}
			const key = event.keyCode;
			const hasCommandModifier = event.ctrlKey || event.metaKey;
			if (key === monaco.KeyCode.Escape) {
				event.preventDefault();
				if (current.validation) {
					callbacksRef.current.onClearValidation?.();
				} else if ((editor.getModel()?.getValue() ?? '') !== '') {
					callbacksRef.current.onChange('');
				}
				return;
			}
			// Alt+上下浏览提交历史（直接处理，避免系统级按键被命令服务吞掉）
			if (event.altKey && !event.shiftKey && !hasCommandModifier) {
				if (key === monaco.KeyCode.UpArrow) {
					event.preventDefault();
					callbacksRef.current.onHistoryPrevious?.();
					return;
				}
				if (key === monaco.KeyCode.DownArrow) {
					event.preventDefault();
					callbacksRef.current.onHistoryNext?.();
					return;
				}
			}
			if (event.shiftKey || event.altKey || hasCommandModifier) {
				return;
			}
			if (key !== monaco.KeyCode.UpArrow && key !== monaco.KeyCode.DownArrow) {
				return;
			}
			const selection = editor.getSelection();
			const position = editor.getPosition();
			const lineCount = editor.getModel()?.getLineCount() ?? 1;
			if (!selection || !selection.isEmpty() || !position) {
				return;
			}
			if (key === monaco.KeyCode.UpArrow && position.lineNumber === 1 && callbacksRef.current.onHistoryPrevious) {
				event.preventDefault();
				callbacksRef.current.onHistoryPrevious();
			} else if (key === monaco.KeyCode.DownArrow && position.lineNumber === lineCount && callbacksRef.current.onHistoryNext) {
				event.preventDefault();
				callbacksRef.current.onHistoryNext();
			}
		});

		// 提交快捷键
		editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => {
			if (stateRef.current.disabled || stateRef.current.busy) {
				return;
			}
			callbacksRef.current.onCommit();
		});

		// 宽度变化时重新布局（高度由行数决定）
		const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => applyHeight());
		observer?.observe(host);

		return () => {
			observer?.disconnect();
			contentSub.dispose();
			contentSizeSub.dispose();
			keySub.dispose();
			editor.dispose();
			editorRef.current = null;
		};
	}, [applyHeight, editorFailed, serviceGraphReady]);

	// info 等官方 initialize 终态后再创建编辑器；订阅语义保证 failed 迟到落定后仍会放行
	useEffect(() => {
		let unsubscribe: (() => void) | null = null;
		let disposed = false;
    void import('../../../../../ide/src/features/yuna/extensions/monacoServiceGraphReady').then((mod) => {
			if (disposed) {
				return;
			}
			unsubscribe = mod.subscribeMonacoServiceGraphReady((ok) => setServiceGraphReady(ok));
		});
		return () => {
			disposed = true;
			unsubscribe?.();
		};
	}, []);

	/** 同步字号、行高与只读状态 */
	useEffect(() => {
		const editor = editorRef.current;
		if (!editor) {
			return;
		}
		editor.updateOptions({
			fontSize,
			lineHeight,
			readOnly: disabled || busy,
			placeholder,
			ariaLabel: placeholder,
		});
		applyHeight();
	}, [fontSize, lineHeight, disabled, busy, applyHeight, placeholder]);

	/** 外部值变化时写回模型（等值时不重置光标） */
	useEffect(() => {
		const editor = editorRef.current;
		const model = editor?.getModel();
		if (!model || model.getValue() === value) {
			return;
		}
		model.setValue(value);
		applyHeight(editor);
	}, [value, applyHeight]);

	/** 行数或尺寸配置变化时重算高度 */
	useEffect(() => {
		applyHeight();
	}, [applyHeight, value, lineHeight, minLineCount, maxLineCount]);

	return (
		<div className="ref-scmv-input-row">
			<div className="ref-scmv-input-main">
				<div className="ref-scmv-input-field">
					{editorFailed ? (
						<textarea
							className="ref-scmv-input-fallback"
							value={value}
							placeholder={placeholder}
							aria-label={placeholder}
							disabled={disabled || busy}
							onChange={(event) => onChange(event.target.value)}
							onKeyDown={(event) => {
								if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
									event.preventDefault();
									if (!disabled && !busy) {
										onCommit();
									}
									return;
								}
								if (event.key === 'Escape') {
									if (validation) {
										onClearValidation?.();
									} else if (value !== '') {
										onChange('');
									}
								}
							}}
						/>
					) : (
						<div ref={hostRef} className="ref-scmv-input" aria-busy={busy || undefined} />
					)}
				</div>
				{validation ? (
					<div className={severityClass(validation.severity)} role="status">
						{validation.message}
					</div>
				) : null}
			</div>
			{onGenerate ? (
				<div className="ref-scmv-input-toolbar">
					<button
						type="button"
						className="ref-scmv-input-gen"
						title={t('scm.input.generate')}
						aria-label={t('scm.input.generate')}
						disabled={disabled || busy || generating}
						onClick={onGenerate}
					>
						{generating ? (
							<span className="ref-scmv-input-spin" aria-hidden="true" />
						) : (
							<ScmCodicon name="sparkle" className="ref-scmv-input-gen-icon" />
						)}
					</button>
				</div>
			) : null}
		</div>
	);
}
