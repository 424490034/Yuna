/**
 * editorLeftSidebarBadgeData — 活动栏角标数据聚合（SCM/问题/扩展三源接线纯逻辑）。
 */

import type { ActivityBadgeSources } from '../../utils/activityBadge';

/** 三源输入（不可达字段以 null 表示「数据不可达」，降级按 0 参与聚合） */
export interface SidebarBadgeInput {
	/** 主项目未提交变更数（git:status） */
	mainChanged: number;
	/** 参考项目未提交变更数（按根聚合） */
	referenceChanged: number;
	/** 问题错误数（Monaco markers） */
	errorCount: number;
	/** 扩展待更新数（市场比对；null = 数据不可达） */
	extensionUpdates: number | null;
}

/** 聚合为角标数据源（null 字段按 0 参与；全部为 0 时 aggregateActivityBadge 返回 null 隐藏） */
export function buildSidebarBadgeSources(input: SidebarBadgeInput): ActivityBadgeSources {
	return {
		scmChanges: Math.max(0, input.mainChanged) + Math.max(0, input.referenceChanged),
		errorCount: Math.max(0, input.errorCount),
		extensionUpdates: Math.max(0, input.extensionUpdates ?? 0),
	};
}
