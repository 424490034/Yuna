/**
 * wheelTabSwitch — 滚轮切换 tab 判定纯函数。
 *
 * 语义与参数：150ms 事件间隔阈值（MOUSE_WHEEL_EVENT_THRESHOLD）按 |deltaX|+|deltaY|
 * 放宽 2 倍容差以同时支持离散滚轮与连续触控板；1.5px 距离阈值忽略过细手势；
 * 设置 scrollToSwitchTabs 开=直接滚轮切换（Shift 反转为禁用），关=仅 Shift+滚轮切换。
 */

/** 事件间隔阈值（ms） */
export const MOUSE_WHEEL_EVENT_THRESHOLD = 150;

/** 距离阈值（px，低于忽略） */
export const MOUSE_WHEEL_DISTANCE_THRESHOLD = 1.5;

/** 判定输入 */
export interface WheelSwitchInput {
	/** 当前时间（ms） */
	now: number;
	/** 上次切换时间（ms） */
	lastSwitchTime: number;
	/** 滚轮 X 增量 */
	deltaX: number;
	/** 滚轮 Y 增量 */
	deltaY: number;
	/** Shift 按下 */
	shiftKey: boolean;
	/** 滚轮直接切换设置（开=无需 Shift） */
	scrollToSwitchTabs: boolean;
}

/** 判定结果 */
export interface WheelSwitchResult {
	/** 是否切换 */
	switch: boolean;
	/** 方向（1=下一个 / -1=上一个） */
	direction: 1 | -1;
}

/**
 * 判定本次滚轮事件是否触发 tab 切换。
 * 全部阈值取官方原值；方向取 deltaX+deltaY 符号。
 */
export function shouldSwitchByWheel(input: WheelSwitchInput): WheelSwitchResult {
	const none: WheelSwitchResult = { switch: false, direction: 1 };
	// 修饰键门禁：设置开=Shift 禁用；设置关=仅 Shift 启用
	if (input.scrollToSwitchTabs === true) {
		if (input.shiftKey) {
			return none;
		}
	} else if (!input.shiftKey) {
		return none;
	}
	// 节流：距上次事件过近则抑制（按 delta 绝对值放宽容差）
	if (
		input.now - input.lastSwitchTime <
		MOUSE_WHEEL_EVENT_THRESHOLD - 2 * (Math.abs(input.deltaX) + Math.abs(input.deltaY))
	) {
		return none;
	}
	// 距离阈值：过细手势忽略
	const distance = input.deltaX + input.deltaY;
	if (distance < -MOUSE_WHEEL_DISTANCE_THRESHOLD) {
		return { switch: true, direction: -1 };
	}
	if (distance > MOUSE_WHEEL_DISTANCE_THRESHOLD) {
		return { switch: true, direction: 1 };
	}
	return none;
}
