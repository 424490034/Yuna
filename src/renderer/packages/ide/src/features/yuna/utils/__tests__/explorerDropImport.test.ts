/**
 * explorerDropImport 纯逻辑测试：拖拽类型判别、投放目录解析、仓内移动可行性、载荷在途态与序列化。
 */

import {
	EXPLORER_DRAG_MIME,
	canDropInternalInto,
	dropDirForEntry,
	getExplorerDragPayload,
	isExternalFilesDrag,
	isInternalExplorerDrag,
	isWithinDir,
	movableDragItems,
	parseExplorerDragPayload,
	resolveExplorerDragPayload,
	serializeExplorerDragPayload,
	setExplorerDragPayload,
	type ExplorerDragPayload,
} from '../../../../../../agent-chat/src/utils/explorerDropImport';

/** 由 rel 求父目录 rel（与树组件同语义：无分隔符视为仓根） */
const parentRelOf = (rel: string): string => {
	const norm = rel.replace(/\\/g, '/');
	const i = norm.lastIndexOf('/');
	return i <= 0 ? '' : norm.slice(0, i);
};

describe('拖拽类型判别', () => {
	it('操作系统文件拖放：含 Files 且无仓内标记', () => {
		expect(isExternalFilesDrag(['Files'])).toBe(true);
		expect(isExternalFilesDrag(['Files', 'text/plain'])).toBe(true);
		expect(isInternalExplorerDrag(['Files'])).toBe(false);
	});

	it('仓内拖拽：带自定义 MIME，且不再判定为外部文件拖放', () => {
		expect(isInternalExplorerDrag([EXPLORER_DRAG_MIME])).toBe(true);
		expect(isExternalFilesDrag([EXPLORER_DRAG_MIME, 'Files'])).toBe(false);
	});

	it('无关类型集合两者皆否', () => {
		expect(isExternalFilesDrag(['text/plain'])).toBe(false);
		expect(isInternalExplorerDrag(['text/plain'])).toBe(false);
	});
});

describe('isWithinDir', () => {
	it('空目录表示仓根，任何相对路径都在其内', () => {
		expect(isWithinDir('', 'a/b.ts')).toBe(true);
		expect(isWithinDir('', '')).toBe(true);
	});

	it('包含自身与其后代，但不含同名前缀的兄弟目录', () => {
		expect(isWithinDir('src', 'src')).toBe(true);
		expect(isWithinDir('src', 'src/a.ts')).toBe(true);
		expect(isWithinDir('src', 'src2/a.ts')).toBe(false);
		expect(isWithinDir('src', 'a.ts')).toBe(false);
	});
});

describe('dropDirForEntry', () => {
	it('目录行投放到自身，文件行投放到所在目录', () => {
		expect(dropDirForEntry({ rel: 'src', isDirectory: true }, parentRelOf)).toBe('src');
		expect(dropDirForEntry({ rel: 'src/a.ts', isDirectory: false }, parentRelOf)).toBe('src');
		expect(dropDirForEntry({ rel: 'a.ts', isDirectory: false }, parentRelOf)).toBe('');
	});
});

describe('movableDragItems', () => {
	const payload: ExplorerDragPayload = {
		rootKey: 'main',
		items: [
			{ rel: 'a.ts', isDir: false },
			{ rel: 'src', isDir: true },
			{ rel: 'src/b.ts', isDir: false },
		],
	};

	it('排除已位于目标目录内的条目（原地投放不触发移动）', () => {
		// info 目录 src 自身是否可投放由 canDropInternalInto 判定；本函数只做「已在目标目录内」过滤
		expect(movableDragItems(payload, 'src', parentRelOf).map((i) => i.rel)).toEqual(['a.ts', 'src']);
	});

	it('目标为仓根时，本就在仓根的条目视为原地投放被排除', () => {
		expect(movableDragItems(payload, '', parentRelOf).map((i) => i.rel)).toEqual(['src/b.ts']);
	});
});

