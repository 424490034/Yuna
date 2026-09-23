/**
 * stagingCore — 行级暂存算法纯函数（行选区与 hunk 边界计算，无 IO 依赖）。
 *
 * 核心思路：diff 编辑器提供 original（HEAD/index 版本）与 modified（工作区版本）内容
 * 及逐块行变更（Monaco ILineChange 形状）；把"选中范围内的改动"应用到 original 上，
 * 得到新的暂存内容，再由调用方经 `git hash-object -w` + `git update-index --cacheinfo`
 * 写入 index。
 *
 * stage 语义：original=HEAD 内容、modified=工作区内容、selection 基于 modified 侧；
 * unstage 语义：original=HEAD 内容、modified=工作区内容，把 selection 对应的 HEAD 行
 * 写回 index（等价 applySelectedChanges(original, modified, changes, selection) 的对称用法）。
 */

/** Monaco ILineChange 最小形状（行号均为 1-based；length 为 0 表示纯插入/删除） */
export interface LineChangeLike {
	originalStart: number;
	originalLength: number;
	modifiedStart: number;
	modifiedLength: number;
}

/** 1-based 闭区间选区（modified 侧或 original 侧，按调用语义） */
export interface LineSelection {
	start: number;
	end: number;
}

/** 判定某个 change 是否与选区相交（length=0 的纯插入用插入点落点判定） */
function changeIntersectsSelection(
	change: LineChangeLike,
	side: 'modified' | 'original',
	selection: LineSelection,
): boolean {
	const start = side === 'modified' ? change.modifiedStart : change.originalStart;
	const length = side === 'modified' ? change.modifiedLength : change.originalLength;
	if (length > 0) {
		const end = start + length - 1;
		return end >= selection.start && start <= selection.end;
	}
	// 纯插入/删除块：锚点（插入点）位于选区间内（含两端边界）才算命中
	return start >= selection.start && start <= selection.end + 1;
}

/**
 * 将选区内命中的行变更块应用到 original 行集上，返回新的行集。
 * - 命中的修改/插入块：original 侧区间被 modified 侧内容替换
 * - 命中的纯删除块（modifiedLength=0）：original 侧区间被移除
 * - 未命中的块保持 original 原样
 */
export function applySelectedChanges(
	originalLines: readonly string[],
	modifiedLines: readonly string[],
	changes: readonly LineChangeLike[],
	selection: LineSelection,
): string[] {
	const out: string[] = [];
	// original 侧游标（1-based 行号；表示已消费到的行）
	let cursor = 1;
	for (const change of changes) {
		const origStart = change.originalStart;
		const origLen = change.originalLength;
		// 复制 change 之前未受影响的 original 行
		while (cursor < origStart && cursor <= originalLines.length) {
			out.push(originalLines[cursor - 1] ?? '');
			cursor += 1;
		}
		if (!changeIntersectsSelection(change, 'modified', selection)) {
			// 未选中：保留 original 侧该块原行
			for (let i = 0; i < origLen; i += 1) {
				out.push(originalLines[cursor - 1] ?? '');
				cursor += 1;
			}
			continue;
		}
		// 选中：以 modified 侧内容替换 original 侧区间
		for (let i = 0; i < change.modifiedLength; i += 1) {
			out.push(modifiedLines[change.modifiedStart - 1 + i] ?? '');
		}
		cursor += origLen;
	}
	// 复制剩余行
	while (cursor <= originalLines.length) {
		out.push(originalLines[cursor - 1] ?? '');
		cursor += 1;
	}
	return out;
}

/** 将行集序列化为文件文本（保留结尾换行语义：以 join('\n') + 末尾换行的序列化） */
export function serializeLines(lines: readonly string[], trailingNewline = true): string {
	const body = lines.join('\n');
	return trailingNewline && body.length > 0 ? `${body}\n` : body;
}
