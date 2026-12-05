/** 线程列表稳定版本：行版本有界计算、列表版本聚合、版本提示兼容 updatedAt */
import {
	boundedThreadTextDigest,
	computeThreadListVersion,
	computeThreadRowVersion,
	isThreadVersionUnchanged,
	parseThreadVersionHints,
	type ThreadVersionInput,
} from '../threadListVersion';

/** 构造行版本输入 */
function makeInput(overrides: Partial<ThreadVersionInput> = {}): ThreadVersionInput {
	return {
		id: 't1',
		updatedAt: 100,
		title: '会话',
		fileStateCount: 0,
		pinned: false,
		messages: [{ role: 'user', content: '你好' }],
		...overrides,
	};
}

describe('computeThreadRowVersion', () => {
	it('相同输入稳定同版本，不同类型变化产生不同版本', () => {
		const base = computeThreadRowVersion(makeInput());
		expect(computeThreadRowVersion(makeInput())).toBe(base);
		expect(computeThreadRowVersion(makeInput({ updatedAt: 101 }))).not.toBe(base);
		expect(computeThreadRowVersion(makeInput({ title: '新标题' }))).not.toBe(base);
		expect(computeThreadRowVersion(makeInput({ pinned: true }))).not.toBe(base);
		expect(
			computeThreadRowVersion(
				makeInput({ messages: [{ role: 'user', content: '再见' }] }),
			),
		).not.toBe(base);
	});

	it('末轮状态变化触发版本变化（增量列表可回传徽标状态）', () => {
		const base = computeThreadRowVersion(makeInput());
		expect(computeThreadRowVersion(makeInput({ turnStatus: 'error' }))).not.toBe(base);
		expect(
			computeThreadRowVersion(makeInput({ turnStatus: 'error' })),
		).toBe(computeThreadRowVersion(makeInput({ turnStatus: 'error' })));
	});

	it('末条消息变化触发版本变化（消息摘要参与）', () => {
		const base = computeThreadRowVersion(makeInput());
		const appended = computeThreadRowVersion(
			makeInput({
				messages: [
					{ role: 'user', content: '你好' },
					{ role: 'assistant', content: '收到' },
				],
			}),
		);
		expect(appended).not.toBe(base);
	});

	it('长文本摘要只取头尾，长度参与摘要且计算有界', () => {
		const long = 'a'.repeat(50_000);
		const digest = boundedThreadTextDigest(long);
		expect(digest.startsWith('50000:')).toBe(true);
		expect(boundedThreadTextDigest(`${long}b`)).not.toBe(digest);
	});
});

describe('computeThreadListVersion', () => {
	it('顺序或行版本变化都会改变快照版本', () => {
		const base = computeThreadListVersion([
			{ id: 'a', version: 'v1' },
			{ id: 'b', version: 'v1' },
		]);
		expect(
			computeThreadListVersion([
				{ id: 'a', version: 'v1' },
				{ id: 'b', version: 'v1' },
			]),
		).toBe(base);
		expect(
			computeThreadListVersion([
				{ id: 'b', version: 'v1' },
				{ id: 'a', version: 'v1' },
			]),
		).not.toBe(base);
		expect(
			computeThreadListVersion([
				{ id: 'a', version: 'v2' },
				{ id: 'b', version: 'v1' },
			]),
		).not.toBe(base);
	});
});

describe('版本提示解析与比对', () => {
	it('version 优先，缺失时兼容 updatedAt', () => {
		const hints = parseThreadVersionHints([
			{ id: 'a', version: 'v2' },
			{ id: 'b', updatedAt: 9 },
			{ id: '', version: 'x' },
			{ id: 'c' },
		]);
		expect(hints?.get('a')).toEqual({ id: 'a', version: 'v2' });
		expect(hints?.get('b')).toEqual({ id: 'b', updatedAt: 9 });
		expect(hints?.has('c')).toBe(false);
		expect(parseThreadVersionHints([])).toBeNull();
		expect(parseThreadVersionHints('bad')).toBeNull();
	});

	it('有 version 比 version，旧调用方回落 updatedAt', () => {
		expect(isThreadVersionUnchanged({ id: 'a', version: 'v1' }, 'v1', 1)).toBe(true);
		expect(isThreadVersionUnchanged({ id: 'a', version: 'v1' }, 'v2', 1)).toBe(false);
		expect(isThreadVersionUnchanged({ id: 'a', updatedAt: 1 }, 'v2', 1)).toBe(true);
		expect(isThreadVersionUnchanged({ id: 'a', updatedAt: 1 }, 'v2', 2)).toBe(false);
		expect(isThreadVersionUnchanged(undefined, 'v2', 2)).toBe(false);
	});
});
