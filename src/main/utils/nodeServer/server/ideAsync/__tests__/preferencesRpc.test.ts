/**
 * preferencesRpc 测试：偏好快照/合并写入/删除与跨窗口广播。
 */
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
	broadcastToYunaWindows: jest.fn(),
}));

import { broadcastToYunaWindows } from '../../../../routerWin/ide/yunaAppWindow';
import preferencesRpc, { PREFERENCES_CHANGED_CHANNEL } from '../preferencesRpc';
import { clearPreferencesForTests, readPreferences } from '../preferencesStoreCore';

type Props = Parameters<typeof preferencesRpc>[0];

/** 构造 RPC 入参 */
function makeProps(body: Record<string, unknown>): Props {
	return { requestBody: { body } } as unknown as Props;
}

/** 广播 mock */
const mockBroadcast = jest.mocked(broadcastToYunaWindows);

beforeEach(() => {
	clearPreferencesForTests();
	mockBroadcast.mockClear();
});

describe('preferencesRpc', () => {
	it('snapshot 返回已写入偏好', async () => {
		await preferencesRpc(makeProps({ action: 'set', values: { 'yuna.test': { a: 1 } } }));
		const result = await preferencesRpc(makeProps({ action: 'snapshot' }));
		expect(result.ok).toBe(true);
		expect(result.values).toEqual({ 'yuna.test': { a: 1 } });
	});

	it('set 合并写入并广播完整变更集', async () => {
		await preferencesRpc(makeProps({ action: 'set', values: { a: 1 } }));
		await preferencesRpc(makeProps({ action: 'set', values: { b: 2 } }));
		expect(readPreferences()).toEqual({ a: 1, b: 2 });
		expect(mockBroadcast).toHaveBeenLastCalledWith(PREFERENCES_CHANGED_CHANNEL, {
			values: { b: 2 },
		});
	});

	it('remove 删除指定键并广播', async () => {
		await preferencesRpc(makeProps({ action: 'set', values: { a: 1, b: 2 } }));
		mockBroadcast.mockClear();
		const result = await preferencesRpc(makeProps({ action: 'remove', keys: ['a'] }));
		expect(result.ok).toBe(true);
		expect(readPreferences()).toEqual({ b: 2 });
		expect(mockBroadcast).toHaveBeenCalledWith(PREFERENCES_CHANGED_CHANNEL, {
			removed: ['a'],
		});
	});

	it('拒绝非法 action 与非法载荷', async () => {
		expect((await preferencesRpc(makeProps({ action: 'unknown' }))).ok).toBe(false);
		expect((await preferencesRpc(makeProps({ action: 'set', values: [] }))).ok).toBe(false);
		expect((await preferencesRpc(makeProps({ action: 'remove', keys: [1] }))).ok).toBe(false);
	});
});
