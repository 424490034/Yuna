/**
 * pendingReveal 单测：待定位区间（tab 携带）的归一化、钳制、消费清除与编辑器定位语义。
 */
import { jest } from '@jest/globals';
import type { EditorTab, PendingReveal } from '../../../../../../agent-chat/src/components/editor/EditorTabBar';
import {
	PENDING_REVEAL_DECORATION_MS,
	applyPendingReveal,
	clampRevealSelection,
	clearTabPendingReveal,
	normalizePendingReveal,
	type PendingRevealDecorationItem,
	type PendingRevealEditorLike,
	type PendingRevealSelection,
} from '../../../../../../agent-chat/src/utils/pendingReveal';

/** 构造带待定位区间的 tab */
function makeTab(id: string, pendingReveal?: PendingReveal): EditorTab {
	return {
		id,
		filePath: 'src/a.ts',
		dirty: false,
		...(pendingReveal ? { pendingReveal } : {}),
	};
}

describe('normalizePendingReveal', () => {
	it('有效行号：归一为 1-based 整数区间', () => {
		expect(normalizePendingReveal(3, 5, 2, 4)).toEqual({ start: 3, end: 5, startColumn: 2, endColumn: 4 });
	});

	it('行号非法（0/负数/NaN/缺省）返回 null', () => {
		expect(normalizePendingReveal(0, undefined, undefined, undefined)).toBeNull();
		expect(normalizePendingReveal(-1, 3, undefined, undefined)).toBeNull();
		expect(normalizePendingReveal(Number.NaN, undefined, undefined, undefined)).toBeNull();
		expect(normalizePendingReveal(null, undefined, undefined, undefined)).toBeNull();
	});

	it('结束行非法回落起始行（单行区间）', () => {
		expect(normalizePendingReveal(4, 0, undefined, undefined)).toEqual({ start: 4, end: 4 });
		expect(normalizePendingReveal(4, Number.NaN, undefined, undefined)).toEqual({ start: 4, end: 4 });
	});

	it('结束行小于起始行时按大小排序', () => {
		expect(normalizePendingReveal(7, 3, undefined, undefined)).toEqual({ start: 3, end: 7 });
	});

	it('小数行号向下取整；非法列被剔除', () => {
		expect(normalizePendingReveal(2.9, 3.2, 0, Number.NaN)).toEqual({ start: 2, end: 3 });
		expect(normalizePendingReveal(2, 3, -1, 0)).toEqual({ start: 2, end: 3 });
	});

	it('仅提供结束列时保留（起始列缺省由钳制逻辑回落行首）', () => {
		expect(normalizePendingReveal(2, 2, undefined, 9)).toEqual({ start: 2, end: 2, endColumn: 9 });
	});
});

describe('clampRevealSelection', () => {
	/** 每行固定 10 列的模型桩（1-based 列，行尾列 = 11） */
	const maxCol = (): number => 11;
	const maxColOf = (lineCount: number) => (line: number): number => (line >= 1 && line <= lineCount ? 11 : 1);

	it('目标行超出行数时钳制到最后一行', () => {
		const sel = clampRevealSelection({ start: 99, end: 120, startColumn: 2, endColumn: 5 }, 10, maxColOf(10));
		expect(sel.startLineNumber).toBe(10);
		expect(sel.endLineNumber).toBe(10);
		expect(sel.startColumn).toBe(2);
		expect(sel.endColumn).toBe(5);
	});

	it('列超出行尾回落行尾', () => {
		const sel = clampRevealSelection({ start: 1, end: 1, startColumn: 50, endColumn: 99 }, 1, maxCol);
		expect(sel.startColumn).toBe(11);
		expect(sel.endColumn).toBe(11);
	});

	it('起始列缺省回落行首、结束列缺省回落行尾', () => {
		const sel = clampRevealSelection({ start: 2, end: 2 }, 5, maxCol);
		expect(sel.startColumn).toBe(1);
		expect(sel.endColumn).toBe(11);
	});

	it('结束列小于起始列时抬升到起始列（保证非空选区）', () => {
		const sel = clampRevealSelection({ start: 1, end: 1, startColumn: 8, endColumn: 2 }, 1, maxCol);
		expect(sel.startColumn).toBe(8);
		expect(sel.endColumn).toBe(8);
	});

	it('结束行被钳到起始行（内容不足时区间收敛）', () => {
		const sel = clampRevealSelection({ start: 5, end: 9, startColumn: 3, endColumn: 4 }, 6, maxColOf(6));
		expect(sel.startLineNumber).toBe(5);
		expect(sel.endLineNumber).toBe(6);
	});
});

