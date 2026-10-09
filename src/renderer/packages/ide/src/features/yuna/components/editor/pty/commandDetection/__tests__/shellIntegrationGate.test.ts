/**
 * shellIntegrationGate 单测：富检测门控与 windowsPtyHeuristics 的消费行为。
 */
import { shouldDisableConptyCorrection } from '../shellIntegrationGate';
import { WindowsPtyHeuristics } from '../windowsPtyHeuristics';

describe('富检测门控 shouldDisableConptyCorrection', () => {
	it('置位时停用 conpty 校正', () => {
		expect(shouldDisableConptyCorrection(true)).toBe(true);
		expect(shouldDisableConptyCorrection(false)).toBe(false);
	});
});

describe('富检测接线（windowsPtyHeuristics 消费 isRichCommandDetection）', () => {
	/** 构造富检测置位的 host 桩（仅含启发式消费字段） */
	function makeRichHost(onExecuted: () => void): Record<string, unknown> {
		return {
			currentCommand: {
				commandStartMarker: { line: 0 },
				commandExecutedMarker: undefined as { line: number } | undefined,
				commandExecutedX: undefined as number | undefined,
			},
			commands: [],
			dimensions: { cols: 80, rows: 24 },
			commandMarkers: [],
			promptTerminator: undefined,
			promptInputValue: 'ls',
			promptGhostTextIndex: -1,
			isRichCommandDetection: true,
			isCommandStorageDisabled: false,
			clearCommandsInViewport: () => {},
			fireCommandStarted: () => {},
			fireCommandExecuted: onExecuted,
			fireCurrentCommandInvalidated: () => {},
		};
	}

	/** 构造最小终端桩（缓冲区光标行 3，registerMarker 落行 3） */
	function makeRichTerminal(): Record<string, unknown> {
		return {
			buffer: { active: { baseY: 0, cursorY: 3, cursorX: 5, getLine: () => null } },
			registerMarker: () => ({ line: 3 }),
			onCursorMove: () => ({ dispose: () => {} }),
		};
	}

	it('handleCommandExecuted：富检测时跳过光标标记推断，直接落执行标记', () => {
		let fired = 0;
		const host = makeRichHost(() => {
			fired += 1;
		});
		const h = new WindowsPtyHeuristics(makeRichTerminal() as never, host as never);
		h.handleCommandExecuted();
		// info 富检测路径：执行标记来自 C 序列时刻的 registerMarker，而非光标移动标记推断
		expect(fired).toBe(1);
		const current = host.currentCommand as { commandExecutedMarker?: { line: number } };
		expect(current.commandExecutedMarker?.line).toBe(3);
	});
});
