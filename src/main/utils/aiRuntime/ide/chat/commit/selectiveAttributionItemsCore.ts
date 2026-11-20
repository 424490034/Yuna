/**
 * 行归属的重放行项整理：把删除后重新插入的相同行还原为未变锚点。
 *
 * 这一层只处理 Item 列表的相对顺序，便于把一次变更拆成可精确重建的变更行。
 */

/** 重放过程中的行项（保留删除行以便重建内容） */
export interface Item {
	text: string;
	alive: boolean;
	/** HEAD 行下标（曾是 HEAD 行时存在） */
	head?: number;
	by: string;
	over: readonly string[];
	step: number;
	hint?: string;
	deletedBy?: string;
	deletedStep?: number;
	deletedHint?: string;
	/** 派生变更行后回填的 op 下标 */
	op?: number;
}

/** 把同一区域内“删除 HEAD 行 + 重新插入相同行”还原为未变行 */
export function cancelReinsertions(items: Item[], headActor: string): Item[] {
	const out: Item[] = [];
	let regionStart = 0;
	items.forEach((item, index) => {
		if (item.alive && item.head !== undefined) {
			settleRegion(items, regionStart, index, out, headActor);
			out.push(item);
			regionStart = index + 1;
		}
	});
	settleRegion(items, regionStart, items.length, out, headActor);
	return out;
}

/** 追加两个 HEAD 锚点之间的项，并把相同文本的删除/插入配对为未变锚点 */
function settleRegion(
	items: readonly Item[],
	start: number,
	end: number,
	out: Item[],
	headActor: string,
): void {
	const dels: Item[] = [];
	const ins: Item[] = [];
	for (let index = start; index < end; index++) {
		const item = items[index];
		if (item.head !== undefined) {
			dels.push(item);
		} else if (item.alive) {
			ins.push(item);
		}
	}
	const pairs =
		dels.length > 0 && ins.length > 0 && dels.length * ins.length <= 250_000
			? longestCommonPairs(dels, ins)
			: [];
	if (pairs.length === 0) {
		for (let index = start; index < end; index++) {
			out.push(items[index]);
		}
		return;
	}
	const segments: Item[][] = Array.from({ length: pairs.length + 1 }, () => []);
	let headSide = 0;
	let workSide = 0;
	for (let index = start; index < end; index++) {
		const item = items[index];
		if (item.head !== undefined) {
			if (pairs[headSide]?.[0] === item) {
				headSide++;
			} else {
				segments[headSide].push(item);
			}
		} else if (pairs[workSide]?.[1] === item) {
			workSide++;
		} else {
			segments[workSide].push(item);
		}
	}
	pairs.forEach(([del, add], n) => {
		for (const item of segments[n]) {
			out.push(item);
		}
		// info 该行现在属于 HEAD：后续编辑不再算作基于旧插入者的工作
		add.head = del.head;
		add.by = headActor;
		out.push(add);
	});
	for (const item of segments[pairs.length]) {
		out.push(item);
	}
}

/** 两个行项列表的最长公共子序列匹配对 */
function longestCommonPairs(a: readonly Item[], b: readonly Item[]): Array<[Item, Item]> {
	const table = Array.from({ length: a.length + 1 }, () => new Int32Array(b.length + 1));
	for (let i = a.length - 1; i >= 0; i--) {
		for (let j = b.length - 1; j >= 0; j--) {
			table[i][j] = a[i].text === b[j].text ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
		}
	}
	const pairs: Array<[Item, Item]> = [];
	let i = 0;
	let j = 0;
	while (i < a.length && j < b.length) {
		if (a[i].text === b[j].text) {
			pairs.push([a[i], b[j]]);
			i++;
			j++;
		} else if (table[i + 1][j] >= table[i][j + 1]) {
			i++;
		} else {
			j++;
		}
	}
	return pairs;
}
