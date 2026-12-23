/**
 * treeStatePersistence 单测 — 展开态持久化纯逻辑：键规范化、载荷校验、容量截断与读写。
 */

import { readLocal, writeLocal } from '../../../../../../agent-chat/src/utils/localStore';
import {
	MAX_TREE_STATE_KEYS,
	TREE_STATE_LS_KEY_PREFIX,
	TREE_STATE_VERSION,
	deriveTreeWorkspaceKey,
	isPersistedExpandedKey,
	normalizeExpandedKeys,
	normalizeTreeWorkspaceKey,
	parsePersistedTreeState,
	readPersistedTreeState,
	serializeTreeState,
	treeStateStorageKey,
	truncateExpandedKeys,
	writePersistedTreeState,
} from '../../../../../../agent-chat/src/explorer/treeStatePersistence';

jest.mock('../../../../../../agent-chat/src/utils/localStore', () => ({
	readLocal: jest.fn(),
	writeLocal: jest.fn(),
}));

const readLocalMock = readLocal as jest.Mock;
const writeLocalMock = writeLocal as jest.Mock;

beforeEach(() => {
	readLocalMock.mockReset();
	writeLocalMock.mockReset();
});

describe('normalizeTreeWorkspaceKey / treeStateStorageKey', () => {
	it('规范化反斜杠、尾分隔与大小写', () => {
		expect(normalizeTreeWorkspaceKey(' D:\\Code\\App\\ ')).toBe('d:/code/app');
		expect(normalizeTreeWorkspaceKey('d:/code/app///')).toBe('d:/code/app');
	});

	it('空值归一为空串', () => {
		expect(normalizeTreeWorkspaceKey(undefined)).toBe('');
		expect(normalizeTreeWorkspaceKey(null)).toBe('');
		expect(normalizeTreeWorkspaceKey('   ')).toBe('');
	});

	it('持久化键带前缀并规范化工作区标识', () => {
		expect(treeStateStorageKey('D:\\Code\\App')).toBe(`${TREE_STATE_LS_KEY_PREFIX}d:/code/app`);
		expect(treeStateStorageKey('')).toBe('');
	});
});

describe('deriveTreeWorkspaceKey', () => {
	it('显式 persistKey 优先于根键推导', () => {
		expect(deriveTreeWorkspaceKey('D:/work/a', [{ rootKey: 'd:/ref/b' }])).toBe('d:/work/a');
	});

	it('无显式键时拼接路径形态根键（常量主根不参与）', () => {
		expect(deriveTreeWorkspaceKey(undefined, [{ rootKey: 'main' }, { rootKey: 'D:\\Ref\\A' }])).toBe('d:/ref/a');
	});

	it('仅常量主根时返回空串（不持久化，避免跨工作区串用）', () => {
		expect(deriveTreeWorkspaceKey(undefined, [{ rootKey: 'main' }])).toBe('');
		expect(deriveTreeWorkspaceKey('', [])).toBe('');
	});
});

describe('isPersistedExpandedKey / normalizeExpandedKeys / truncateExpandedKeys', () => {
	it('合法展开键：普通目录、根目录与嵌套折叠标记键', () => {
		expect(isPersistedExpandedKey('main:')).toBe(true);
		expect(isPersistedExpandedKey('main:src/app')).toBe(true);
		expect(isPersistedExpandedKey('\u0001nest-collapsed\u0001main:src')).toBe(true);
		expect(isPersistedExpandedKey('d:/ref:lib')).toBe(true);
	});

	it('非法展开键：非字符串、空串、无冒号、超长', () => {
		expect(isPersistedExpandedKey(undefined)).toBe(false);
		expect(isPersistedExpandedKey(42)).toBe(false);
		expect(isPersistedExpandedKey('')).toBe(false);
		expect(isPersistedExpandedKey('main')).toBe(false);
		expect(isPersistedExpandedKey(`main:${'a'.repeat(5000)}`)).toBe(false);
	});

	it('过滤非法项并去重，保持首次出现顺序', () => {
		expect(normalizeExpandedKeys(['main:src', 'bad', 'main:src', 3, 'main:lib', 'main:'])).toEqual([
			'main:src',
			'main:lib',
			'main:',
		]);
	});

	it('超过容量上限时保留末尾（最近写入）的 2000 个', () => {
		const keys = Array.from({ length: MAX_TREE_STATE_KEYS + 500 }, (_, i) => `main:d${i}`);
		const truncated = truncateExpandedKeys(keys);
		expect(truncated).toHaveLength(MAX_TREE_STATE_KEYS);
		// 末尾=最近写入：前 500 个被淘汰
		expect(truncated[0]).toBe('main:d500');
		expect(truncated[MAX_TREE_STATE_KEYS - 1]).toBe(`main:d${MAX_TREE_STATE_KEYS + 499}`);
	});

	it('normalizeExpandedKeys 去重后同样保留末尾最近写入项', () => {
		const keys = Array.from({ length: MAX_TREE_STATE_KEYS + 10 }, (_, i) => `main:d${i}`);
		const normalized = normalizeExpandedKeys(keys);
		expect(normalized).toHaveLength(MAX_TREE_STATE_KEYS);
		expect(normalized[0]).toBe('main:d10');
		expect(normalized[normalized.length - 1]).toBe(`main:d${MAX_TREE_STATE_KEYS + 9}`);
	});

	it('未超限时返回副本而非原引用', () => {
		const keys = ['main:'];
		const result = truncateExpandedKeys(keys);
		expect(result).toEqual(keys);
		expect(result).not.toBe(keys);
	});
});

