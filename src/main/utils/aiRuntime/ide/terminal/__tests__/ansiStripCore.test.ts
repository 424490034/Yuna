/**
 * ansiStripCore 单测 — 终端输出 ANSI 控制序列剥离。
 *
 * 覆盖：颜色码、光标控制、OSC（BEL 与 ST 两种终止）、纯文本不变、异常输入不抛错。
 */

import { stripAnsiControlSequences } from '../ansiStripCore';

describe('stripAnsiControlSequences', () => {
	it('剥离颜色码', () => {
		expect(stripAnsiControlSequences('\u001b[31mred\u001b[0m')).toBe('red');
	});

	it('剥离光标控制序列', () => {
		expect(stripAnsiControlSequences('a\u001b[2Kb')).toBe('ab');
	});

	it('剥离 OSC 序列', () => {
		expect(stripAnsiControlSequences('\u001b]0;title\u0007text')).toBe('text');
	});

	it('剥离 OSC 的 ST 终止形态', () => {
		expect(stripAnsiControlSequences('\u001b]0;title\u001b\\text')).toBe('text');
	});

	it('纯文本不受影响', () => {
		expect(stripAnsiControlSequences('plain text\n第二行')).toBe('plain text\n第二行');
	});

	it('空串与异常输入不抛错', () => {
		expect(stripAnsiControlSequences('')).toBe('');
		expect(stripAnsiControlSequences('\u001b[')).toBe('\u001b[');
	});
});
