/**
 * Harness 跳转意图纯逻辑单测：URL 解析、目标界面过滤、缺字段忽略
 */
import { readLaunchJumpIntent } from '../useHarnessRoute';

/** 改写当前 URL 的 query（jsdom 下替换整段 location 代价高，此处替换 search） */
const setSearch = (search: string): void => {
	window.history.replaceState(null, '', `/${search}`);
};

describe('Harness 跳转意图解析', () => {
	afterEach(() => {
		setSearch('');
	});

	it('target=harness 时解析出 taskId 与 threadId', () => {
		setSearch(`?jump=${encodeURIComponent(JSON.stringify({ target: 'harness', taskId: 'T-1', threadId: 'th-1' }))}`);
		expect(readLaunchJumpIntent()).toEqual({ taskId: 'T-1', threadId: 'th-1' });
	});

	it('target=ide 时不在 Harness 侧消费', () => {
		setSearch(`?jump=${encodeURIComponent(JSON.stringify({ target: 'ide', threadId: 'th-1' }))}`);
		expect(readLaunchJumpIntent()).toBeUndefined();
	});

	it('缺少 target 或字段为空时忽略', () => {
		setSearch(`?jump=${encodeURIComponent(JSON.stringify({ threadId: 'th-1' }))}`);
		expect(readLaunchJumpIntent()).toBeUndefined();

		setSearch(`?jump=${encodeURIComponent(JSON.stringify({ target: 'harness' }))}`);
		expect(readLaunchJumpIntent()).toBeUndefined();
	});

	it('无 jump 参数或内容损坏时不抛错', () => {
		setSearch('');
		expect(readLaunchJumpIntent()).toBeUndefined();

		setSearch('?jump=not-json');
		expect(() => readLaunchJumpIntent()).not.toThrow();
		expect(readLaunchJumpIntent()).toBeUndefined();
	});
});
