/**
 * 命令检测内部逻辑测试：视口清理与命令行可信度判定。
 */
import type { IMarker, Terminal } from '@xterm/xterm';
import { applyCommandConfidence, removeCommandsInViewport } from '../commandDetectionInternals';
import type { ITerminalCommand } from '../terminalCommand';

/** 构造仅含视口清理所需字段的伪终端 */
function makeTerminal(baseY: number): Terminal {
	return { buffer: { active: { baseY } } } as unknown as Terminal;
}

/** 构造仅含标记字段的伪命令 */
function makeCommand(line: number): ITerminalCommand {
	return { marker: { line } as IMarker } as unknown as ITerminalCommand;
}

/** 构造可信度判定所需的伪命令（进行中命令形态：无 hasOutput） */
function makeConfidenceCommand(args: {
	confidence: 'low' | 'medium' | 'high';
	line: string;
	startX: number;
	promptStart?: boolean;
}): ITerminalCommand {
	return {
		command: 'old',
		commandLineConfidence: args.confidence,
		extractCommandLine: () => args.line,
		promptStartMarker: args.promptStart ? ({ line: 0 } as IMarker) : undefined,
		commandStartMarker: { line: 0 } as IMarker,
		commandExecutedMarker: { line: 1 } as IMarker,
		commandStartX: args.startX,
	} as unknown as ITerminalCommand;
}

describe('removeCommandsInViewport', () => {
	it('仅移除视口起点之后的命令', () => {
		const commands = [makeCommand(2), makeCommand(5), makeCommand(7)];
		removeCommandsInViewport(makeTerminal(5), commands);
		expect(commands.map((c) => c.marker?.line)).toEqual([2]);
	});

	it('视口内无命令时不改动', () => {
		const commands = [makeCommand(1)];
		removeCommandsInViewport(makeTerminal(5), commands);
		expect(commands).toHaveLength(1);
	});
});

describe('applyCommandConfidence', () => {
	it('high 可信度不改写命令行', () => {
		const command = makeConfidenceCommand({ confidence: 'high', line: 'changed', startX: 3, promptStart: true });
		applyCommandConfidence(command);
		expect(command.command).toBe('old');
		expect(command.commandLineConfidence).toBe('high');
	});

	it('单行且起始列非行首时判定 medium 并回填命令行', () => {
		const command = makeConfidenceCommand({ confidence: 'low', line: 'ls -la', startX: 3, promptStart: true });
		applyCommandConfidence(command);
		expect(command.command).toBe('ls -la');
		expect(command.commandLineConfidence).toBe('medium');
	});

	it('多行命令行仅回落 low', () => {
		const command = makeConfidenceCommand({ confidence: 'low', line: 'a\nb', startX: 3, promptStart: true });
		applyCommandConfidence(command);
		expect(command.command).toBe('a\nb');
		expect(command.commandLineConfidence).toBe('low');
	});

	it('起始列为行首（0）时仅回落 low', () => {
		const command = makeConfidenceCommand({ confidence: 'low', line: 'ls', startX: 0, promptStart: true });
		applyCommandConfidence(command);
		expect(command.commandLineConfidence).toBe('low');
	});

	it('缺提示符标记时仅回落 low', () => {
		const command = makeConfidenceCommand({ confidence: 'low', line: 'ls', startX: 3, promptStart: false });
		applyCommandConfidence(command);
		expect(command.commandLineConfidence).toBe('low');
	});
});
