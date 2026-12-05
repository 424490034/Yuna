/**
 * 工具结果诊断的展示格式化纯函数。
 *
 * 负责严重度排序、去重、5 行阈值与最高严重度计算；不依赖 React 与 DOM，便于单测。
 */
import type { TFunction } from '../i18n';
import type {
	ToolDiagnostic,
	ToolDiagnosticSeverity,
} from '../../../../../../../shared/ide/toolDiagnostics';

/** 严重度展示顺序：error → warning → info → hint */
const SEVERITY_ORDER: Record<ToolDiagnosticSeverity, number> = {
	error: 0,
	warning: 1,
	info: 2,
	hint: 3,
};

/** 诊断区默认可见行数，超出折叠为 +N more */
export const MAX_VISIBLE_DIAGNOSTICS = 5;

/** 诊断去重键（严重度 + 位置 + 消息） */
function diagnosticKey(diagnostic: ToolDiagnostic): string {
	return [
		diagnostic.severity,
		diagnostic.file ?? '',
		diagnostic.line ?? '',
		diagnostic.column ?? '',
		diagnostic.message,
	].join('\u0000');
}

/** 按严重度、文件、行、列、消息排序（返回新数组，不改入参） */
export function sortDiagnostics(
	diagnostics: readonly ToolDiagnostic[],
): ToolDiagnostic[] {
	return diagnostics.slice().sort((a, b) => {
		const bySeverity = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
		if (bySeverity !== 0) {
			return bySeverity;
		}
		const byFile = (a.file ?? '').localeCompare(b.file ?? '');
		if (byFile !== 0) {
			return byFile;
		}
		const byLine = (a.line ?? 0) - (b.line ?? 0);
		if (byLine !== 0) {
			return byLine;
		}
		const byColumn = (a.column ?? 0) - (b.column ?? 0);
		if (byColumn !== 0) {
			return byColumn;
		}
		return a.message.localeCompare(b.message);
	});
}

/** 去重（保留首次出现顺序，返回新数组，不改入参） */
export function dedupeDiagnostics(
	diagnostics: readonly ToolDiagnostic[],
): ToolDiagnostic[] {
	const seen = new Set<string>();
	const out: ToolDiagnostic[] = [];
	for (const diagnostic of diagnostics) {
		const key = diagnosticKey(diagnostic);
		if (seen.has(key)) {
			continue;
		}
		seen.add(key);
		out.push(diagnostic);
	}
	return out;
}

/** 诊断区展示数据 */
export interface DiagnosticsView {
	/** 去重排序后的全量诊断 */
	items: ToolDiagnostic[];
	/** 首屏可见诊断（最多 5 行） */
	visible: ToolDiagnostic[];
	/** 被折叠隐藏的数量 */
	hiddenCount: number;
	/** 去重后总数 */
	total: number;
	/** 最高严重度（无诊断时为 null） */
	highestSeverity: ToolDiagnosticSeverity | null;
}

/** 构建诊断区展示数据：去重 → 排序 → 截断首屏 */
export function buildDiagnosticsView(
	diagnostics: readonly ToolDiagnostic[],
): DiagnosticsView {
	const items = sortDiagnostics(dedupeDiagnostics(diagnostics));
	const visible = items.slice(0, MAX_VISIBLE_DIAGNOSTICS);
	return {
		items,
		visible,
		hiddenCount: Math.max(0, items.length - visible.length),
		total: items.length,
		highestSeverity: items[0]?.severity ?? null,
	};
}

/** 格式化诊断位置：`file:line:column`；无文件时回退 `Lline:column` */
export function formatDiagnosticLocation(diagnostic: ToolDiagnostic): string {
	const line = diagnostic.line;
	const column = diagnostic.column;
	if (diagnostic.file) {
		if (line === undefined) {
			return diagnostic.file;
		}
		return column !== undefined
			? `${diagnostic.file}:${line}:${column}`
			: `${diagnostic.file}:${line}`;
	}
	if (line !== undefined) {
		return column !== undefined ? `L${line}:${column}` : `L${line}`;
	}
	return '';
}

/** 折叠查看更多文案（i18n 注入，便于按语言渲染 +N more） */
export function formatDiagnosticsMore(count: number, t: TFunction): string {
	return t('agent.diagnostics.more', { count });
}
