/**
 * agent 设置域纯解析函数：工具步数上限的统一语义（主对话/子代理/团队专家共用口径）。
 * 与存储读取解耦（入参 unknown 快照值），便于单测与语义复用
 */

/**
 * 解析工具步数上限：
 * - 显式逃生口：0 / "0" / "unlimited" / "off"（大小写与首尾空白容忍）→ 不限制（Infinity）
 * - 有效正数（number 或数字串）→ 向下取整生效
 * - 其余（未设置 undefined/null、空串、负数、非数字串、布尔/对象等无效值）→ 回退 fallback 默认上限
 *   （无限步会让单问题在无缓存中转渠道按全价累计消耗数十万 token，未设置必须封顶）
 */
export function resolveAgentMaxStepsFromRaw(raw: unknown, fallback: number): number {
	if (typeof raw === 'number') {
		if (raw === 0) {
			return Number.POSITIVE_INFINITY;
		}
		return raw > 0 ? Math.floor(raw) : fallback;
	}
	if (typeof raw === 'string') {
		const normalized = raw.trim().toLowerCase();
		if (normalized === 'unlimited' || normalized === 'off') {
			return Number.POSITIVE_INFINITY;
		}
		if (normalized === '') {
			return fallback;
		}
		const n = Number(normalized);
		if (!Number.isFinite(n)) {
			return fallback;
		}
		if (n === 0) {
			return Number.POSITIVE_INFINITY;
		}
		return n > 0 ? Math.floor(n) : fallback;
	}
	return fallback;
}
