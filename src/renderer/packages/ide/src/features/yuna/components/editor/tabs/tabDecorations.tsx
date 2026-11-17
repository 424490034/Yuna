/**
 * tabDecorations — tab 视觉装饰（git 着色类 + 诊断角标）。
 * 从 EditorTabItem 拆出，保持 tab 单元组件轻量。
 */
import { useMemo, type ReactNode } from 'react';
import { aggregateTabMarkers, resolveTabBadgeDisplay } from '../../../utils/tabMarkers';

/** marker 的最小输入面（与 problemsCore 同构，避免直接依赖 monaco 类型） */
export interface TabMarkerLike {
	/** 资源 uri（含 toString） */
	resource: { toString(): string };
	/** 严重级别数值 */
	severity: number;
}

/** porcelain XY → 标签文件名 git 着色类（与文件树徽标同色板） */
export function tabGitClass(xy: string | undefined): string {
	const k = (xy ?? '').replace(/\./g, '').slice(-1).toLowerCase();
	switch (k) {
		case 'u':
			return ' ref-tab-label--git-u';
		case 'a':
			return ' ref-tab-label--git-a';
		case 'd':
			return ' ref-tab-label--git-d';
		case 'i':
			return ' ref-tab-label--git-i';
		case 'm':
			return ' ref-tab-label--git-m';
		default:
			return '';
	}
}

/** 主项目 tab 的 git 着色类（参考项目 tab 不参与主项目状态表） */
export function resolveTabGitClass(
	tab: { filePath: string; rootKey?: string },
	gitPathStatus: Record<string, { xy?: string } | undefined>
): string {
	if (tab.rootKey !== undefined && tab.rootKey !== 'main') {
		return '';
	}
	return tabGitClass(gitPathStatus[tab.filePath.trim().replace(/\\/g, '/')]?.xy);
}

/** 诊断角标（error 红 / warning 黄圆角数字；无 marker 不占位） */
export function TabDiagnosticBadge({
	modelUri,
	markers,
	ariaError,
	ariaWarning,
}: {
	modelUri: string | undefined;
	markers: readonly TabMarkerLike[] | undefined;
	ariaError: string;
	ariaWarning: string;
}): ReactNode {
	// 角标计数（error 优先；无 marker 不占位）
	const badge = useMemo(
		() => (modelUri && markers ? resolveTabBadgeDisplay(aggregateTabMarkers(markers, modelUri)) : null),
		[modelUri, markers]
	);
	if (!badge) {
		return null;
	}
	return (
		<span
			className={`ref-tab-badge ref-tab-badge--${badge.kind}`}
			aria-label={badge.kind === 'error' ? `${ariaError}: ${badge.count}` : `${ariaWarning}: ${badge.count}`}
		>
			{badge.count}
		</span>
	);
}
