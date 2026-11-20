/**
 * breadcrumbReveal — 面包屑元素投影纯函数：文件段/符号链按 on/off/last 三态裁剪。
 *
 * 语义（面包屑配置项 filePath/symbolPath）：
 * - on：全部显示；off：隐藏；last：文件取最后一段、符号取链上最深一级。
 * 投影结果文件段在前、符号段在后，直接供渲染层展开。
 */
import type { BreadcrumbSegment, BreadcrumbSymbol } from './breadcrumbSymbols';

/** 路径/符号显示模式（官方默认 on） */
export type BreadcrumbDisplayMode = 'on' | 'off' | 'last';

/** 投影输入（segments/symbolChain 已由上游纯函数产出） */
export interface BreadcrumbRevealInput {
	/** 文件路径分段（目录段 + 文件段） */
	segments: BreadcrumbSegment[];
	/** 光标所在符号链（外层在前） */
	symbolChain: BreadcrumbSymbol[];
	/** 文件路径显示模式 */
	filePathMode: BreadcrumbDisplayMode;
	/** 符号链显示模式 */
	symbolPathMode: BreadcrumbDisplayMode;
}

/** 投影结果（文件段在前、符号段在后） */
export interface BreadcrumbRevealResult {
	/** 裁剪后的文件路径段 */
	fileSegments: BreadcrumbSegment[];
	/** 裁剪后的符号链段 */
	symbolSegments: BreadcrumbSymbol[];
}

/** 模式合法性守卫（脏配置回落 on） */
function normalizeMode(mode: BreadcrumbDisplayMode): BreadcrumbDisplayMode {
	return mode === 'off' || mode === 'last' ? mode : 'on';
}

/**
 * 按三态配置把文件段与符号链投影为渲染元素序列：
 * 文件段按 filePathMode 裁剪；符号链按 symbolPathMode 裁剪。
 */
export function projectBreadcrumbElements(input: BreadcrumbRevealInput): BreadcrumbRevealResult {
	const fileMode = normalizeMode(input.filePathMode);
	const symbolMode = normalizeMode(input.symbolPathMode);

	// 文件段：on 全量、last 仅末段（文件段）、off 清空
	const fileSegments =
		fileMode === 'off'
			? []
			: fileMode === 'last'
				? input.segments.slice(-1)
				: input.segments;

	// 符号段：on 全链、last 仅最深符号、off 清空
	const symbolSegments =
		symbolMode === 'off'
			? []
			: symbolMode === 'last'
				? input.symbolChain.slice(-1)
				: input.symbolChain;

	return { fileSegments, symbolSegments };
}
