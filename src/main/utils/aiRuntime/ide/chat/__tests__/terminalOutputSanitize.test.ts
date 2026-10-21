/**
 * terminalOutputSanitizeCore 单测 — 终端通道输出投喂模型前的净化。
 *
 * 覆盖：ANSI 控制序列剥离、纯文本原样保留、超长输出裁剪并给出提示。
 */

import { sanitizeTerminalOutputForModel } from '../terminalOutputSanitizeCore';

describe('sanitizeTerminalOutputForModel', () => {
	it('剥离 ANSI 控制序列', () => {
		const out = sanitizeTerminalOutputForModel({
			command: 'ls',
			output: '\u001b[31mred\u001b[0m',
			exitCode: 0,
		});
		expect(out.text).toContain('red');
		expect(out.text).not.toContain('\u001b');
	});

	it('保留可打印内容原样', () => {
		const out = sanitizeTerminalOutputForModel({
			command: 'ls',
			output: 'a\nb',
			exitCode: 0,
		});
		expect(out.text).toBe('a\nb');
	});

	it('超长输出被裁剪并给出提示', () => {
		const out = sanitizeTerminalOutputForModel({
			command: 'ls',
			output: 'x'.repeat(200_000),
			exitCode: 0,
		});
		expect(out.text.length).toBeLessThan(200_000);
		expect(out.text).toContain('omitted');
	});
});
