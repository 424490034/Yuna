/**
 * 编辑器 PTY 终端运行时兼容出口。
 *
 * 实现统一收敛到 components/terminalShared/terminalRuntime，此处仅保持原导入路径可用。
 */
export {
	prepareTerminalPasteText,
	isTerminalAlternateScreen,
	playAudibleTerminalBell,
} from '../../terminalShared/terminalRuntime';
