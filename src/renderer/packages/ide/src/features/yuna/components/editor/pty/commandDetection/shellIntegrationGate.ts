/**
 * shellIntegrationGate：富检测与本地 conpty 校正启发式的互斥门控（纯逻辑）。
 * 富检测置位后 OSC 序列位置已可信，停用 conpty 标记校正，避免猜测造成的标记漂移；
 * 通道切换（收到首条序列卸载本地驱动）由引擎内联实现。
 */

/**
 * 是否停用 conpty 标记校正启发式（富检测确认后序列位置已可信，无需猜测）。
 */
export function shouldDisableConptyCorrection(richCommandDetection: boolean): boolean {
	return richCommandDetection;
}
