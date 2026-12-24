/**
 * Agent diff 解析 Hook：小 diff 同步解析，大 diff 下沉 worker 异步解析。
 */
import { useEffect, useMemo, useState } from 'react';
import { classifyUnifiedDiffLines } from '../../../utils/unifiedDiffLines';
import { parseUnifiedDiffInWorker, type ParsedUnifiedDiff } from '../../../utils/agentRenderWorkerClient';

/** 超过该字符数的 diff 下沉 worker 解析，避免主线程同步拆分/分类超大 diff */
const DIFF_WORKER_MIN_CHARS = 96 * 1024;

/**
 * 解析 diff 内容：小 diff 首帧同步可得，大 diff 解析完成前返回 null。
 * @param diff 原始 unified diff 文本
 * @returns 解析结果或 null
 */
export function useParsedDiff(diff: string): ParsedUnifiedDiff | null {
	const useWorker = diff.length >= DIFF_WORKER_MIN_CHARS;
	// 小 diff：同步解析，保证首帧即完整展示，不引入闪烁
	const syncParsed = useMemo<ParsedUnifiedDiff | null>(() => {
		if (useWorker) return null;
		const lines = diff.split('\n');
		return { lines, kinds: classifyUnifiedDiffLines(lines), truncated: false };
	}, [diff, useWorker]);
	// 大 diff：worker 解析结果；worker 失败时客户端已回退主线程解析
	const [asyncParsed, setAsyncParsed] = useState<ParsedUnifiedDiff | null>(null);

	useEffect(() => {
		if (!useWorker) {
			setAsyncParsed(null);
			return;
		}
		let cancelled = false;
		setAsyncParsed(null);
		void parseUnifiedDiffInWorker(diff).then(
			(parsed) => {
				if (!cancelled) setAsyncParsed(parsed);
			},
			() => {
				if (!cancelled) setAsyncParsed(null);
			}
		);
		return () => {
			cancelled = true;
		};
	}, [diff, useWorker]);

	return useWorker ? asyncParsed : syncParsed;
}
