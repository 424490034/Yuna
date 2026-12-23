/**
 * 编辑器待定位区间（pendingReveal）纯逻辑：
 * 归一化（调用方传入行列的非法值回落）、钳制到模型实际行列数、
 * tab 池消费清除、以及对编辑器实例的单次定位应用（选区/滚动/行高亮装饰）。
 *
 * 与主流编辑器语义一致：目标选区随打开请求走（挂 tab 字段），由承载该文件的
 * 编辑器实例在模型就绪后消费一次，消费即清除；不再依赖全局单例 + 轮询。
 */

/** Monaco 编辑器实例最小面（仅定位消费所需方法，便于测试与解耦） */
export type PendingRevealEditorLike = {
	getModel: () => {
		getLineCount: () => number;
		getLineMaxColumn: (lineNumber: number) => number;
	} | null;
	setSelection: (selection: PendingRevealSelection) => void;
	revealRangeInCenterIfOutsideViewport: (selection: PendingRevealSelection) => void;
	setPosition: (position: { lineNumber: number; column: number }) => void;
	revealLineInCenter: (lineNumber: number) => void;
	deltaDecorations: (oldIds: string[], newItems: PendingRevealDecorationItem[]) => string[];
};

/** 定位选区（Monaco 1-based 行列） */
export type PendingRevealSelection = {
	startLineNumber: number;
	startColumn: number;
	endLineNumber: number;
	endColumn: number;
};

/** 行高亮装饰项（定位后短暂标注目标行） */
export type PendingRevealDecorationItem = {
	range: {
		startLineNumber: number;
		startColumn: number;
		endLineNumber: number;
		endColumn: number;
	};
	options: {
		isWholeLine: boolean;
		className: string;
		overviewRuler: { color: string; position: number };
	};
};

/** 待定位区间（1-based 行，列为可选 1-based UTF-16 列） */
export type PendingReveal = {
	start: number;
	end: number;
	startColumn?: number;
	endColumn?: number;
};

/** 定位装饰持续时长（毫秒，到期移除行高亮） */
export const PENDING_REVEAL_DECORATION_MS = 6500;

/** 行高亮装饰类名（与既有全局定位路径共用同一 CSS） */
export const PENDING_REVEAL_DECORATION_CLASS = 'ref-editor-highlight-line';

/**
 * 归一化待定位区间：起始行必须为正整数，结束行非法回落起始行，
 * 结束行小于起始行时按大小排序；非法列剔除。
 *
 * @returns 非法输入返回 null（调用方应放弃定位）
 */
export function normalizePendingReveal(
	revealLine: unknown,
	revealEndLine: unknown,
	revealColumn: unknown,
	revealEndColumn: unknown,
): PendingReveal | null {
	// 起始行必须为正有限数，否则无定位意义
	if (typeof revealLine !== 'number' || !Number.isFinite(revealLine) || revealLine <= 0) {
		return null;
	}
	// 小数行向下取整
	const startFloor = Math.floor(revealLine);
	// 结束行非法（0/负数/NaN/缺省）回落单行区间
	const endRaw =
		typeof revealEndLine === 'number' && Number.isFinite(revealEndLine) && revealEndLine > 0
			? Math.floor(revealEndLine)
			: startFloor;
	// 区间按大小排序（调用方可能传反）
	const start = Math.min(startFloor, endRaw);
	const end = Math.max(startFloor, endRaw);
	// 列仅在正有限数时保留，缺省由钳制逻辑回落
	const col =
		typeof revealColumn === 'number' && Number.isFinite(revealColumn) && revealColumn > 0
			? Math.floor(revealColumn)
			: undefined;
	const endCol =
		typeof revealEndColumn === 'number' && Number.isFinite(revealEndColumn) && revealEndColumn > 0
			? Math.floor(revealEndColumn)
			: undefined;
	return {
		start,
		end,
		...(col != null ? { startColumn: col } : {}),
		...(endCol != null ? { endColumn: endCol } : {}),
	};
}

/**
 * 按模型实际行列数钳制定位选区：目标行超出行数钳到最后一行，
 * 列超出行尾回落行尾，缺省侧回落行首/行尾，结束列小于起始列抬升到起始列。
 */
