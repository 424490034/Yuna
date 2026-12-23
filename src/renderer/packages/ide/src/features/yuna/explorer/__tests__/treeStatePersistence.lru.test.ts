/**
 * treeStatePersistence 增强单测 — 版本清理、旧格式兼容与「最久未活动」淘汰。
 */

import { readLocal, removeLocal, writeLocal } from '../../../../../../agent-chat/src/utils/localStore';
import {
	MAX_TREE_STATE_KEYS,
	TREE_STATE_LS_KEY_PREFIX,
	TREE_STATE_VERSION,
	TREE_STATE_VERSION_PREVIOUS,
	readPersistedTreeState,
	writePersistedTreeState,
} from '../../../../../../agent-chat/src/explorer/treeStatePersistence';

jest.mock('../../../../../../agent-chat/src/utils/localStore', () => ({
	readLocal: jest.fn(),
	writeLocal: jest.fn(),
	removeLocal: jest.fn(),
}));

const readLocalMock = readLocal as jest.Mock;
const writeLocalMock = writeLocal as jest.Mock;
const removeLocalMock = removeLocal as jest.Mock;

beforeEach(() => {
	readLocalMock.mockReset();
	writeLocalMock.mockReset();
	removeLocalMock.mockReset();
});

/** 工作区对应的存储键 */
function storageKeyOf(workspaceKey: string): string {
	return `${TREE_STATE_LS_KEY_PREFIX}${workspaceKey.toLowerCase()}`;
}

describe('版本校验与清理', () => {
	it('版本不符：读取返回空集合并清理该存储键', () => {
		/** 目标存储键 */
		const storageKey = storageKeyOf('D:/Work/ver');
		readLocalMock.mockReturnValue(JSON.stringify({ version: 999, expanded: ['main:src'], updatedAt: 1 }));
		expect(readPersistedTreeState('D:/Work/ver').size).toBe(0);
		expect(removeLocalMock).toHaveBeenCalledWith(storageKey);
	});

	it('上一版载荷兼容读取（无活动时间表按顺序推导）', () => {
		readLocalMock.mockReturnValue(
			JSON.stringify({ version: TREE_STATE_VERSION_PREVIOUS, expanded: ['main:', 'main:src'], updatedAt: 1 }),
		);
		expect([...readPersistedTreeState('D:/Work/legacy-v1')]).toEqual(['main:', 'main:src']);
		expect(removeLocalMock).not.toHaveBeenCalled();
	});

	it('最早的无版本数组格式兼容读取', () => {
		readLocalMock.mockReturnValue(JSON.stringify(['main:', 'main:lib']));
		expect([...readPersistedTreeState('D:/Work/legacy-array')]).toEqual(['main:', 'main:lib']);
	});
});

describe('最久未活动淘汰', () => {
	it('超过容量时按活动时间淘汰最久未活动的键（而非写入顺序）', () => {
		/** 目标存储键（cache 按存储键隔离，避免与其他用例串用） */
		const storageKey = storageKeyOf('D:/Work/a');
		// 上次落盘：a 活动时间很旧，b 稍早于本次写入时间（仍在保留窗口内）
		readLocalMock.mockReturnValue(
			JSON.stringify({
				version: TREE_STATE_VERSION,
				expanded: ['main:a', 'main:b'],
				updatedAt: 500,
				touchedAt: { 'main:a': 100, 'main:b': 4999 },
			}),
		);
		/** 本次写入的新目录键（与旧键合计超出容量 1 个） */
		const fresh = Array.from({ length: MAX_TREE_STATE_KEYS - 1 }, (_, i) => `main:n${i}`);
		writePersistedTreeState('D:/Work/a', [...fresh, 'main:a', 'main:b'], 5000);
		expect(writeLocalMock).toHaveBeenCalledTimes(1);
		const [writtenKey, raw] = writeLocalMock.mock.calls[0] as [string, string];
		expect(writtenKey).toBe(storageKey);
		/** 落盘载荷 */
		const payload = JSON.parse(raw) as {
			version: number;
			expanded: string[];
			updatedAt: number;
			touchedAt?: Record<string, number>;
		};
		expect(payload.version).toBe(TREE_STATE_VERSION);
		expect(payload.updatedAt).toBe(5000);
		expect(payload.expanded).toHaveLength(MAX_TREE_STATE_KEYS);
		// 最久未活动的 a 被淘汰，近期活动的 b 保留
		expect(payload.expanded).not.toContain('main:a');
		expect(payload.expanded).toContain('main:b');
		expect(payload.touchedAt?.['main:b']).toBe(4999);
		expect(payload.touchedAt?.['main:a']).toBeUndefined();
	});

	it('未超容量时保留全部键且不写入活动时间表', () => {
		writePersistedTreeState('D:/Work/small', ['main:', 'main:src'], 777);
		const [, raw] = writeLocalMock.mock.calls[0] as [string, string];
		expect(JSON.parse(raw)).toEqual({ version: TREE_STATE_VERSION, expanded: ['main:', 'main:src'], updatedAt: 777 });
	});
});
