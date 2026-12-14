/**
 * 设备调用（xd://）派生单测
 */
import { deriveXdevFromCall, extractXdevFromDetail, resolveXdev } from '../xdev';

describe('deriveXdevFromCall', () => {
	it('read xd://<tool> 派生为文档模式', () => {
		expect(deriveXdevFromCall('read', { path: 'xd://clash' })).toEqual({ tool: 'clash', mode: 'help' });
	});

	it('write 带 JSON content 派生为执行模式', () => {
		expect(deriveXdevFromCall('write', { path: 'xd://clash', content: '{"a":1}' })).toEqual({
			tool: 'clash',
			mode: 'execute',
			args: { a: 1 },
		});
	});

	it('write 内容为 help 派生为文档模式', () => {
		expect(deriveXdevFromCall('write', { path: 'xd://clash', content: 'help' })).toEqual({
			tool: 'clash',
			mode: 'help',
		});
	});

	it('非 xd:// 路径或非 read/write 返回 null', () => {
		expect(deriveXdevFromCall('read', { path: '/tmp/a' })).toBeNull();
		expect(deriveXdevFromCall('edit_file', { path: 'xd://clash' })).toBeNull();
		expect(deriveXdevFromCall('read', null)).toBeNull();
	});
});

describe('extractXdevFromDetail', () => {
	it('读取 details.xdev 并透传 tier', () => {
		expect(
			extractXdevFromDetail({ xdev: { tool: 'clash', mode: 'execute', args: { x: 1 }, tier: 'write' } }),
		).toEqual({ tool: 'clash', mode: 'execute', args: { x: 1 }, tier: 'write' });
	});

	it('缺少 tool/mode 返回 null', () => {
		expect(extractXdevFromDetail({ xdev: { tool: 'clash' } })).toBeNull();
		expect(extractXdevFromDetail({})).toBeNull();
		expect(extractXdevFromDetail(null)).toBeNull();
	});
});

describe('resolveXdev', () => {
	it('优先 details，其次调用派生', () => {
		expect(resolveXdev({ xdev: { tool: 'a', mode: 'help' } }, 'read', { path: 'xd://b' })).toEqual({
			tool: 'a',
			mode: 'help',
		});
		expect(resolveXdev(undefined, 'read', { path: 'xd://b' })).toEqual({ tool: 'b', mode: 'help' });
	});
});
