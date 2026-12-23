/**
 * 「单轮最大工具步数」设置项的档位映射纯函数。
 *
 * 本模块定义的档位语义（主进程 agentSettingsResolveCore.resolveAgentMaxStepsFromRaw 同口径）：
 * - 0 = 不限制（后端解析为 Infinity）
 * - 正数 = 步数上限（向下取整生效）
 * - 未设置 / 负数 / 非法值 = 走默认上限
 *
 * 设计目的：面板显示值必须等于真实生效值，
 * 避免出现「界面显示默认 50、实际按不限制执行」这类显示撒谎。
 */

/** 默认档位（非数字选项，标识「未设置，沿用默认上限」） */
export const MAX_TOOL_ROUNDS_DEFAULT_OPTION = 'default';

/** 不限制档位（值为字符串 0，与后端 0 → Infinity 语义一致） */
export const MAX_TOOL_ROUNDS_UNLIMITED_OPTION = '0';

/** 面板固定提供的显式档位（不含默认与不限制） */
const FIXED_STEP_OPTIONS = [80, 100, 150, 200] as const;

/**
 * 把已生效的 maxToolRounds 原始值映射为选择器 value。
 *
 * - 0（不限制）→ '0'，绝不与「未设置」混同
 * - 任意正数 → 向下取整后的字符串（即使不在固定档位内也如实回显）
 * - 未设置 / 负数 / 非法值 → 'default'
 */
export function resolveMaxToolRoundsOptionValue(raw: unknown): string {
	// info 兼容历史落盘的字符串型设置（手改配置或旧版本写入）
	const n = typeof raw === 'string' ? Number(raw.trim()) : raw;
	if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) {
		return MAX_TOOL_ROUNDS_DEFAULT_OPTION;
	}
	if (n === 0) {
		return MAX_TOOL_ROUNDS_UNLIMITED_OPTION;
	}
	return String(Math.floor(n));
}

/**
 * 把选择器 value 反解为写入设置域的 maxToolRounds。
 *
 * - 'default' → undefined（交由后端按默认上限处理）
 * - 合法数字串 → 对应数字（'0' 即不限制）
 * - 非法输入 → undefined（避免写入 NaN 污染设置）
 */
export function parseMaxToolRoundsOptionValue(next: string): number | undefined {
	if (next === MAX_TOOL_ROUNDS_DEFAULT_OPTION) {
		return undefined;
	}
	const n = Number(next);
	if (!Number.isFinite(n) || n < 0) {
		return undefined;
	}
	return n;
}

/**
 * 构建下拉选项列表；当前生效值不在固定档位内时补一个自定义项，
 * 保证该值在下拉中可见、可被再次选中（否则受控 value 落在 options 外会显示成裸数字且点不回去）。
 */
export function buildMaxToolRoundsOptions(params: {
	defaultLabel: string;
	unlimitedLabel: string;
	current: unknown;
}): { value: string; label: string }[] {
	const options: { value: string; label: string }[] = [
		{ value: MAX_TOOL_ROUNDS_DEFAULT_OPTION, label: params.defaultLabel },
		...FIXED_STEP_OPTIONS.map((n) => ({ value: String(n), label: String(n) })),
		{ value: MAX_TOOL_ROUNDS_UNLIMITED_OPTION, label: params.unlimitedLabel },
	];
	const current = resolveMaxToolRoundsOptionValue(params.current);
	if (current === MAX_TOOL_ROUNDS_DEFAULT_OPTION) {
		return options;
	}
	if (!options.some((o) => o.value === current)) {
		// info 插到「不限制」之前，保持升序观感
		const insertAt = options.findIndex((o) => o.value === MAX_TOOL_ROUNDS_UNLIMITED_OPTION);
		options.splice(insertAt, 0, { value: current, label: current });
	}
	return options;
}

/**
 * 通用补项：为「当前生效值不在固定档位内」的数值下拉补一个当前值选项。
 *
 * 受控选择器的 value 若不在 options 内，触发按钮会退化成显示裸 value 字符串，
 * 且用户下一次改选后原值再也回不去；补项保证显示与可回选性一致。
 */
export function withCurrentNumericOption(
	base: { value: string; label: string }[],
	current: string
): { value: string; label: string }[] {
	if (!current || base.some((o) => o.value === current)) {
		return base;
	}
	return [...base, { value: current, label: current }];
}
