/**
 * terminalOutputSanitizeCore 单测 — 终端通道输出投喂模型前的净化。
 *
 * 覆盖：ANSI 控制序列剥离、纯文本原样保留、超长输出裁剪并给出提示。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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

	it('1MB 管道命令跳过分段压缩但仍保留尾部', () => {
		const head = 'EARLY-ERROR\n';
		const tail = 'TAIL-SUMMARY\n';
		const out = sanitizeTerminalOutputForModel({
			command: 'pnpm build | tee out.log',
			output: head + 'x'.repeat(1024 * 1024) + tail,
			exitCode: 0,
		});
		expect(out.text).toContain('omitted');
		expect(out.text).toContain('EARLY-ERROR');
		expect(out.text).toContain('TAIL-SUMMARY');
	});

	it('16MB 风格巨量输出单次裁剪并保留尾部', () => {
		const out = sanitizeTerminalOutputForModel({
			command: 'pnpm test',
			output: 'BEGIN\n' + 'y'.repeat(16 * 1024 * 1024) + '\nEND-MARKER',
			exitCode: 1,
		});
		expect(out.text.length).toBeLessThan(200_000);
		expect(out.text).toContain('BEGIN');
		expect(out.text).toContain('END-MARKER');
	});

	it('超限输出落盘到会话 local:// 根并提示回读地址', async () => {
		const artifactsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-terminal-spill-'));
		const first = 'HEAD-MARKER\n';
		const last = '\nTAIL-MARKER-6000';
		const out = sanitizeTerminalOutputForModel({
			command: 'node -e print',
			output: first + 'x'.repeat(300_000) + last,
			exitCode: 0,
			spill: { sessionId: 'thread-spill', artifactsDir },
		});
		expect(out.artifactPath).toMatch(/^local:\/\/\d+\.log$/);
		// info 截断提示只标注「已落盘」，回读地址由附加 notice 提供（调用方拼接 text+notice）
		expect(out.text).toContain('full output saved');
		expect(out.notice).toContain(out.artifactPath);
		const spillFile = path.join(artifactsDir, 'local', out.artifactPath.replace('local://', ''));
		const deadline = Date.now() + 3_000;
		let content = '';
		while (Date.now() < deadline) {
			content = fs.existsSync(spillFile) ? fs.readFileSync(spillFile, 'utf8') : '';
			if (content.includes('HEAD-MARKER') && content.includes('TAIL-MARKER-6000')) {
				break;
			}
			await new Promise((resolve) => setTimeout(resolve, 50));
		}
		expect(content).toContain('HEAD-MARKER');
		expect(content).toContain('TAIL-MARKER-6000');
	});
});
