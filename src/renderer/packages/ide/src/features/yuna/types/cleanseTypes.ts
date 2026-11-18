/**
 * 清理修复渲染契约（CL5）
 * 主进程事件载荷与状态卡所需最小字段；渲染层不依赖主进程类型模块。
 */

/** 诊断展示字段 */
export interface CleanseDiagnosticView {
	checker: string;
	file?: string;
	line?: number;
	rule?: string;
	severity: 'error' | 'warning' | 'info';
	message: string;
}

/** 缺失检查器展示字段 */
export interface CleanseSkippedCheckerView {
	label: string;
	language: string;
	reason: string;
}

/** 失败上下文展示字段 */
export interface CleanseFailureContextView {
	stage: 'repair' | 'verify';
	batchIndex?: number;
	checker?: string;
	error: string;
	diagnostics?: CleanseDiagnosticView[];
}

/** 进度事件（与主进程 cleanse 循环事件同形） */
export type CleanseProgressEventView =
	| { type: 'round-start'; round: number; totalDiagnostics: number }
	| { type: 'round-finish'; round: number; remaining: number; repaired: number }
	| {
			type: 'batch-start';
			round: number;
			batchIndex: number;
			totalBatches: number;
			activeBefore: number;
			activeAfter: number;
	  }
	| {
			type: 'batch-finish';
			round: number;
			batchIndex: number;
			totalBatches: number;
			activeBefore: number;
			activeAfter: number;
			success: boolean;
	  };

/** 完成报告展示字段 */
export interface CleanseReportView {
	status: 'clean' | 'unresolved' | 'aborted';
	rounds: number;
	totalInitial: number;
	totalRepaired: number;
	totalRemaining: number;
	remainingDiagnostics: CleanseDiagnosticView[];
	unlocatableDiagnostics?: CleanseDiagnosticView[];
	failureContexts?: CleanseFailureContextView[];
}

/** 线程清理运行态快照（状态卡与完成卡数据源） */
export interface CleanseRunSnapshot {
	/** 运行 id */
	runId: string;
	/** 阶段：运行中 / 完成 / 失败 / 已停止 */
	phase: 'running' | 'done' | 'failed' | 'aborted';
	/** 当前轮次 */
	round: number;
	/** 当前批次（从 1 起） */
	currentBatch: number;
	/** 当前轮总批次 */
	totalBatches: number;
	/** 在跑批次 */
	activeBatches: number;
	/** 初始诊断总数 */
	totalDiagnostics: number;
	/** 已修复数 */
	repaired: number;
	/** 未修复数 */
	remaining: number;
	/** 缺失检查器 */
	skipped: CleanseSkippedCheckerView[];
	/** 无法定位诊断数 */
	unlocatable: number;
	/** 失败上下文数 */
	failureCount: number;
	/** 失败原因 */
	error?: string;
}
