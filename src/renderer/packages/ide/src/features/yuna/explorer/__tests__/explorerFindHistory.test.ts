/**
 * explorerFindHistory 单测 — 查找历史纯逻辑：
 * 规整非法值、去重、最新在前、上限 10 条与读写键。
 */

import {
	normalizeFindHistory,
	pushFindHistory,
	readFindHistory,
	recordFindHistory,
	FIND_HISTORY_MAX,
	FIND_HISTORY_LS_KEY,
} from '../../../../../../agent-chat/src/explorer/explorerFindHistory';
import { readLocal, writeLocal } from '../../../../../../agent-chat/src/utils/localStore';

jest.mock('../../../../../../agent-chat/src/utils/localStore', () => ({
	readLocal: jest.fn(),
	writeLocal: jest.fn(),
}));

const readLocalMock = readLocal as jest.Mock;
const writeLocalMock = writeLocal as jest.Mock;

describe('normalizeFindHistory', () => {
	it('非数组回落空数组', () => {
		expect(normalizeFindHistory(undefined)).toEqual([]);
		expect(normalizeFindHistory(null)).toEqual([]);
		expect(normalizeFindHistory('abc')).toEqual([]);
	});

	it('过滤非字符串与空串并 trim', () => {
		expect(normalizeFindHistory([' a ', 1, '', null, 'b'])).toEqual(['a', 'b']);
	});

	it('去重且保留首次出现顺序', () => {
		expect(normalizeFindHistory(['a', 'b', 'a', 'c'])).toEqual(['a', 'b', 'c']);
	});

	it('最多保留 10 条', () => {
		const raw = Array.from({ length: 15 }, (_, i) => `q${i}`);
		const out = normalizeFindHistory(raw);
		expect(out).toHaveLength(FIND_HISTORY_MAX);
		expect(out[0]).toBe('q0');
		expect(out[9]).toBe('q9');
	});
});

describe('pushFindHistory', () => {
	it('最新词置顶并去重', () => {
		expect(pushFindHistory(['b', 'a'], 'a')).toEqual(['a', 'b']);
	});

	it('新词置顶', () => {
		expect(pushFindHistory(['b', 'a'], 'c')).toEqual(['c', 'b', 'a']);
	});

	it('空词不写入', () => {
		expect(pushFindHistory(['b'], '   ')).toEqual(['b']);
	});

	it('超出上限时丢弃最旧一条', () => {
		const prev = Array.from({ length: FIND_HISTORY_MAX }, (_, i) => `q${i}`);
		const next = pushFindHistory(prev, 'new');
		expect(next).toHaveLength(FIND_HISTORY_MAX);
		expect(next[0]).toBe('new');
		expect(next).not.toContain(`q${FIND_HISTORY_MAX - 1}`);
	});
});

describe('readFindHistory / recordFindHistory', () => {
	it('读取持久化键并规整', () => {
		readLocalMock.mockReturnValue(['b', 'a', 'a']);
		expect(readFindHistory()).toEqual(['b', 'a']);
		expect(readLocalMock).toHaveBeenCalledWith(FIND_HISTORY_LS_KEY);
	});

	it('记录新词时写回完整列表', () => {
		readLocalMock.mockReturnValue(['b']);
		expect(recordFindHistory('a')).toEqual(['a', 'b']);
		expect(writeLocalMock).toHaveBeenCalledWith(FIND_HISTORY_LS_KEY, ['a', 'b']);
	});
});
