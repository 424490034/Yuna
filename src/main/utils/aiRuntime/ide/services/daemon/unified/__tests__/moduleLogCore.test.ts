/**
 * @jest-environment node
 */
// 模块统一日志：脱敏、限长与查询语义。

import {
	createModuleLog,
	createModuleLogger,
	redactModuleLogMessage,
} from '../moduleLogCore';

describe('模块日志脱敏', () => {
	// 凭据不出现，且被替换为占位符
	it('脱敏凭据', () => {
		const output = redactModuleLogMessage('Authorization: Bearer sk-live-123456 api_key=abc123');
		expect(output).not.toContain('sk-live-123456');
		expect(output).not.toContain('abc123');
		expect(output).toContain('<redacted>');
	});

	// 本机绝对路径不出现，且被替换为占位符
	it('脱敏本机绝对路径', () => {
		const paths = [
			'C:\\Users\\alice\\secret.txt',
			'/home/bob/x',
			'/var/tmp/secret',
			'\\\\srv\\share\\a',
			'file:///tmp/x',
		];
		for (const item of paths) {
			const output = redactModuleLogMessage(`open ${item} done`);
			expect(output).not.toContain(item);
			expect(output).toContain('<path>');
		}
	});

	// 普通 URL 不应被当成盘符路径
	it('不误伤普通 URL', () => {
		const output = redactModuleLogMessage('see https://example.com/path?q=1');
		expect(output).toContain('https://example.com/path?q=1');
	});
});

describe('模块日志采集与限长', () => {
	// 头部、尾部与关键字查询
	it('按尾部、头部与关键字查询', () => {
		const log = createModuleLog();
		log.append('info', 'alpha');
		log.append('warn', 'beta');
		log.append('error', 'gamma');
		const tail = log.text({ lines: 2, head: false });
		expect(tail).toContain('beta');
		expect(tail).toContain('gamma');
		expect(tail).not.toContain('alpha');
		expect(log.text({ lines: 1, head: true })).toContain('alpha');
		const grep = log.text({ lines: 10, head: false, grep: 'beta' });
		expect(grep).toContain('beta');
		expect(grep).not.toContain('gamma');
	});

	// 超过条目上限时淘汰最旧
	it('条目上限淘汰最旧条目', () => {
		const log = createModuleLog({ maxEntries: 3 });
		for (let index = 0; index < 5; index += 1) log.append('info', `m${index}`);
		expect(log.size()).toBe(3);
		const text = log.text({ lines: 10, head: true });
		expect(text).not.toContain('m0');
		expect(text).not.toContain('m1');
		expect(text).toContain('m4');
	});

	// 单条与总量都受限
	it('单条正文与总量限长', () => {
		const messageCapped = createModuleLog({ maxMessageChars: 10 });
		messageCapped.append('info', 'x'.repeat(50));
		expect(messageCapped.entries()[0].message.length).toBeLessThanOrEqual(10);

		const totalCapped = createModuleLog({ maxTotalChars: 30 });
		totalCapped.append('info', 'a'.repeat(20));
		totalCapped.append('info', 'b'.repeat(20));
		expect(totalCapped.text({ lines: 100, head: true }).length).toBeLessThanOrEqual(30);
	});

	// 游标只返回新增条目
	it('游标只返回新增', () => {
		const log = createModuleLog();
		log.append('info', 'one');
		const first = log.readSince(0);
		expect(first.text).toContain('one');
		log.append('info', 'two');
		const second = log.readSince(first.cursor);
		expect(second.text).not.toContain('one');
		expect(second.text).toContain('two');
	});

	// 写入器按级别转发
	it('写入器按级别追加', () => {
		const log = createModuleLog();
		const logger = createModuleLogger(log);
		logger.info('i');
		logger.warn('w');
		logger.error('e');
		const levels = log.entries().map((entry) => entry.level);
		expect(levels).toEqual(['info', 'warn', 'error']);
	});
});
