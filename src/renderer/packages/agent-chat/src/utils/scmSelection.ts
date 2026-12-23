/**
 * SCM 多选/键盘导览纯逻辑（无 DOM 依赖，便于单测）。
 * 可见顺序由调用方按 `.ref-scm-row[data-rel]` 的 DOM 顺序提供。
 */

/** Shift 范围选择：返回 anchor 与 rel 之间（含端点）按可见顺序的 rel 列表；锚点失效时退化为单项 */
export function rangeSelect(rels: readonly string[], anchor: string | null, rel: string): string[] {
	if (!anchor) {
		return [rel];
	}
	const from = rels.indexOf(anchor);
	const to = rels.indexOf(rel);
	if (from < 0 || to < 0) {
		return [rel];
	}
	const [lo, hi] = from < to ? [from, to] : [to, from];
	return rels.slice(lo, hi + 1);
}

/** 切换单项选中态（返回新 Set，不修改入参） */
export function toggleSelected(current: ReadonlySet<string>, rel: string): Set<string> {
	const next = new Set(current);
	if (next.has(rel)) {
		next.delete(rel);
	} else {
		next.add(rel);
	}
	return next;
}

/** 计算移动焦点后的目标 rel（dir=1 下移 / -1 上移；边界夹取）；无可见行返回 null */
export function moveFocus(rels: readonly string[], current: string | null, dir: 1 | -1): string | null {
	if (rels.length === 0) {
		return null;
	}
	const cur = current ? rels.indexOf(current) : -1;
	// info 无有效焦点：下移取首项、上移取末项
	if (cur < 0) {
		return dir === 1 ? (rels[0] ?? null) : (rels[rels.length - 1] ?? null);
	}
	const idx = dir === 1 ? Math.min(rels.length - 1, cur + 1) : Math.max(0, cur - 1);
	return rels[idx] ?? null;
}
