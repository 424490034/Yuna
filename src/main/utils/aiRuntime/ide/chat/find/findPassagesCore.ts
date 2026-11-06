/**
 * findPassagesCore — find 级联的窗口草图与判官热区
 *
 * 窗口本体复用 findCore.findWindows/selectFindWindows（与窗口/草图统一语义）；
 * 本模块只补三件缺失能力：去行号标签的完整片段、字节预算草图、热区合并。
 */

import {
	clipFindBytes,
	splitFindLines,
	stripFindLineTag,
	type FindWindow,
} from '../tools/findCore';
import { takeChars } from './findTextCore';

/** 判官热区（1 基闭区间 + 命中概率 + 一行预览） */
export interface FindHeatRange {
	/** 起始行（1 基） */
	start: number;
	/** 结束行（1 基，含） */
	end: number;
	/** 命中概率（文本判官为 0/1） */
	p: number;
	/** 一行预览 */
	snippet: string;
}

/** 每行草图预留的 tag/分隔符字节 */
const SKETCH_LINE_OVERHEAD = 12;
/** 单行草图最小有效字节 */
const SKETCH_MIN_LINE = 24;
/** 单行草图最大字节 */
const SKETCH_MAX_LINE = 180;

/** 去掉 `L<n>| ` 行号标签后的完整片段文本 */
export function plainContent(passage: FindWindow): string {
	let out = '';
	const tagged = splitFindLines(passage.text);
	for (let index = 0; index < tagged.length; index += 1) {
		const line = tagged[index] ?? '';
		out += `${stripFindLineTag(line, passage.start + index)}\n`;
	}
	return out;
}

/**
 * 字节预算内的逐字草图：按关键词权重（对调用形态轻微加权）排序取行，
 * 再按文件原顺序输出；不是模型生成的摘要。
 */
export function sketch(
	passage: FindWindow,
	keywords: readonly string[],
	weights: readonly number[],
	budget: number,
): string {
	const plain = splitFindLines(plainContent(passage));
	const ranked: Array<{ index: number; score: number }> = [];
	for (let index = 0; index < plain.length; index += 1) {
		const line = plain[index] ?? '';
		if (line.trim().length === 0) {
			continue;
		}
		const lower = line.toLowerCase();
		let score = line.includes('(') ? 0.1 : 0;
		for (let key = 0; key < keywords.length; key += 1) {
			if (lower.includes(keywords[key] ?? '')) {
				score += weights[key] ?? 0;
			}
		}
		ranked.push({ index, score });
	}
	ranked.sort((a, b) => b.score - a.score || a.index - b.index);
	const selected: Array<{ index: number; text: string }> = [];
	let used = 0;
	for (const { index } of ranked) {
		const available = Math.max(0, budget - (used + SKETCH_LINE_OVERHEAD));
		if (available < SKETCH_MIN_LINE) {
			break;
		}
		const line = (plain[index] ?? '').trim();
		const text = `${passage.start + index}: ${clipFindBytes(line, Math.min(available, SKETCH_MAX_LINE))}`;
		used += Buffer.byteLength(text) + 1;
		selected.push({ index, text });
	}
	selected.sort((a, b) => a.index - b.index);
	return selected.map((entry) => entry.text).join('\n');
}

/**
 * 合并判官正例热区：不跨越未判区间；重叠区间取最大概率。
 * @param heat 热区列表
 * @param threshold 正例阈值
 */
export function mergeHeat(heat: readonly FindHeatRange[], threshold: number): FindHeatRange[] {
	const kept = heat
		.filter((range) => range.p >= threshold && range.p > 0 && range.start <= range.end)
		.sort((a, b) => a.start - b.start || a.end - b.end);
	const merged: FindHeatRange[] = [];
	for (const range of kept) {
		const last = merged[merged.length - 1];
		if (last && range.start <= last.end + 1) {
			last.end = Math.max(last.end, range.end);
			if (range.p > last.p) {
				last.p = range.p;
			}
			continue;
		}
		merged.push({ ...range });
	}
	return merged.sort((a, b) => b.p - a.p || a.start - b.start);
}

/** 取最强的前 limit 个热区（按概率降序，再按起点升序） */
export function rankedHeat(heat: readonly FindHeatRange[], limit: number): FindHeatRange[] {
	return heat
		.filter((range) => range.p > 0)
		.sort((a, b) => b.p - a.p || a.start - b.start)
		.slice(0, limit);
}

/** 取片段第一行非空内容作为热区预览 */
export function firstLineSnippet(passage: FindWindow, maxChars = 100): string {
	const line = splitFindLines(plainContent(passage)).find((item) => item.trim().length > 0) ?? '';
	return takeChars(line, maxChars);
}

