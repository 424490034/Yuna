import { useCallback, useEffect, useRef } from 'react';
import type { editor as MonacoEditorNS } from 'monaco-editor';

/** yunaShell API 类型（与渲染层 Window['yunaShell'] 一致） */
type Shell = NonNullable<Window['yunaShell']>;

/** blame 行条目（与主进程 BlameLine 契约一致） */
interface BlameLineEntry {
	line: number;
	hash: string;
	author: string;
	date: number;
	summary: string;
	content: string;
}

/** 行尾短标的显示上限（author + summary 合计字符） */
const BLAME_TAG_MAX_CHARS = 42;

/** 日期格式化（unix 秒 → YYYY-MM-DD） */
const formatDate = (ts: number): string => {
	if (!ts) {
		return '';
	}
	const d = new Date(ts * 1000);
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** 短标文本截断（保尾省略号） */
function shortenTag(author: string, summary: string): string {
	const raw = `${author}: ${summary}`.replace(/\s+/g, ' ').trim();
	return raw.length > BLAME_TAG_MAX_CHARS ? `${raw.slice(0, BLAME_TAG_MAX_CHARS - 1)}…` : raw;
}

type Params = {
	shell: Shell | undefined;
	/** Monaco 编辑器实例 ref（AppMainWorkspace 的 monacoEditorRef） */
	editorRef: React.MutableRefObject<MonacoEditorNS.IStandaloneCodeEditor | null>;
	/** 编辑器挂载计数（mount 后触发装饰应用） */
	mountedTick: number;
	/** 当前激活文件 rel（空 = 无文件） */
	filePath: string;
	/** 当前 tab 的 rootKey（主项目 'main'） */
	rootKey: string;
	/** 设置开关（编辑器设置 blameEnabled） */
	enabled: boolean;
	/** 内容修订信号：dirty=false（打开/保存后）时重拉 blame；dirty 期间保留旧装饰 */
	isDirty: boolean;
};

/**
 * blame 行尾注释（作者与摘要短标）：
 * 编辑器打开文件时经 git:blame 加载行归属，在行尾注入 `作者: 摘要` 短标
 * （Monaco injected text after），悬停显示完整提交信息；保存后重拉刷新。
 */
export function useBlameGutter(params: Params) {
	const { shell, editorRef, mountedTick, filePath, rootKey, enabled, isDirty } = params;
	// 装饰集合（createDecorationsCollection 句柄；清理用 clear）
	const collectionRef = useRef<MonacoEditorNS.IEditorDecorationsCollection | null>(null);
	// 请求序号（文件快速切换时仅采纳最后一次结果）
	const loadSeqRef = useRef(0);

	/** 清除装饰 */
	const clear = useCallback(() => {
		collectionRef.current?.clear();
		collectionRef.current = null;
	}, []);

	/** 应用 blame 装饰（行尾 injected text + hover 完整信息；行数超界忽略） */
	const applyDecorations = useCallback((lines: BlameLineEntry[]) => {
		const ed = editorRef.current;
		const model = ed?.getModel();
		if (!ed || !model) {
			return;
		}
		const lineCount = model.getLineCount();
		const decos: MonacoEditorNS.IModelDeltaDecoration[] = [];
		for (const bl of lines) {
			if (bl.line < 1 || bl.line > lineCount) {
				continue;
			}
			const maxCol = model.getLineMaxColumn(bl.line);
			decos.push({
				range: { startLineNumber: bl.line, startColumn: maxCol, endLineNumber: bl.line, endColumn: maxCol },
				options: {
					after: { content: `  ${shortenTag(bl.author, bl.summary)}`, inlineClassName: 'ref-blame-tag' },
					hoverMessage: {
						value: [
							`**${bl.author}** · ${formatDate(bl.date)}`,
							'',
							bl.summary,
							'',
							`\`${bl.hash.slice(0, 8)}\``,
						].join('\n'),
					},
					stickiness: 1,
				},
			});
		}
		collectionRef.current?.clear();
		collectionRef.current = ed.createDecorationsCollection(decos);
	}, [editorRef]);

	// 文件/开关/dirty 边沿变化：重拉 blame 并应用（dirty 期间跳过保留旧装饰）
	useEffect(() => {
		const rel = filePath.trim().replace(/\\/g, '/');
		if (!shell || !enabled || !rel || isDirty) {
			clear();
			return;
		}
		const seq = ++loadSeqRef.current;
		void (async () => {
			const r = (await shell.invoke('git:blame', rel, rootKey || 'main')) as {
				ok?: boolean;
				lines?: BlameLineEntry[];
			};
			if (seq !== loadSeqRef.current) {
				return;
			}
			if (!r?.ok || !Array.isArray(r.lines) || r.lines.length === 0) {
				clear();
				return;
			}
			applyDecorations(r.lines);
		})();
		return () => {
			// 依赖变化即失效当前请求并清装饰（新结果回来重画）
			loadSeqRef.current += 1;
			clear();
		};
	}, [shell, enabled, filePath, rootKey, isDirty, mountedTick, clear, applyDecorations]);

	// 卸载清理
	useEffect(() => clear, [clear]);
}
