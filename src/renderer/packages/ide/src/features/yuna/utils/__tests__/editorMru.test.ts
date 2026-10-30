/**
 * editorMru 单测：最近使用标签栈的置顶/去重/容量截断、
 * 循环游标（跳过已关闭 tab）、以及关闭 tab 的栈清理。
 */
import {
	EDITOR_MRU_MAX_LEN,
	nextMru,
	prevMru,
	pushMru,
	removeFromMru,
} from '../editorMru';

describe('pushMru', () => {
	it('新 tab 置顶入栈', () => {
		expect(pushMru(['tab:a', 'tab:b'], 'tab:c', EDITOR_MRU_MAX_LEN)).toEqual([
			'tab:c',
			'tab:a',
			'tab:b',
		]);
	});

	it('已存在 tab 激活时去重并置顶', () => {
		expect(pushMru(['tab:a', 'tab:b', 'tab:c'], 'tab:b', EDITOR_MRU_MAX_LEN)).toEqual([
			'tab:b',
			'tab:a',
			'tab:c',
		]);
	});

	it('超过容量时从栈底截断', () => {
		const full: string[] = [];
		for (let i = 0; i < 20; i++) {
			full.push(`tab:${i}`);
		}
		const next = pushMru(full, 'tab:new', 20);
		expect(next).toHaveLength(20);
		expect(next[0]).toBe('tab:new');
		expect(next).not.toContain('tab:19');
		expect(next).toContain('tab:0');
	});

	it('默认容量为 20', () => {
		expect(EDITOR_MRU_MAX_LEN).toBe(20);
	});
});

describe('nextMru', () => {
	it('当前 tab 的下一个为栈中次序后一位', () => {
		expect(nextMru(['tab:a', 'tab:b', 'tab:c'], 'tab:a', ['tab:a', 'tab:b', 'tab:c'])).toBe('tab:b');
	});

	it('到栈尾时循环回绕到栈顶', () => {
		expect(nextMru(['tab:a', 'tab:b', 'tab:c'], 'tab:c', ['tab:a', 'tab:b', 'tab:c'])).toBe('tab:a');
	});

	it('跳过已关闭的 tab', () => {
		expect(nextMru(['tab:a', 'tab:b', 'tab:c'], 'tab:a', ['tab:a', 'tab:c'])).toBe('tab:c');
	});

	it('当前 tab 不在栈中时返回栈中最近且非当前者', () => {
		expect(nextMru(['tab:a', 'tab:b'], 'tab:x', ['tab:a', 'tab:b', 'tab:x'])).toBe('tab:a');
	});

	it('仅剩当前 tab 一个有效项时返回 null', () => {
		expect(nextMru(['tab:a'], 'tab:a', ['tab:a'])).toBeNull();
	});

	it('空栈返回 null', () => {
		expect(nextMru([], 'tab:a', ['tab:a'])).toBeNull();
	});

	it('全部有效项均已关闭时返回 null', () => {
		expect(nextMru(['tab:a', 'tab:b'], 'tab:a', ['tab:a'])).toBeNull();
	});
});

describe('prevMru', () => {
	it('当前 tab 的上一个为栈中次序前一位', () => {
		expect(prevMru(['tab:a', 'tab:b', 'tab:c'], 'tab:b', ['tab:a', 'tab:b', 'tab:c'])).toBe('tab:a');
	});

	it('到栈顶时循环回绕到栈尾', () => {
		expect(prevMru(['tab:a', 'tab:b', 'tab:c'], 'tab:a', ['tab:a', 'tab:b', 'tab:c'])).toBe('tab:c');
	});

	it('跳过已关闭的 tab', () => {
		expect(prevMru(['tab:a', 'tab:b', 'tab:c'], 'tab:c', ['tab:b', 'tab:c'])).toBe('tab:b');
	});

	it('仅剩当前 tab 一个有效项时返回 null', () => {
		expect(prevMru(['tab:a'], 'tab:a', ['tab:a'])).toBeNull();
	});
});

describe('removeFromMru', () => {
	it('移除指定关闭 tab，其余保持顺序', () => {
		expect(removeFromMru(['tab:a', 'tab:b', 'tab:c'], ['tab:b'])).toEqual(['tab:a', 'tab:c']);
	});

	it('批量移除多个', () => {
		expect(removeFromMru(['tab:a', 'tab:b', 'tab:c'], ['tab:a', 'tab:c'])).toEqual(['tab:b']);
	});

	it('无命中时返回等价数组', () => {
		expect(removeFromMru(['tab:a'], ['tab:x'])).toEqual(['tab:a']);
	});
});
