/** find 语义检索 details 解析：只消费真实存在的字段，缺失即不产出。 */
import type { FindDetailsView, FindHitView, FindPassageView } from './findResultTypes';
import {
	asRecord,
	asRecordOrJson,
	collectRecords,
	firstArray,
	firstNumber,
	firstString,
	readString,
} from './findResultParseUtils';

/** 使用 find 专用卡的工具名集合 */
const FIND_TOOL_NAMES = new Set(['find', 'find_files', 'find_tool', 'semantic_search', 'search']);

/** 判定工具名是否使用 find 专用卡 */
export function isFindResultTool(name: string): boolean {
	return FIND_TOOL_NAMES.has(name.trim().toLowerCase());
}

/** 解析单条段落 */
function parsePassage(value: unknown): FindPassageView | null {
	if (typeof value === 'string') {
		const snippet = value.trim();
		return snippet ? { snippet } : null;
	}
	const record = asRecord(value);
	if (!record) {
		return null;
	}
	const snippet =
		firstString([record], ['snippet', 'text', 'content', 'excerpt', 'line', 'preview']) ?? '';
	const start = firstNumber([record], ['start', 'startLine', 'start_line', 'line', 'from']);
	const end = firstNumber([record], ['end', 'endLine', 'end_line', 'to']);
	const score = firstNumber([record], ['score', 'p', 'relevance', 'probability']);
	if (!snippet && start === undefined) {
		return null;
	}
	return {
		...(start !== undefined ? { start } : {}),
		...(end !== undefined ? { end } : {}),
		...(score !== undefined ? { score } : {}),
		snippet,
	};
}

/** 提取记录中的段落数组 */
function parsePassages(record: Record<string, unknown>): FindPassageView[] {
	const raw = firstArray([record], ['passages', 'ranges', 'snippets', 'matches']);
	if (!raw) {
		return [];
	}
	return raw
		.map((item) => parsePassage(item))
		.filter((item): item is FindPassageView => item !== null);
}

/** 按路径聚合顶层段落（无 hits 时的兼容形态） */
function groupPassages(items: readonly unknown[]): FindHitView[] {
	const groups = new Map<string, FindHitView>();
	for (const item of items) {
		const record = asRecord(item);
		if (!record) {
			continue;
		}
		const passage = parsePassage(record);
		if (!passage) {
			continue;
		}
		const path = firstString([record], ['path', 'rel', 'file', 'filePath', 'file_path']) ?? '';
		const score = firstNumber([record], ['score', 'relevance', 'p']);
		let group = groups.get(path);
		if (!group) {
			group = { path, passages: [] };
			groups.set(path, group);
		}
		group.passages.push(passage);
		if (group.score === undefined && score !== undefined) {
			group.score = score;
		}
	}
	return [...groups.values()];
}

/** 解析命中数组 */
function parseHits(records: readonly Record<string, unknown>[]): FindHitView[] {
	const raw = firstArray(records, ['hits', 'results', 'matches']);
	if (!raw) {
		const passages = firstArray(records, ['passages', 'ranges', 'snippets']);
		return passages ? groupPassages(passages) : [];
	}
	const hits: FindHitView[] = [];
	for (const item of raw) {
		const record = asRecord(item);
		if (record) {
			const path = firstString([record], ['path', 'rel', 'file', 'filePath', 'file_path']) ?? '';
			const score = firstNumber([record], ['score', 'relevance', 'rank']);
			const passages = parsePassages(record);
			if (!path && passages.length === 0) {
				continue;
			}
			hits.push({
				path,
				...(score !== undefined ? { score } : {}),
				passages,
			});
			continue;
		}
		const path = readString(item);
		if (path) {
			hits.push({ path, passages: [] });
		}
	}
	return hits;
}

/** 命中按分数降序排序（缺失分数排后并保持原有相对顺序） */
export function sortFindHits(hits: readonly FindHitView[]): FindHitView[] {
	return hits.slice().sort((left, right) => {
		const leftScore = left.score ?? Number.NEGATIVE_INFINITY;
		const rightScore = right.score ?? Number.NEGATIVE_INFINITY;
		if (leftScore === rightScore) {
			return 0;
		}
		return rightScore - leftScore;
	});
}

/** 解析 find 详情；无任何可识别字段返回 null（调用方回退通用卡） */
export function parseFindDetails(input: unknown): FindDetailsView | null {
	const root = asRecordOrJson(input);
	if (!root) {
		return null;
	}
	const records = collectRecords(root);
	const recognized = records.some((record) =>
		[
			'query',
			'q',
			'threshold',
			'tau',
			'τ',
			'tokens',
			'tokenCount',
			'token_count',
			'totalTokens',
			'total_tokens',
			'cost',
			'costUsd',
			'cost_usd',
			'totalCost',
			'total_cost',
			'price',
			'elapsedMs',
			'elapsed_ms',
			'elapsed',
			'durationMs',
			'duration_ms',
			'hits',
			'results',
			'matches',
			'passages',
			'ranges',
			'snippets',
		].some((key) => record[key] !== undefined),
	);
	if (!recognized) {
		return null;
	}
	const query = firstString(records, ['query', 'q']);
	const threshold = firstNumber(records, ['threshold', 'tau', 'τ']);
	const tokens = firstNumber(records, [
		'tokens',
		'tokenCount',
		'token_count',
		'totalTokens',
		'total_tokens',
	]);
	const cost = firstNumber(records, [
		'cost',
		'costUsd',
		'cost_usd',
		'totalCost',
		'total_cost',
		'price',
	]);
	const elapsedMs = firstNumber(records, [
		'elapsedMs',
		'elapsed_ms',
		'elapsed',
		'durationMs',
		'duration_ms',
		'timeMs',
	]);
	const hits = sortFindHits(parseHits(records));
	return {
		...(query !== undefined ? { query } : {}),
		...(threshold !== undefined ? { threshold } : {}),
		...(tokens !== undefined ? { tokens } : {}),
		...(cost !== undefined ? { cost } : {}),
		...(elapsedMs !== undefined ? { elapsedMs } : {}),
		hits,
	};
}
