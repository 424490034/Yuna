/**
 * lspDefinitionNavigation — 定义跳转策略与多定义候选归一化。
 *
 * 职责边界：只做纯函数换算，不触碰 Monaco/文件系统。
 * 单定义直接打开，多定义列出全部候选，无定义不产生任何动作。
 */

/** 定义跳转策略 */
export type DefinitionNavigation<T> =
	| { kind: 'none' }
	| { kind: 'open'; hit: T }
	| { kind: 'list'; hits: T[] };

/** 多定义候选（渲染层打开所需最小信息） */
export interface DefinitionChoice {
	/** 工作区相对路径（POSIX 分隔） */
	rel: string;
	/** 1 起始行号 */
	line: number;
	/** 归属根键 */
	rootKey: string;
}

/** 按命中数量制定跳转策略：0 无动作、1 直跳、多者列出全部 */
export function planDefinitionNavigation<T>(hits: readonly T[]): DefinitionNavigation<T> {
	if (hits.length === 0) {
		return { kind: 'none' };
	}
	if (hits.length === 1) {
		return { kind: 'open', hit: hits[0]! };
	}
	return { kind: 'list', hits: [...hits] };
}

/** 候选去重键（根键 + 相对路径 + 行号） */
function choiceKey(choice: DefinitionChoice): string {
	return `${choice.rootKey}\u0000${choice.rel}\u0000${choice.line}`;
}

/** 多定义候选去重并按根键/路径/行号稳定排序 */
export function normalizeDefinitionChoices(choices: readonly DefinitionChoice[]): DefinitionChoice[] {
	const seen = new Set<string>();
	const unique: DefinitionChoice[] = [];
	for (const choice of choices) {
		const key = choiceKey(choice);
		if (seen.has(key)) {
			continue;
		}
		seen.add(key);
		unique.push(choice);
	}
	return unique
		.map((choice, index) => ({ choice, index }))
		.sort((a, b) => {
			if (a.choice.rootKey !== b.choice.rootKey) {
				return a.choice.rootKey < b.choice.rootKey ? -1 : 1;
			}
			if (a.choice.rel !== b.choice.rel) {
				return a.choice.rel < b.choice.rel ? -1 : 1;
			}
			if (a.choice.line !== b.choice.line) {
				return a.choice.line - b.choice.line;
			}
			return a.index - b.index;
		})
		.map((entry) => entry.choice);
}
