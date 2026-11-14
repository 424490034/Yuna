/**
 * quickDiff — 行级差异计算（版本库原文与工作区当前内容）。
 * 采用 Myers 行差异算法；超出规模或编辑距离上限时退化为整文件替换的粗粒度标记。
 */

/** 单条变更的类型：新增 / 修改 / 删除 */
export type QuickDiffChangeKind = 'added' | 'modified' | 'deleted';

/** 单条行级变更（行号均为 1 基） */
export interface QuickDiffLineChange {
	/** 变更类型 */
	kind: QuickDiffChangeKind;
	/** 原文行号（新增行无此值） */
	originalLine?: number;
	/** 新文行号（删除行此处为删除位置锚点行） */
	modifiedLine?: number;
}

/** 参与精确比较的最大行数（超出按整文件替换处理） */
export const QUICK_DIFF_MAX_LINES = 20000;

/** 最大编辑距离（超出按整文件替换处理，避免病态输入长时间占用） */
const MAX_EDIT_DISTANCE = 1500;

/** 差异操作类型 */
type DiffOpKind = 'equal' | 'delete' | 'insert';

/** 差异操作（行索引均为 0 基） */
interface DiffOp {
	/** 操作类型 */
	kind: DiffOpKind;
	/** 原文行索引 */
	oldIndex: number;
	/** 新文行索引 */
	newIndex: number;
}

/**
 * 计算行级差异：返回新增 / 修改 / 删除行列表。
 * 原文与当前内容均先做行切分与行尾兼容处理，尾换行差异不计为变更。
 */
export function computeQuickDiff(original: string, modified: string): QuickDiffLineChange[] {
	// 行切分（统一换行符并忽略尾换行差异）
	const originalLines = splitLines(original);
	const modifiedLines = splitLines(modified);
	// 超出行数上限：退化为整文件替换（单条粗粒度标记）
	if (originalLines.length > QUICK_DIFF_MAX_LINES || modifiedLines.length > QUICK_DIFF_MAX_LINES) {
		return coarseChange(originalLines.length, modifiedLines.length);
	}
	// 差异操作序列（null 表示编辑距离超限）
	const ops = diffLines(originalLines, modifiedLines);
	if (!ops) {
		return coarseChange(originalLines.length, modifiedLines.length);
	}
	return toLineChanges(ops, modifiedLines.length);
}

/** 文本按行切分：统一 CRLF/CR 为 LF，并去掉末尾换行产生的空行 */
function splitLines(text: string): string[] {
	if (text.length === 0) {
		return [];
	}
	const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
	const lines = normalized.split('\n');
	// 尾换行归一：末尾空串去掉，使 "a\n" 与 "a" 等价
	if (lines.length > 0 && lines[lines.length - 1] === '') {
		lines.pop();
	}
	return lines;
}

/** 整文件替换的粗粒度变更（用于超限或超行数场景） */
function coarseChange(originalCount: number, modifiedCount: number): QuickDiffLineChange[] {
	if (originalCount === 0 && modifiedCount === 0) {
		return [];
	}
	if (originalCount === 0) {
		return [{ kind: 'added', modifiedLine: 1 }];
	}
	if (modifiedCount === 0) {
		return [{ kind: 'deleted', originalLine: 1, modifiedLine: 1 }];
	}
	return [{ kind: 'modified', originalLine: 1, modifiedLine: 1 }];
}

/** 行差异入口：先裁剪公共前后缀，再对中段执行 Myers */
function diffLines(original: string[], modified: string[]): DiffOp[] | null {
	const oldCount = original.length;
	const newCount = modified.length;
	// 公共前缀长度
	let prefix = 0;
	while (prefix < oldCount && prefix < newCount && original[prefix] === modified[prefix]) {
		prefix += 1;
	}
	// 公共后缀长度（不覆盖已匹配前缀）
	let suffix = 0;
	while (
		suffix < oldCount - prefix &&
		suffix < newCount - prefix &&
		original[oldCount - 1 - suffix] === modified[newCount - 1 - suffix]
	) {
		suffix += 1;
	}
	const middleOld = original.slice(prefix, oldCount - suffix);
	const middleNew = modified.slice(prefix, newCount - suffix);
	// 中段差异（null 表示编辑距离超限）
	const middleOps = myersDiff(middleOld, middleNew);
	if (!middleOps) {
		return null;
	}
	const ops: DiffOp[] = [];
	// 前缀部分拍平为相等操作
	for (let i = 0; i < prefix; i += 1) {
		ops.push({ kind: 'equal', oldIndex: i, newIndex: i });
	}
	// 中段操作按前缀偏移平移
	for (const op of middleOps) {
		ops.push({ kind: op.kind, oldIndex: op.oldIndex + prefix, newIndex: op.newIndex + prefix });
	}
	// 后缀部分拍平为相等操作
	for (let i = suffix; i > 0; i -= 1) {
		ops.push({ kind: 'equal', oldIndex: oldCount - i, newIndex: newCount - i });
	}
	return ops;
}

