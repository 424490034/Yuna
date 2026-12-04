/**
 * 围栏代码块行号对齐：折行后按逻辑行实测高度撑开行号单元格。
 */
import { useLayoutEffect, type RefObject } from 'react';
import { applyGutterLineHeights, measureCodeLogicalLineHeights } from '../../../utils/chatCodeGutter';

/** 行号对齐所需参数 */
interface UseCodeGutterAlignmentParams {
	/** 代码滚动区引用 */
	scrollRef: RefObject<HTMLDivElement | null>;
	/** 行号容器引用 */
	gutterRef: RefObject<HTMLDivElement | null>;
	/** 是否展示行号 */
	enabled: boolean;
	/** 是否开启自动换行 */
	wrapLines: boolean;
	/** 围栏原始代码 */
	code: string;
	/** 逻辑行数量 */
	lineCount: number;
}

/**
 * 在行号开启且自动换行时，按逻辑行实际渲染高度对齐行号；
 * 宽度变化经 ResizeObserver 在下一帧重测，卸载时清理观察器与待执行帧。
 * @param params 行号对齐参数
 */
export function useCodeGutterAlignment({
	scrollRef,
	gutterRef,
	enabled,
	wrapLines,
	code,
	lineCount,
}: UseCodeGutterAlignmentParams): void {
	useLayoutEffect(() => {
		const gutter = gutterRef.current;
		const scroll = scrollRef.current;
		if (!enabled || !gutter || !scroll) {
			return;
		}
		const codeElement = scroll.querySelector('pre code');
		if (!wrapLines || !(codeElement instanceof HTMLElement)) {
			applyGutterLineHeights(gutter, []);
			return;
		}
		// 同步量一次，避免首帧行号与代码错位
		const measure = () => {
			const heights = measureCodeLogicalLineHeights(codeElement, gutter.childElementCount);
			applyGutterLineHeights(gutter, heights);
		};
		measure();
		if (typeof ResizeObserver === 'undefined') {
			return;
		}
		// 宽度变化时在下一帧重测，避免拖动分栏期间同步抖动
		let frame: number | null = null;
		const observer = new ResizeObserver(() => {
			if (frame !== null) {
				return;
			}
			frame = window.requestAnimationFrame(() => {
				frame = null;
				measure();
			});
		});
		observer.observe(scroll);
		return () => {
			observer.disconnect();
			if (frame !== null) {
				window.cancelAnimationFrame(frame);
				frame = null;
			}
		};
	}, [scrollRef, gutterRef, enabled, wrapLines, code, lineCount]);
}