export function clampRevealSelection(
	range: PendingReveal,
	lineCount: number,
	getLineMaxColumn: (lineNumber: number) => number,
): PendingRevealSelection {
	// 行钳制到 [1, lineCount]
	const lc = Math.max(1, Math.floor(lineCount));
	const start = Math.max(1, Math.min(range.start, lc));
	const end = Math.max(start, Math.min(range.end, lc));
	// 结束行行尾列（无列信息的整行高亮用）
	const endLineMaxCol = getLineMaxColumn(end);
	// 提供列信息时按行尾钳制；缺省侧回落行首/行尾
	const startCol = Math.max(1, Math.min(range.startColumn ?? 1, getLineMaxColumn(start)));
	const endCol = Math.max(startCol, Math.min(range.endColumn ?? endLineMaxCol, endLineMaxCol));
	return {
		startLineNumber: start,
		startColumn: startCol,
		endLineNumber: end,
		endColumn: endCol,
	};
}

/**
 * 从 tab 池清除指定 tab 的待定位区间（消费后调用）。
 * 泛型保留调用方完整 tab 类型（setOpenTabs 等状态回写不丢字段）；
 * tab 不存在或无待定位区间时返回原数组（引用不变，避免多余渲染）。
 */
export function clearTabPendingReveal<T extends EditorTabLite>(tabs: T[], tabId: string | null): T[] {
	if (!tabId) {
		return tabs;
	}
	const idx = tabs.findIndex((t) => t.id === tabId && t.pendingReveal != null);
	if (idx < 0) {
		return tabs;
	}
	const next = tabs.slice();
	next[idx] = { ...next[idx], pendingReveal: undefined };
	return next;
}

/** tab 消费清除所需最小面（避免引入完整 EditorTab 类型依赖） */
type EditorTabLite = {
	id: string;
	pendingReveal?: PendingReveal;
};

/**
 * 把定位区间应用到编辑器实例（本实例自己的 model 上执行）。
 * 内容未落模型（行数不足）时返回 false，调用方应稍后重试；成功返回 true。
 *
 * @param ed 目标编辑器实例（该文件实际承载实例，而非全局单例）
 * @param range 待定位区间（已归一化）
 * @returns 是否成功应用
 */
export function applyPendingReveal(
	ed: PendingRevealEditorLike,
	range: PendingReveal,
): boolean {
	// 模型未就绪：稍后重试
	const model = ed.getModel();
	if (!model) {
		return false;
	}
	// 内容尚未落模型（行数不足目标行）时不定位，避免在旧内容上误跳
	if (model.getLineCount() < range.start) {
		return false;
	}
	try {
		// 提供列信息：选中匹配文本并滚动到可见
		if (range.startColumn != null || range.endColumn != null) {
			const selection = clampRevealSelection(range, model.getLineCount(), model.getLineMaxColumn.bind(model));
			ed.setSelection(selection);
			ed.revealRangeInCenterIfOutsideViewport(selection);
		} else {
			// 无列信息（仅行号）：定位到行首并居中
			ed.setPosition({ lineNumber: range.start, column: 1 });
			ed.revealLineInCenter(range.start);
		}
		// 行高亮装饰（短暂标注目标行，到期移除）
		const lc = model.getLineCount();
		const end = Math.max(range.start, Math.min(range.end, lc));
		const endLineMaxCol = model.getLineMaxColumn(end);
		const decorations = ed.deltaDecorations([], [
			{
				range: {
					startLineNumber: range.start,
					startColumn: 1,
					endLineNumber: end,
					endColumn: endLineMaxCol,
				},
				options: {
					isWholeLine: true,
					className: PENDING_REVEAL_DECORATION_CLASS,
					overviewRuler: { color: 'rgba(212,175,55,0.6)', position: 1 },
				},
			},
		]);
		window.setTimeout(() => {
			try {
				ed.deltaDecorations(decorations, []);
			} catch {
				/* ignore */
			}
		}, PENDING_REVEAL_DECORATION_MS);
		return true;
	} catch {
		// 模型尚未就绪（行数查询失败等）：按未就绪处理
		return false;
	}
}