/** Myers 行差异（返回操作序列；编辑距离超限返回 null） */
function myersDiff(oldLines: string[], newLines: string[]): DiffOp[] | null {
	const oldCount = oldLines.length;
	const newCount = newLines.length;
	// 原文为空：全部为新增
	if (oldCount === 0) {
		return newLines.map((_line, index) => ({ kind: 'insert', oldIndex: 0, newIndex: index }));
	}
	// 新文为空：全部为删除
	if (newCount === 0) {
		return oldLines.map((_line, index) => ({ kind: 'delete', oldIndex: index, newIndex: 0 }));
	}
	const max = oldCount + newCount;
	const offset = max;
	// V 数组：坐标 k 上的最远 x（-1 表示未写入）
	const v = new Int32Array(2 * max + 1).fill(-1);
	v[offset + 1] = 0;
	// 每轮开始前的 V 快照（回溯用，只保存 [-d, d] 区间）
	const trace: Int32Array[] = [];
	// 找到的编辑距离（-1 表示未找到）
	let finalDistance = -1;
	const limit = Math.min(max, MAX_EDIT_DISTANCE);
	for (let distance = 0; distance <= limit; distance += 1) {
		trace.push(v.slice(offset - distance, offset + distance + 1));
		for (let k = -distance; k <= distance; k += 2) {
			const down = v[offset + k + 1];
			const right = v[offset + k - 1];
			// 选择向下（插入）或向右（删除）推进
			let x = k === -distance || (k !== distance && right < down) ? down : right + 1;
			if (x < 0) {
				x = 0;
			}
			let y = x - k;
			// 沿对角线吃掉相同行
			while (x < oldCount && y < newCount && oldLines[x] === newLines[y]) {
				x += 1;
				y += 1;
			}
			v[offset + k] = x;
			// 到达终点：记录编辑距离
			if (x >= oldCount && y >= newCount) {
				finalDistance = distance;
				break;
			}
		}
		if (finalDistance >= 0) {
			break;
		}
	}
	if (finalDistance < 0) {
		return null;
	}
	return backtrack(trace, finalDistance, oldCount, newCount);
}

/** 按快照回溯生成操作序列 */
function backtrack(trace: Int32Array[], finalDistance: number, oldCount: number, newCount: number): DiffOp[] {
	const ops: DiffOp[] = [];
	let x = oldCount;
	let y = newCount;
	for (let distance = finalDistance; distance >= 0; distance -= 1) {
		// 距离归零：剩余部分全部相等
		if (distance === 0) {
			while (x > 0 && y > 0) {
				ops.push({ kind: 'equal', oldIndex: x - 1, newIndex: y - 1 });
				x -= 1;
				y -= 1;
			}
			break;
		}
		const snapshot = trace[distance];
		// 快照索引：k 在 [-distance, distance]，偏移到数组下标
		const read = (k: number): number => snapshot[k + distance];
		const k = x - y;
		const prevK = k === -distance || (k !== distance && read(k - 1) < read(k + 1)) ? k + 1 : k - 1;
		const prevX = read(prevK);
		const prevY = prevX - prevK;
		// 先回退对角线上的相等行
		while (x > prevX && y > prevY) {
			ops.push({ kind: 'equal', oldIndex: x - 1, newIndex: y - 1 });
			x -= 1;
			y -= 1;
		}
		// 再回退一步编辑操作
		if (x === prevX) {
			ops.push({ kind: 'insert', oldIndex: x, newIndex: y - 1 });
			y -= 1;
		} else {
			ops.push({ kind: 'delete', oldIndex: x - 1, newIndex: y });
			x -= 1;
		}
	}
	ops.reverse();
	return ops;
}

/** 把差异操作按连续段归并为行变更列表 */
function toLineChanges(ops: DiffOp[], modifiedLineCount: number): QuickDiffLineChange[] {
	const changes: QuickDiffLineChange[] = [];
	// 当前连续段中的删除行索引
	let deleted: number[] = [];
	// 当前连续段中的新增行索引
	let inserted: number[] = [];
	// 删除标记的锚点行（1 基，指向新文中删除发生处）
	let anchor = 1;
	/** 结束当前连续段：删除与新增按顺序配对为修改，其余归为新增/删除 */
	const flush = (): void => {
		const paired = Math.min(deleted.length, inserted.length);
		// 成对出现视为修改行
		for (let i = 0; i < paired; i += 1) {
			changes.push({ kind: 'modified', originalLine: deleted[i] + 1, modifiedLine: inserted[i] + 1 });
		}
		// 多出的新增行
		for (let i = paired; i < inserted.length; i += 1) {
			changes.push({ kind: 'added', modifiedLine: inserted[i] + 1 });
		}
		// 多出的删除行（行号锚定到新文中删除发生处）
		for (let i = paired; i < deleted.length; i += 1) {
			const line = Math.max(1, Math.min(modifiedLineCount, anchor));
			changes.push({ kind: 'deleted', originalLine: deleted[i] + 1, modifiedLine: line });
		}
		deleted = [];
		inserted = [];
	};
	for (const op of ops) {
		// 相等行：结束当前段，并把锚点推进到下一行
		if (op.kind === 'equal') {
			flush();
			anchor = op.newIndex + 2;
			continue;
		}
		// 删除行与新增行分别收集
		if (op.kind === 'delete') {
			deleted.push(op.oldIndex);
		} else {
			inserted.push(op.newIndex);
		}
	}
	flush();
	return changes;
}