describe('clearTabPendingReveal', () => {
	it('消费清除：命中 tab 移除 pendingReveal，其余 tab 不受影响', () => {
		const reveal: PendingReveal = { start: 1, end: 2, startColumn: 1, endColumn: 3 };
		const tabs = [makeTab('t1', reveal), makeTab('t2')];
		const next = clearTabPendingReveal(tabs, 't1');
		expect(next[0].pendingReveal).toBeUndefined();
		expect(next[1].pendingReveal).toBeUndefined();
		expect(tabs[0].pendingReveal).toEqual(reveal);
	});

	it('tab 不存在或无待定位区间时原数组返回（引用不变，避免多余渲染）', () => {
		const tabs = [makeTab('t1')];
		expect(clearTabPendingReveal(tabs, 'missing')).toBe(tabs);
		expect(clearTabPendingReveal(tabs, 't1')).toBe(tabs);
	});
});

/** 构造编辑器桩（记录调用；模型行为可配置） */
function makeEditorStub(opts?: {
	lineCount?: number;
	getModelReturnsNull?: boolean;
}): PendingRevealEditorLike & {
	calls: {
		selections: PendingRevealSelection[];
		positions: Array<{ lineNumber: number; column: number }>;
		revealedLines: number[];
		decorationBatches: PendingRevealDecorationItem[][];
		decorationRemovals: string[][];
	};
} {
	const calls = {
		selections: [] as PendingRevealSelection[],
		positions: [] as Array<{ lineNumber: number; column: number }>,
		revealedLines: [] as number[],
		decorationBatches: [] as PendingRevealDecorationItem[][],
		decorationRemovals: [] as string[][],
	};
	const lineCount = opts?.lineCount ?? 100;
	const ed: PendingRevealEditorLike & { calls: typeof calls } = {
		calls,
		getModel: () => (opts?.getModelReturnsNull ? null : { getLineCount: () => lineCount, getLineMaxColumn: () => 11 }),
		setSelection: (selection) => {
			calls.selections.push(selection);
		},
		revealRangeInCenterIfOutsideViewport: (selection) => {
			calls.selections.push(selection);
		},
		setPosition: (position) => {
			calls.positions.push(position);
		},
		revealLineInCenter: (lineNumber) => {
			calls.revealedLines.push(lineNumber);
		},
		deltaDecorations: (_oldIds: string[], newItems: PendingRevealDecorationItem[]) => {
			// info 桩语义：携带新装饰项时登记并返回装饰 id；空清单视为移除调用，登记 oldIds 供断言
			if (newItems.length > 0) {
				calls.decorationBatches.push(newItems);
				return ['deco-1'];
			}
			calls.decorationBatches.push([]);
			calls.decorationRemovals.push([..._oldIds]);
			return [];
		},
	};
	return ed;
}

describe('applyPendingReveal', () => {
	beforeEach(() => {
		jest.useFakeTimers();
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	it('模型缺失：返回 false 且不产生任何编辑器调用', () => {
		const ed = makeEditorStub({ getModelReturnsNull: true });
		expect(applyPendingReveal(ed, { start: 1, end: 1, startColumn: 1, endColumn: 2 })).toBe(false);
		expect(ed.calls.selections).toHaveLength(0);
		expect(ed.calls.decorationBatches).toHaveLength(0);
	});

	it('内容未落模型（行数不足目标行）：返回 false 且不定位', () => {
		const ed = makeEditorStub({ lineCount: 3 });
		expect(applyPendingReveal(ed, { start: 5, end: 5, startColumn: 1, endColumn: 2 })).toBe(false);
		expect(ed.calls.selections).toHaveLength(0);
		expect(ed.calls.positions).toHaveLength(0);
	});

	it('携带列区间：设置钳制后选区并滚动到可见，添加行高亮装饰', () => {
		const ed = makeEditorStub({ lineCount: 10 });
		const ok = applyPendingReveal(ed, { start: 3, end: 3, startColumn: 2, endColumn: 5 });
		expect(ok).toBe(true);
		expect(ed.calls.selections[0]).toEqual({
			startLineNumber: 3,
			startColumn: 2,
			endLineNumber: 3,
			endColumn: 5,
		});
		expect(ed.calls.decorationBatches).toHaveLength(1);
		expect(ed.calls.decorationBatches[0][0].options.isWholeLine).toBe(true);
		// 装饰到期移除（二次 deltaDecorations 调用，oldIds 记录被移除的装饰 id）
		jest.advanceTimersByTime(PENDING_REVEAL_DECORATION_MS + 10);
		expect(ed.calls.decorationBatches).toHaveLength(2);
		expect(ed.calls.decorationRemovals).toEqual([['deco-1']]);
	});

	it('无列信息（仅行号）：定位到行首并居中', () => {
		const ed = makeEditorStub({ lineCount: 10 });
		const ok = applyPendingReveal(ed, { start: 7, end: 7 });
		expect(ok).toBe(true);
		expect(ed.calls.positions).toEqual([{ lineNumber: 7, column: 1 }]);
		expect(ed.calls.revealedLines).toEqual([7]);
		expect(ed.calls.selections).toHaveLength(0);
	});
});
