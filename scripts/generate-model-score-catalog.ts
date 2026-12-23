/**
 * 从紧凑模型目录生成前端使用的精简评分快照。
 * 用法：pnpm exec tsx scripts/generate-model-score-catalog.ts <源 models.json> <输出 JSON> [生成日期]
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
	modelScoreKeyCandidates,
	normalizeModelScoreKey,
	snapshotBaseOf,
} from '../src/renderer/packages/ide/src/features/yuna/utils/modelScoreKey.ts';

/** 评分快照条目 */
interface ScoreEntry {
	model: string;
	aliases?: string[];
	intelligence: number;
	speed: number;
}

/** 压缩目录文件形状 */
interface CompactCatalog {
	keys: string[];
	booleanShapes: number[][];
	nodes: unknown[][];
	providers: Array<[string, unknown, Array<[string, unknown, unknown?]>]>;
}

/** 判断普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 解码共享节点目录 */
function createDecoder(catalog: CompactCatalog): (value: unknown) => unknown {
	const values: unknown[] = [];
	const decoded: boolean[] = [];
	const decode = (value: unknown): unknown => {
		if (!Array.isArray(value)) {
			return value;
		}
		const nodeId = value[0];
		if (typeof nodeId !== 'number') {
			throw new Error('目录节点引用无效');
		}
		if (nodeId === -1) {
			return undefined;
		}
		if (decoded[nodeId]) {
			return values[nodeId];
		}
		const node = catalog.nodes[nodeId];
		if (!Array.isArray(node)) {
			throw new Error(`目录节点 ${nodeId} 缺失`);
		}
		let result: unknown;
		if (node[0] === 1) {
			result = (node[1] as unknown[]).map((item) => decode(item));
		} else {
			const record: Record<string, unknown> = {};
			const properties = node[1] as unknown[];
			for (let index = 0; index < properties.length; index += 2) {
				const key = catalog.keys[properties[index] as number];
				record[key] = decode(properties[index + 1]);
			}
			const shape = catalog.booleanShapes[node[2] as number] ?? [];
			const masks = (node[3] as number[]) ?? [];
			for (let index = 0; index < shape.length; index++) {
				const key = catalog.keys[shape[index]];
				record[key] = ((masks[index >>> 5] ?? 0) >>> (index % 32) & 1) !== 0;
			}
			result = record;
		}
		values[nodeId] = result;
		decoded[nodeId] = true;
		return result;
	};
	return decode;
}

/** intelligence 取出现次数最多的有限值（相同次数取较小值，保证确定性） */
function chooseIntelligence(values: readonly number[]): number {
	const counts = new Map<number, number>();
	for (const value of values) {
		counts.set(value, (counts.get(value) ?? 0) + 1);
	}
	let best = values[0];
	let bestCount = -1;
	for (const [value, count] of counts) {
		if (count > bestCount || (count === bestCount && value < best)) {
			best = value;
			bestCount = count;
		}
	}
	return best;
}

/** speed 取中位数并保留一位小数 */
function chooseSpeed(values: readonly number[]): number {
	const sorted = [...values].sort((left, right) => left - right);
	const middle = Math.floor(sorted.length / 2);
	const median = sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
	return Math.round(median * 10) / 10;
}

/** 主流程：读取压缩目录、聚合评分并写入精简快照 */
function main(): void {
	const [sourcePath, outputPath, generatedAtArg] = process.argv.slice(2);
	if (!sourcePath || !outputPath) {
		throw new Error('用法：generate-model-score-catalog.ts <源 models.json> <输出 JSON> [生成日期]');
	}
	const catalog = JSON.parse(readFileSync(sourcePath, 'utf8')) as CompactCatalog;
	const decode = createDecoder(catalog);
	const grouped = new Map<string, { intelligence: number[]; speed: number[]; aliases: Set<string> }>();
	let scoredRows = 0;
	for (const [, encodedConstants, rows] of catalog.providers) {
		const constants = decode(encodedConstants);
		if (!isRecord(constants)) {
			continue;
		}
		for (const row of rows) {
			const [id, encodedRow] = row;
			const decodedRow = decode(encodedRow);
			const model = { ...constants, ...(isRecord(decodedRow) ? decodedRow : {}), id };
			const intelligence = model.int;
			const speed = model.tps;
			if (
				typeof intelligence !== 'number' ||
				!Number.isFinite(intelligence) ||
				typeof speed !== 'number' ||
				!Number.isFinite(speed) ||
				speed <= 0
			) {
				continue;
			}
			const modelKey = normalizeModelScoreKey(id);
			if (!modelKey) {
				continue;
			}
			scoredRows++;
			let group = grouped.get(modelKey);
			if (!group) {
				group = { intelligence: [], speed: [], aliases: new Set<string>() };
				grouped.set(modelKey, group);
			}
			group.intelligence.push(intelligence);
			group.speed.push(speed);
			for (const candidate of modelScoreKeyCandidates(id)) {
				if (candidate !== modelKey) {
					group.aliases.add(candidate);
				}
			}
		}
	}
	const entries: ScoreEntry[] = [...grouped.entries()]
		.sort(([left], [right]) => left.localeCompare(right))
		.map(([model, group]) => ({
			model,
			...(group.aliases.size > 0 ? { aliases: [...group.aliases].sort() } : {}),
			intelligence: chooseIntelligence(group.intelligence),
			speed: chooseSpeed(group.speed),
		}));
	const snapshots = new Map<string, Set<string>>();
	for (const { model } of entries) {
		const base = snapshotBaseOf(model);
		if (!base) {
			continue;
		}
		let keys = snapshots.get(base);
		if (!keys) {
			keys = new Set<string>();
			snapshots.set(base, keys);
		}
		keys.add(model);
	}
	const ambiguous = [...snapshots.entries()]
		.filter(([, keys]) => keys.size > 1)
		.map(([base]) => base)
		.sort();
	const snapshot = {
		version: 1,
		generatedAt: generatedAtArg ?? new Date().toISOString().slice(0, 10),
		entries,
		ambiguous,
	};
	mkdirSync(dirname(outputPath), { recursive: true });
	writeFileSync(outputPath, `${JSON.stringify(snapshot, null, 1)}\n`, 'utf8');
	console.log(`评分快照已生成：${entries.length} 个模型，${ambiguous.length} 个日期歧义，${scoredRows} 条评分行。`);
}

main();