describe('canDropInternalInto', () => {
	it('跨根拖拽拒绝', () => {
		const payload: ExplorerDragPayload = { rootKey: 'ref:abc', items: [{ rel: 'a.ts', isDir: false }] };
		expect(canDropInternalInto({ payload, destDirRel: '', rootKey: 'main', parentRelOf })).toBe(false);
	});

	it('目录拖进自身或自身子目录拒绝', () => {
		const intoSelf: ExplorerDragPayload = { rootKey: 'main', items: [{ rel: 'src', isDir: true }] };
		expect(canDropInternalInto({ payload: intoSelf, destDirRel: 'src', rootKey: 'main', parentRelOf })).toBe(false);
		expect(
			canDropInternalInto({ payload: intoSelf, destDirRel: 'src/nested', rootKey: 'main', parentRelOf })
		).toBe(false);
	});

	it('全部条目已在目标目录内时拒绝（无实际移动）', () => {
		const payload: ExplorerDragPayload = { rootKey: 'main', items: [{ rel: 'src/b.ts', isDir: false }] };
		expect(canDropInternalInto({ payload, destDirRel: 'src', rootKey: 'main', parentRelOf })).toBe(false);
	});

	it('同根且确有需要移动的条目时允许', () => {
		const payload: ExplorerDragPayload = { rootKey: 'main', items: [{ rel: 'a.ts', isDir: false }] };
		expect(canDropInternalInto({ payload, destDirRel: 'src', rootKey: 'main', parentRelOf })).toBe(true);
	});
});

describe('拖拽载荷在途状态与序列化', () => {
	afterEach(() => setExplorerDragPayload(null));

	it('写入后可读，清除后为空', () => {
		const payload: ExplorerDragPayload = { rootKey: 'main', items: [{ rel: 'a.ts', isDir: false }] };
		setExplorerDragPayload(payload);
		expect(getExplorerDragPayload()).toEqual(payload);
		setExplorerDragPayload(null);
		expect(getExplorerDragPayload()).toBeNull();
	});

	it('序列化后可原样解析', () => {
		const payload: ExplorerDragPayload = { rootKey: 'ref:x', items: [{ rel: 'd', isDir: true }] };
		expect(parseExplorerDragPayload(serializeExplorerDragPayload(payload))).toEqual(payload);
	});

	it('非法载荷返回 null（空串 / 非 JSON / 缺 rootKey / 空条目）', () => {
		expect(parseExplorerDragPayload('')).toBeNull();
		expect(parseExplorerDragPayload('not-json')).toBeNull();
		expect(parseExplorerDragPayload(JSON.stringify({ items: [{ rel: 'a' }] }))).toBeNull();
		expect(parseExplorerDragPayload(JSON.stringify({ rootKey: 'main', items: [] }))).toBeNull();
		expect(parseExplorerDragPayload(JSON.stringify({ rootKey: 'main', items: [{ rel: '' }] }))).toBeNull();
	});

	it('混合条目时丢弃非法项并保留合法项', () => {
		const parsed = parseExplorerDragPayload(
			JSON.stringify({ rootKey: 'main', items: [{ rel: 'ok.ts' }, { rel: '' }, 7, { isDir: true }] })
		);
		expect(parsed).toEqual({ rootKey: 'main', items: [{ rel: 'ok.ts', isDir: false }] });
	});

	it('投放载荷优先模块在途，缺失时回退 dataTransfer 文本', () => {
		const payload: ExplorerDragPayload = { rootKey: 'main', items: [{ rel: 'a.ts', isDir: false }] };
		const raw = serializeExplorerDragPayload(payload);
		// 无模块在途载荷（跨窗口）：从 dataTransfer 文本解析
		expect(resolveExplorerDragPayload(null, raw)).toEqual(payload);
		// 有模块在途载荷（同窗口）：直接复用，忽略文本
		const active: ExplorerDragPayload = { rootKey: 'ref:x', items: [{ rel: 'b.ts', isDir: false }] };
		expect(resolveExplorerDragPayload(active, raw)).toBe(active);
		// 文本非法时返回 null
		expect(resolveExplorerDragPayload(null, 'not-json')).toBeNull();
	});
});