describe('parsePersistedTreeState / serializeTreeState', () => {
	it('解析合法载荷（含去重与非法项过滤）', () => {
		const raw = JSON.stringify({
			version: TREE_STATE_VERSION,
			expanded: ['main:src', 'bad', 'main:src', 'main:lib'],
			updatedAt: 1,
		});
		expect(parsePersistedTreeState(raw)).toEqual(['main:src', 'main:lib']);
	});

	it('版本不符、结构非法与坏 JSON 返回空数组', () => {
		expect(parsePersistedTreeState(JSON.stringify({ version: 999, expanded: ['main:'] }))).toEqual([]);
		expect(parsePersistedTreeState(JSON.stringify({ version: TREE_STATE_VERSION, expanded: 'main:' }))).toEqual([]);
		expect(parsePersistedTreeState('not-json')).toEqual([]);
		expect(parsePersistedTreeState('')).toEqual([]);
		expect(parsePersistedTreeState(undefined)).toEqual([]);
	});

	it('序列化写入版本号、时间戳并截断', () => {
		const keys = Array.from({ length: MAX_TREE_STATE_KEYS + 10 }, (_, i) => `main:d${i}`);
		const payload = JSON.parse(serializeTreeState(keys, 12345)) as {
			version: number;
			expanded: string[];
			updatedAt: number;
		};
		expect(payload.version).toBe(TREE_STATE_VERSION);
		expect(payload.updatedAt).toBe(12345);
		expect(payload.expanded).toHaveLength(MAX_TREE_STATE_KEYS);
	});

	it('序列化结果可被解析回放', () => {
		const restored = parsePersistedTreeState(serializeTreeState(['main:src', 'main:']));
		expect(restored).toEqual(['main:src', 'main:']);
	});
});

describe('readPersistedTreeState / writePersistedTreeState', () => {
	it('读取指定工作区持久化键并解析为集合', () => {
		readLocalMock.mockReturnValue(JSON.stringify({ version: TREE_STATE_VERSION, expanded: ['main:src'], updatedAt: 1 }));
		const set = readPersistedTreeState('D:/Work/A');
		expect(readLocalMock).toHaveBeenCalledWith(`${TREE_STATE_LS_KEY_PREFIX}d:/work/a`);
		expect([...set]).toEqual(['main:src']);
	});

	it('无数据/读取异常返回空集合', () => {
		readLocalMock.mockReturnValue(undefined);
		expect(readPersistedTreeState('D:/Work/A').size).toBe(0);
		readLocalMock.mockImplementation(() => {
			throw new Error('boom');
		});
		expect(readPersistedTreeState('D:/Work/A').size).toBe(0);
	});

	it('空工作区标识不读存储', () => {
		readLocalMock.mockClear();
		expect(readPersistedTreeState('').size).toBe(0);
		expect(readLocalMock).not.toHaveBeenCalled();
	});

	it('写入指定工作区持久化键与版本化载荷', () => {
		writePersistedTreeState('D:/Work/A', new Set(['main:src']), 999);
		expect(writeLocalMock).toHaveBeenCalledTimes(1);
		/** 写入键 */
		const [storageKey, raw] = writeLocalMock.mock.calls[0] as [string, string];
		expect(storageKey).toBe(`${TREE_STATE_LS_KEY_PREFIX}d:/work/a`);
		expect(JSON.parse(raw)).toEqual({ version: TREE_STATE_VERSION, expanded: ['main:src'], updatedAt: 999 });
	});

	it('空工作区标识不写存储；写入异常被吞掉', () => {
		writePersistedTreeState('', new Set(['main:']));
		expect(writeLocalMock).not.toHaveBeenCalled();
		writeLocalMock.mockImplementation(() => {
			throw new Error('boom');
		});
		expect(() => writePersistedTreeState('D:/Work/A', new Set(['main:']))).not.toThrow();
	});
});
