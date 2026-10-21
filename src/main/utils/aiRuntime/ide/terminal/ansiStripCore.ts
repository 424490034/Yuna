/* eslint-disable no-control-regex -- 终端输出清洗必须显式匹配 ESC/控制字符，属规则允许的特殊场景 */
/**
 * ansiStripCore — 终端输出 ANSI 控制序列剥离核心。
 *
 * 纯函数模块：移除颜色（CSI）、光标控制（CSI）与窗口标题（OSC）序列，
 * 其余可打印内容原样保留。仅作用于「返回给模型的副本」，
 * 会话自身的输出缓冲保持原始内容不变。
 */

/** 剥离 ANSI 控制序列（CSI / OSC / 其他 ESC 引导序列） */
export function stripAnsiControlSequences(input: string): string {
	return input
		// info OSC：ESC ] ... BEL 或 ESC ] ... ESC \
		.replace(/\u001B\][^\u0007\u001B]*(?:\u0007|\u001B\\)/g, '')
		// info CSI：ESC [ 参数 中间字节 终字节
		.replace(/\u001B\[[0-?]*[ -/]*[@-~]/g, '')
		// info 其余 ESC 引导序列（两字符形式）
		.replace(/\u001B[@-Z\\-_]/g, '');
}
