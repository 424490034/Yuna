/**
 * findSettingsCore — find（语义检索）设置解析
 *
 * 设置形状与 find.enabled 统一口径：off / on / auto。
 * auto 仅在 judge role 解析到 native judgment 后端时启用；yuan 当前没有
 * native judgment transport，因此 auto 等价 off，只有显式 on 才启用。
 * judgeModel 优先取 find 专属选择，其次复用 roleModels.judge，最后回退会话/默认模型。
 */

import { StoreStorageKey } from '../../../../../consts';
import { getIdeYunaSettingsStore } from '../ideYunaSettingsStore';

/** find 启用档位（与 find.enabled 一致） */
export type FindEnabled = 'auto' | 'on' | 'off';

/** find 设置 */
export interface FindSettings {
	/** 启用档位 */
	enabled: FindEnabled;
	/** 判官模型条目 id（空 = 依次回退 roleModels.judge / 会话模型 / 默认模型） */
	judgeModel?: string;
	/** 命中阈值（0~1；缺省沿用级联内置值） */
	hitThreshold?: number;
}

/** 默认设置：默认 auto；yuan 无 native judge，因此实际不启用 */
export const DEFAULT_FIND_SETTINGS: FindSettings = { enabled: 'auto' };

/** 档位白名单 */
const FIND_ENABLED_VALUES: readonly FindEnabled[] = ['auto', 'on', 'off'];

/** 读取设置根快照（统一 store key） */
function readSettingsRoot(): Record<string, unknown> | undefined {
	const raw = getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore);
	return raw && typeof raw === 'object' && !Array.isArray(raw)
		? (raw as Record<string, unknown>)
		: undefined;
}

/** 归一化 find 设置（非法档位回退 auto，空白判官模型丢弃，非法阈值丢弃） */
export function normalizeFindSettings(raw: unknown): FindSettings {
	if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
		return { ...DEFAULT_FIND_SETTINGS };
	}
	const input = raw as Record<string, unknown>;
	const enabled =
		typeof input.enabled === 'string' && FIND_ENABLED_VALUES.includes(input.enabled as FindEnabled)
			? (input.enabled as FindEnabled)
			: DEFAULT_FIND_SETTINGS.enabled;
	const judgeModel =
		typeof input.judgeModel === 'string' && input.judgeModel.trim()
			? input.judgeModel.trim()
			: undefined;
	const hitThreshold = normalizeHitThreshold(input.hitThreshold);
	return {
		enabled,
		...(judgeModel ? { judgeModel } : {}),
		...(hitThreshold !== undefined ? { hitThreshold } : {}),
	};
}

/** 归一命中阈值：仅接受有限数值且落在 (0, 1] 区间 */
function normalizeHitThreshold(value: unknown): number | undefined {
	if (typeof value !== 'number' || !Number.isFinite(value)) {
		return undefined;
	}
	if (value <= 0 || value > 1) {
		return undefined;
	}
	return Math.round(value * 100) / 100;
}

/** 读取当前 find 设置 */
export function readFindSettings(): FindSettings {
	const root = readSettingsRoot();
	return normalizeFindSettings(root?.find);
}

/**
 * 解析判官模型条目 id：
 * find.judgeModel → roleModels.judge → 会话模型 → defaultModel。
 * 返回 undefined 表示没有可用 judge 候选（on 档位下将 fail-open 回退词法 find）。
 */
export function readFindJudgeModelId(threadModelId?: string): string | undefined {
	const root = readSettingsRoot();
	const find = normalizeFindSettings(root?.find);
	if (find.judgeModel) {
		return find.judgeModel;
	}
	const roleModels =
		root?.roleModels && typeof root.roleModels === 'object' && !Array.isArray(root.roleModels)
			? (root.roleModels as Record<string, unknown>)
			: undefined;
	const roleJudge =
		typeof roleModels?.judge === 'string' && roleModels.judge.trim()
			? roleModels.judge.trim()
			: undefined;
	if (roleJudge) {
		return roleJudge;
	}
	if (threadModelId && threadModelId.trim()) {
		return threadModelId.trim();
	}
	const defaultModel =
		typeof root?.defaultModel === 'string' && root.defaultModel.trim()
			? root.defaultModel.trim()
			: undefined;
	return defaultModel;
}

/**
 * find 是否启用：auto 仅在 native judge 可用时启用（yuan 恒 false），
 * on 始终启用，off 关闭。
 */
export function shouldEnableFindTool(
	settings: FindSettings = readFindSettings(),
	hasNativeJudge = false,
): boolean {
	if (settings.enabled === 'on') {
		return true;
	}
	if (settings.enabled === 'auto') {
		return hasNativeJudge;
	}
	return false;
}

