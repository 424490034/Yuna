/**
 * activityBadge — 活动栏视图容器角标聚合纯函数。
 *
 * 角标语义：数字角标（官方 NumberBadge），0 值不显示角标；
 * 聚合优先级：SCM 未提交变更 → 问题错误数 → 扩展待更新数
 * （源代码管理/问题为工作态强信号，优先于扩展市场弱信号）。
 */

/** 角标数值上限（超过按 1000 计，渲染层显示「999+」样式省略） */
const BADGE_COUNT_CAP = 1000;

/** 角标来源视图 */
export type ActivityBadgeKind = 'scm' | 'problems' | 'extensions';

/** 聚合结果（null = 隐藏角标） */
export interface ActivityBadge {
	/** 角标数值（已钳制） */
	count: number;
	/** 来源视图 */
	kind: ActivityBadgeKind;
}

/** 三数据源输入（不可达字段传 0 即降级隐藏） */
export interface ActivityBadgeSources {
	/** git 未提交变更数 */
	scmChanges: number;
	/** 问题错误数 */
	errorCount: number;
	/** 扩展待更新数 */
	extensionUpdates: number;
}

/** 单值钳制：负数/非有限数回落 0，小数向上取整，超过上限夹取 */
export function clampBadgeCount(value: number): number {
	if (!Number.isFinite(value) || value <= 0) {
		return 0;
	}
	return Math.min(BADGE_COUNT_CAP, Math.ceil(value));
}

/**
 * 聚合三数据源为单个角标：取第一个非零来源（优先级 SCM > problems > extensions）；
 * 全为 0 时返回 null（隐藏角标，与官方「无活动即无角标」一致）。
 */
export function aggregateActivityBadge(sources: ActivityBadgeSources): ActivityBadge | null {
	const scm = clampBadgeCount(sources.scmChanges);
	if (scm > 0) {
		return { count: scm, kind: 'scm' };
	}
	const problems = clampBadgeCount(sources.errorCount);
	if (problems > 0) {
		return { count: problems, kind: 'problems' };
	}
	const extensions = clampBadgeCount(sources.extensionUpdates);
	if (extensions > 0) {
		return { count: extensions, kind: 'extensions' };
	}
	return null;
}

/**
 * 解析源代码管理图标角标：仅 SCM 来源允许展示。
 * 问题/扩展来源的聚合结果不能挂到 SCM 图标，否则无改动时会误显示 999+。
 * @param badge 三源聚合结果
 * @returns SCM 角标或 null
 */
export function resolveScmActivityBadge(badge: ActivityBadge | null): ActivityBadge | null {
	return badge?.kind === 'scm' ? badge : null;
}
