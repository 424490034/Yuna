/**
 * tabMarkers — tab 角标（error/warning 数字）聚合纯函数。
 *
 * 数据源与问题面板同口径（Monaco markers，即官方 marker service 同口径数据），
 * 按 tab 的模型 uri 串聚合严重度计数；badge 视觉由渲染层按 error/warning 分色。
 */

/** Monaco MarkerSeverity 数值（Error=8 / Warning=4） */
const SEVERITY_ERROR = 8;
const SEVERITY_WARNING = 4;

/** marker 的最小输入面（与 problemsCore 同构，避免直接依赖 monaco 类型） */
export interface TabMarkerInput {
	/** 资源 uri（含 toString） */
	resource: { toString(): string };
	/** 严重级别数值 */
	severity: number;
}

/** tab 角标计数（error 优先展示由渲染层判定） */
export interface TabMarkerCounts {
	/** 错误数 */
	error: number;
	/** 警告数 */
	warning: number;
}

/**
 * 按模型 uri 聚合该文件的 error/warning 计数。
 * 无 marker / 仅 info-hint → 双零计数（渲染层不占位）。
 */
export function aggregateTabMarkers(markers: readonly TabMarkerInput[], modelUri: string): TabMarkerCounts {
	const counts: TabMarkerCounts = { error: 0, warning: 0 };
	for (const marker of markers) {
		if (marker.resource.toString() !== modelUri) {
			continue;
		}
		if (marker.severity === SEVERITY_ERROR) {
			counts.error += 1;
		} else if (marker.severity === SEVERITY_WARNING) {
			counts.warning += 1;
		}
	}
	return counts;
}

/** 角标展示判定：error 优先（官方 badge 语义：有错误显示错误数，否则显示警告数） */
export function resolveTabBadgeDisplay(counts: TabMarkerCounts): { kind: 'error' | 'warning'; count: number } | null {
	if (counts.error > 0) {
		return { kind: 'error', count: counts.error };
	}
	if (counts.warning > 0) {
		return { kind: 'warning', count: counts.warning };
	}
	return null;
}
