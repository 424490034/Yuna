/**
 * 命令查询测试：按行定位命令、组装快照、输出区间提取。
 */
import type { IBuffer } from '@xterm/xterm';
import { buildCommandSnapshot, readOutputRange, resolveCommandForLine } from '../commandQuery';
import type { ICurrentPartialCommand, ITerminalCommand } from '../terminalCommand';

/** 构造仅含 translateToString/isWrapped 的伪缓冲区行 */
function makeLine(text: string, isWrapped = false) {
	return {
		text,
		isWrapped,
		translateToString: (_trim?: boolean, start?: number, end?: number) =>
			text.slice(start ?? 0, end ?? text.length),
	};
}

/** 由文本行数组构造伪缓冲区 */
function makeBuffer(lines: string[]): IBuffer {
	const rows = lines.map((t) => makeLine(t));
	return {
		baseY: 0,
		cursorX: 0,
		cursorY: 0,
		getLine: (y: number) => rows[y],
	} as unknown as IBuffer;
}

/** 构造完整命令（仅含 buildCommandSnapshot / findCommandForLine 需要的字段） */
function makeFullCommand(startLine: number, executedLine: number, endLine: number, command: string): ITerminalCommand {
	return {
		command,
		marker: { line: startLine },
		executedMarker: { line: executedLine },
		endMarker: { line: endLine },
		hasOutput: () => true,
	} as unknown as ITerminalCommand;
}

describe('readOutputRange', () => {
	it('提取行区间文本并去除结尾空行', () => {
		const buffer = makeBuffer(['$ ls', 'file1', 'file2', '$ ']);
		expect(readOutputRange(buffer, 1, 3)).toBe('file1\nfile2\n');
	});

	it('空区间返回空串', () => {
		const buffer = makeBuffer(['a']);
		expect(readOutputRange(buffer, 2, 1)).toBe('');
	});
});

describe('resolveCommandForLine', () => {
	const done = [makeFullCommand(0, 1, 3, 'ls'), makeFullCommand(4, 5, 8, 'pwd')];
	const current: ICurrentPartialCommand = { promptStartMarker: { line: 9 } } as unknown as ICurrentPartialCommand;

	it('行号落在已完成命令区间返回该命令', () => {
		expect(resolveCommandForLine(done, current, 1)).toBe(done[0]);
		expect(resolveCommandForLine(done, current, 6)).toBe(done[1]);
	});

	it('行号落在进行中命令提示符之后返回进行中命令', () => {
		expect(resolveCommandForLine(done, current, 10)).toBe(current);
	});

	it('行号早于任何命令返回 undefined', () => {
		const earlier: ICurrentPartialCommand = { promptStartMarker: { line: 20 } } as unknown as ICurrentPartialCommand;
		expect(resolveCommandForLine([makeFullCommand(5, 6, 8, 'x')], earlier, 0)).toBeUndefined();
	});

	it('进行中命令缺失提示符标记时不误判归属', () => {
		const noPrompt: ICurrentPartialCommand = { commandStartMarker: { line: 9 } } as unknown as ICurrentPartialCommand;
		expect(resolveCommandForLine(done, noPrompt, 10)).toBe(done[1]);
	});
});

describe('buildCommandSnapshot', () => {
	it('完整命令快照输出为执行行到结束行，并剥离命令行列', () => {
		const buffer = makeBuffer(['$ npm test', 'PASS', 'FAIL', 'done', '$ ']);
		const snapshot = buildCommandSnapshot({
			command: makeFullCommand(0, 1, 4, 'npm test'),
			buffer,
			currentCursorLine: 4,
			cwd: 'd:/repo',
		});
		expect(snapshot).toEqual({
			command: 'npm test',
			output: 'PASS\nFAIL\ndone',
			cwd: 'd:/repo',
			startLine: 0,
			endLine: 4,
		});
	});

	it('进行中命令以当前光标行为输出结束行', () => {
		const buffer = makeBuffer(['$ pwd', 'd:/repo', '']);
		const partial: ICurrentPartialCommand = {
			command: 'pwd',
			commandStartMarker: { line: 0 },
			commandExecutedMarker: { line: 1 },
		} as unknown as ICurrentPartialCommand;
		const snapshot = buildCommandSnapshot({ command: partial, buffer, currentCursorLine: 2, cwd: '' });
		expect(snapshot).toEqual({
			command: 'pwd',
			output: 'd:/repo',
			cwd: '',
			startLine: 0,
			endLine: 2,
		});
	});

	it('缺必要标记返回 undefined', () => {
		const partial = { command: 'x' } as unknown as ICurrentPartialCommand;
		expect(buildCommandSnapshot({ command: partial, buffer: makeBuffer([]), currentCursorLine: 0, cwd: '' })).toBeUndefined();
	});
});
