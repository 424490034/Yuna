import { deriveXdevFromCall, extractXdevDispatch } from './xdevDispatch';

describe('设备派发投影（渲染层）', () => {
	it('write + xd:// 目标 + JSON content → execute', () => {
		const xdev = deriveXdevFromCall('write', { path: 'xd://mcp__e2e__echo', content: '{"text":"ping"}' });
		expect(xdev?.tool).toBe('mcp__e2e__echo');
		expect(xdev?.mode).toBe('execute');
		expect(xdev?.args).toEqual({ text: 'ping' });
	});

	it('write + content 为 ?/help/空 → docs 模式', () => {
		for (const content of ['', '?', 'help']) {
			const xdev = deriveXdevFromCall('write', { path: 'xd://memory_search', content });
			expect(xdev?.mode).toBe('help');
		}
	});

	it('read + 裸 xd:// → 清单；read + xd://<tool> → 文档', () => {
		expect(deriveXdevFromCall('read', { path: 'xd://' })?.tool).toBe('xd://');
		expect(deriveXdevFromCall('read', { path: 'xd://memory_search' })?.mode).toBe('help');
	});

	it('非设备调用（非 xd:// 目标 / 非 read-write 工具）→ null', () => {
		expect(deriveXdevFromCall('read', { path: 'src/a.ts' })).toBeNull();
		expect(deriveXdevFromCall('grep', { path: 'xd://x' })).toBeNull();
		expect(deriveXdevFromCall('write', {})).toBeNull();
	});

	it('非法 JSON content：执行模式但无参数（执行通道报精确错误）', () => {
		const xdev = deriveXdevFromCall('write', { path: 'xd://dev', content: '{bad' });
		expect(xdev?.mode).toBe('execute');
		expect(xdev?.args).toBeUndefined();
	});

	it('extractXdevDispatch 仍支持 details 通道（优先于参数投影）', () => {
		const fromDetails = extractXdevDispatch({
			details: { xdev: { tool: 'dev1', mode: 'execute', tier: 'write' } },
		});
		expect(fromDetails?.tier).toBe('write');
		expect(extractXdevDispatch({})).toBeNull();
	});
});