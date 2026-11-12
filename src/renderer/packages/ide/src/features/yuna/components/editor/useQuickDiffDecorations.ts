/**
 * useQuickDiffDecorations — 编辑器行级快速差异装饰（版本库 HEAD 与工作区内容）。
 * 打开文件时拉取 HEAD 原文，随编辑内容防抖重算并刷新 Monaco 行装饰；
 * 保存（dirty 转 false）后重新拉取原文，保证差异基线最新。
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { editor as MonacoEditorNS } from 'monaco-editor';
import { computeQuickDiff, type QuickDiffLineChange } from './quickDiff';

/** yunaShell API 类型（与渲染层 Window['yunaShell'] 一致） */
type Shell = NonNullable<Window['yunaShell']>;

/** 单文件最大字节数（超出跳过装饰） */
const MAX_FILE_BYTES = 1024 * 1024;

/** 内容变更后的重算防抖时长（毫秒） */
const RECOMPUTE_DEBOUNCE_MS = 250;

/** Monaco OverviewRulerLane.Full */
const OVERVIEW_RULER_FULL = 7;

/** 二进制判定前缀长度（NUL 字节探测） */
const BINARY_PROBE_CHARS = 8000;

/** useQuickDiffDecorations 入参 */
export interface UseQuickDiffDecorationsParams {
	/** 目标编辑器实例（未挂载时传 null） */
	editor: MonacoEditorNS.IStandaloneCodeEditor | null;
	/** 当前文件相对路径（posix 分隔） */
	rel: string;
	/** 当前 tab 归属根键 */
	rootKey: string;
	/** 是否启用快速差异装饰（只读 / diff / 预览模式应关闭） */
	enabled: boolean;
	/** 壳体 API（缺失时不发起请求） */
	shell: Shell | undefined;
	/** 当前 tab 是否存在未保存修改（保存后由 true 转 false 触发重拉基线） */
	isDirty?: boolean;
}

/** useQuickDiffDecorations 返回值 */
export interface UseQuickDiffDecorationsResult {
	/** 是否正在拉取原文 */
	loading: boolean;
	/** 当前行级变更列表 */
	changes: QuickDiffLineChange[];
}

/** 文本是否包含 NUL 字节（二进制文件跳过装饰） */
function isBinaryText(text: string): boolean {
	return text.slice(0, BINARY_PROBE_CHARS).includes('\0');
}

/** 读取编辑器所在主题的 CSS 变量颜色（缺失时返回空串） */
function readThemeColor(editor: MonacoEditorNS.IStandaloneCodeEditor, name: string): string {
	// 非浏览器环境或无 DOM 节点：不注入颜色
	if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
		return '';
	}
	const host = editor.getDomNode();
	if (!host) {
		return '';
	}
	return window.getComputedStyle(host).getPropertyValue(name).trim();
}

/**
 * 行级快速差异装饰 hook。
 * HEAD 原文按 (rel, rootKey, isDirty) 重新拉取；内容编辑仅做本地重算。
 */
