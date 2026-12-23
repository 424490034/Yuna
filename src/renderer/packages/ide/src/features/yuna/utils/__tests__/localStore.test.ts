/**
 * localStore 测试：启动水合、历史 localStorage 迁移、写入回写主进程。
 */
jest.mock('../../../../../../agent-chat/src/utils/preferencesClient', () => ({
	hasPreferencesBackend: jest.fn(() => true),
	fetchPreferencesSnapshot: jest.fn(),
	pushPreferences: jest.fn(),
	removePreferences: jest.fn(),
}));

import {
	fetchPreferencesSnapshot,
	hasPreferencesBackend,
	pushPreferences,
} from '../../../../../../agent-chat/src/utils/preferencesClient';
import {
	flushLocalStore,
	hydrateLocalStore,
	readLocal,
	resetLocalStoreForTests,
	writeLocal,
} from '../../../../../../agent-chat/src/utils/localStore';

const mockHasBackend = jest.mocked(hasPreferencesBackend);
const mockSnapshot = jest.mocked(fetchPreferencesSnapshot);
const mockPush = jest.mocked(pushPreferences);

beforeEach(() => {
	resetLocalStoreForTests();
	window.localStorage.clear();
	mockHasBackend.mockReturnValue(true);
	mockSnapshot.mockResolvedValue({});
	mockPush.mockResolvedValue(undefined);
	mockPush.mockClear();
});

describe('hydrateLocalStore', () => {
	it('主进程快照优先于历史 localStorage', async () => {
		window.localStorage.setItem('yuna.search.settings', JSON.stringify({ maxResults: 1 }));
		mockSnapshot.mockResolvedValue({ 'yuna.search.settings': { maxResults: 2 } });
		await hydrateLocalStore();
		expect(readLocal('yuna.search.settings')).toEqual({ maxResults: 2 });
		// info 远端已有该键：历史键直接清理，不重复迁移
		expect(window.localStorage.getItem('yuna.search.settings')).toBeNull();
	});

	it('历史 localStorage 缺失键迁移到主进程并清理', async () => {
		window.localStorage.setItem('yuna.explorer.sortOrder', JSON.stringify('type'));
		window.localStorage.setItem('unrelated.key', 'keep');
		await hydrateLocalStore();
		expect(readLocal('yuna.explorer.sortOrder')).toBe('type');
		expect(mockPush).toHaveBeenCalledWith({ 'yuna.explorer.sortOrder': 'type' });
		expect(window.localStorage.getItem('yuna.explorer.sortOrder')).toBeNull();
		// info 非 IDE 命名空间不受影响
		expect(window.localStorage.getItem('unrelated.key')).toBe('keep');
	});

	it('浏览器模式退化为纯内存缓存', async () => {
		mockHasBackend.mockReturnValue(false);
		await hydrateLocalStore();
		writeLocal('yuna.test', 1);
		expect(readLocal('yuna.test')).toBe(1);
		await flushLocalStore();
		expect(mockPush).not.toHaveBeenCalled();
	});
});

describe('writeLocal 回写', () => {
	it('flush 时把内存写入推送到主进程', async () => {
		await hydrateLocalStore();
		writeLocal('yuna.test', { a: 1 });
		await flushLocalStore();
		expect(mockPush).toHaveBeenCalledWith({ 'yuna.test': { a: 1 } }, false);
	});
});
