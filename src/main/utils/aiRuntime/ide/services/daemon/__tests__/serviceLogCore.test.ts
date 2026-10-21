/**
 * serviceLogCore 单测 — 日志行处理的纯逻辑。
 *
 * 覆盖：日志路径；头尾截取与行数钳制；关键字逐行过滤与非法正则；
 * 游标续读与越界游标；跟随等待的新内容判定。
 */

import path from 'node:path';

import {
	DAEMON_LOG_DEFAULT_TAIL_LINES,
	DAEMON_LOG_MAX_LINES,
	filterLinesByKeyword,
	hasNewContentSince,
	previousServiceLogPath,
	readSinceCursor,
	serviceLogPath,
	sliceLines,
} from '../serviceLogCore';

describe('日志路径', () => {
	it('当前代与上一代日志路径位于服务目录内', () => {
		expect(serviceLogPath(path.join('/tmp', 'svc'))).toBe(
			path.join('/tmp', 'svc', 'output.log'),
		);
		expect(previousServiceLogPath(path.join('/tmp', 'svc'))).toBe(
			path.join('/tmp', 'svc', 'output.previous.log'),
		);
	});
});

describe('sliceLines', () => {
	it('按行数从头部截取', () => {
		expect(sliceLines('a\nb\nc\nd', { lines: 2, head: true })).toBe('a\nb');
	});

	it('按行数从尾部截取', () => {
		expect(sliceLines('a\nb\nc\nd', { lines: 2, head: false })).toBe('c\nd');
	});

	it('行数超过上限时钳制到上限', () => {
		const text = Array.from({ length: 2000 }, (_, i) => `l${i}`).join('\n');
		const sliced = sliceLines(text, { lines: 99999, head: false }).split('\n');
		expect(sliced.length).toBe(DAEMON_LOG_MAX_LINES);
	});

	it('行数低于下限时钳制到 1', () => {
		expect(sliceLines('a\nb', { lines: 0, head: true })).toBe('a');
	});

	it('缺省尾行数常量在合理范围', () => {
		expect(DAEMON_LOG_DEFAULT_TAIL_LINES).toBeLessThanOrEqual(DAEMON_LOG_MAX_LINES);
	});
});

describe('filterLinesByKeyword', () => {
	it('只保留匹配行', () => {
		expect(filterLinesByKeyword('err one\nok\nerr two', 'err')).toBe('err one\nerr two');
	});

	it('非法正则报错', () => {
		expect(() => filterLinesByKeyword('x', '([')).toThrow(/invalid log regex/);
	});
});

describe('readSinceCursor', () => {
	it('返回游标之后的新内容并推进游标', () => {
		const result = readSinceCursor('hello world', 6);
		expect(result.text).toBe('world');
		expect(result.cursor).toBe(11);
	});

	it('游标超出文本长度时返回空内容且游标不变', () => {
		const result = readSinceCursor('short', 100);
		expect(result.text).toBe('');
		expect(result.cursor).toBe(100);
	});

	it('游标为负数时返回全文', () => {
		const result = readSinceCursor('abc', -1);
		expect(result.text).toBe('abc');
		expect(result.cursor).toBe(3);
	});
});

describe('hasNewContentSince', () => {
	it('内容增长时为真', () => {
		expect(hasNewContentSince('abc', 2)).toBe(true);
	});

	it('内容未增长时为假', () => {
		expect(hasNewContentSince('abc', 3)).toBe(false);
	});
});