export function useQuickDiffDecorations(params: UseQuickDiffDecorationsParams): UseQuickDiffDecorationsResult {
	const { editor, rel, rootKey, enabled, shell, isDirty = false } = params;
	// 拉取中状态（供调用方展示）
	const [loading, setLoading] = useState(false);
	// 当前变更列表（供调用方读取）
	const [changes, setChanges] = useState<QuickDiffLineChange[]>([]);
	// 编辑器实例实时引用（装饰应用闭包读最新实例）
	const editorRef = useRef<MonacoEditorNS.IStandaloneCodeEditor | null>(editor);
	editorRef.current = editor;
	// HEAD 原文缓存（内容编辑时复用；null 表示不可用/二进制）
	const originalRef = useRef<string | null>(null);
	// 请求序号（快速切换文件只采纳最后一次结果）
	const seqRef = useRef(0);
	// 装饰集合句柄（重建前先清理）
	const collectionRef = useRef<MonacoEditorNS.IEditorDecorationsCollection | null>(null);

	/** 清除装饰与变更列表 */
	const clear = useCallback(() => {
		collectionRef.current?.clear();
		collectionRef.current = null;
		setChanges([]);
	}, []);

	/** 按变更列表重建 Monaco 行装饰（gutter 标记 + overview ruler） */
	const applyChanges = useCallback((list: QuickDiffLineChange[]) => {
		const ed = editorRef.current;
		const model = ed?.getModel();
		// 实例或模型未就绪：仅记录变更列表
		if (!ed || !model) {
			setChanges(list);
			return;
		}
		const lineCount = model.getLineCount();
		const addedColor = readThemeColor(ed, '--void-git-added');
		const modifiedColor = readThemeColor(ed, '--void-git-modified');
		const deletedColor = readThemeColor(ed, '--void-git-deleted');
		const decos: MonacoEditorNS.IModelDeltaDecoration[] = [];
		for (const change of list) {
			// 行号均落在新文坐标（删除行使用删除位置锚点行）
			const line = change.modifiedLine;
			// 行号缺失或越界：跳过（删除标记锚点可能落在末行之后）
			if (line == null || line < 1 || line > lineCount) {
				continue;
			}
			const color = change.kind === 'added' ? addedColor : change.kind === 'modified' ? modifiedColor : deletedColor;
			decos.push({
				range: { startLineNumber: line, startColumn: 1, endLineNumber: line, endColumn: 1 },
				options: {
					isWholeLine: true,
					marginClassName: `ref-quick-diff-gutter ref-quick-diff-gutter--${change.kind}`,
					// 主题变量缺失时不绘制 overview ruler
					...(color ? { overviewRuler: { color, position: OVERVIEW_RULER_FULL } } : {}),
					stickiness: 1,
				},
			});
		}
		collectionRef.current?.clear();
		collectionRef.current = ed.createDecorationsCollection(decos);
		setChanges(list);
	}, []);

	// 文件 / 根键 / 保存状态变化：重新拉取 HEAD 原文并重算
	useEffect(() => {
		const normalized = rel.trim().replace(/\\/g, '/');
		const model = editor?.getModel();
		// 未启用或缺少必要上下文：清空并复位
		if (!enabled || !shell || !editor || !model || !normalized) {
			seqRef.current += 1;
			originalRef.current = null;
			clear();
			setLoading(false);
			return undefined;
		}
		const seq = ++seqRef.current;
		setLoading(true);
		void (async () => {
			// 原文初值：未跟踪文件按空内容处理（整文件视为新增）
			let original = '';
			let binary = false;
			try {
				const result = (await shell.invoke('git:showFile', 'HEAD', normalized, rootKey || 'main')) as {
					ok?: boolean;
					content?: string;
					isBinary?: boolean;
				};
				if (result?.isBinary === true) {
					binary = true;
				} else if (result?.ok !== false && typeof result?.content === 'string') {
					original = result.content;
				}
			} catch {
				// 请求失败：按空原文降级（不阻塞编辑）
				original = '';
			}
			// 已有更新请求返回：丢弃本次结果
			if (seq !== seqRef.current) {
				return;
			}
			setLoading(false);
			// 二进制/超大文件：跳过装饰
			if (binary || original.length > MAX_FILE_BYTES) {
				originalRef.current = null;
				clear();
				return;
			}
			const value = editor.getModel()?.getValue() ?? '';
			if (value.length > MAX_FILE_BYTES || isBinaryText(value)) {
				originalRef.current = null;
				clear();
				return;
			}
			// 行数超限：交由纯计算函数返回粗粒度标记
			originalRef.current = original;
			applyChanges(computeQuickDiff(original, value));
		})();
		return () => {
			// 依赖变化即失效当前请求
			seqRef.current += 1;
		};
	}, [editor, enabled, shell, rel, rootKey, isDirty, clear, applyChanges]);

	// 编辑器内容变化：防抖后基于缓存原文重算
	useEffect(() => {
		if (!editor || !enabled) {
			return undefined;
		}
		let timer: number | null = null;
		/** 基于缓存原文重算当前差异 */
		const recompute = (): void => {
			timer = null;
			const original = originalRef.current;
			// 原文不可用（未拉取/二进制/超大）：跳过
			if (original === null) {
				return;
			}
			const model = editor.getModel();
			const value = model?.getValue() ?? '';
			if (value.length > MAX_FILE_BYTES || isBinaryText(value)) {
				clear();
				return;
			}
			applyChanges(computeQuickDiff(original, value));
		};
		const contentSub = editor.onDidChangeModelContent(() => {
			if (timer != null) {
				window.clearTimeout(timer);
			}
			timer = window.setTimeout(recompute, RECOMPUTE_DEBOUNCE_MS);
		});
		const modelSub = editor.onDidChangeModel(() => {
			// 模型切换：取消待执行重算并清空（由外层文件变化重新拉取）
			if (timer != null) {
				window.clearTimeout(timer);
				timer = null;
			}
			originalRef.current = null;
			clear();
		});
		return () => {
			contentSub.dispose();
			modelSub.dispose();
			if (timer != null) {
				window.clearTimeout(timer);
			}
		};
	}, [editor, enabled, clear, applyChanges]);

	// 卸载清理：移除装饰句柄
	useEffect(
		() => () => {
			collectionRef.current?.clear();
			collectionRef.current = null;
		},
		[]
	);

	return { loading, changes };
}
