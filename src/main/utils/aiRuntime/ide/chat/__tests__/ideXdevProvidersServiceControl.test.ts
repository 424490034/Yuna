/**
 * 常驻服务控制面的故障区分单测：
 * broker 连接失败（上抛 broker 故障）vs 按名未找到（返 undefined）vs
 * 守护进程传输故障（上抛，不伪装成未找到）；list 以错误态外露故障原因。
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { StoreStorageKey } from '../../../../../consts';
import { createDaemonClient } from '../../services/daemon/daemonClient';
import type { DaemonSnapshot } from '../../services/daemon/protocolTypes';
import { getIdeYunaSettingsStore } from '../ideYunaSettingsStore';
import { createServiceControl } from '../ideXdevProvidersCore';

// info 只替换守护进程客户端（建连结果可控），其余依赖保持真实实现
jest.mock('../../services/daemon/daemonClient', () => {
	const actual = jest.requireActual('../../services/daemon/daemonClient');
	return { ...actual, createDaemonClient: jest.fn() };
});

// info 被 mock 的建连函数（类型收窄到 jest mock）
const mockedCreateDaemonClient = createDaemonClient as jest.MockedFunction<typeof createDaemonClient>;

/** 设置快照根键（isServiceChannelEnabled 读取的嵌套根） */
const SETTINGS_ROOT_KEY = StoreStorageKey.IdeYunaSettingsStore;

/** 构造守护进程服务快照（toServiceView 所需字段齐备） */
function makeSnapshot(name: string): DaemonSnapshot {
	return {
		name,
		id: `${name}-1`,
		state: 'ready',
		createdAt: 1,
		startedAt: 1,
		readyAt: 2,
		restartCount: 0,
		outputBytes: 0,
		persist: true,
		detached: false,
	};
}

/** 构造可控守护进程客户端（按操作抛错或返回应答） */
function fakeClient(
	respond: (op: { op: string; name?: string }) => unknown,
): Awaited<ReturnType<typeof createDaemonClient>> {
	return {
		request: jest.fn(async (op: unknown) => respond(op as { op: string; name?: string })),
	} as unknown as Awaited<ReturnType<typeof createDaemonClient>>;
}

describe('createServiceControl 故障区分（broker vs 未找到）', () => {
	let root = '';

	// info 原始设置快照（用例结束后还原，避免污染同一 store 的其他用例）
	let originalSnapshot: unknown;

	beforeAll(() => {
		const store = getIdeYunaSettingsStore();
		originalSnapshot = store.get(SETTINGS_ROOT_KEY);
		const snapshot =
			originalSnapshot && typeof originalSnapshot === 'object'
				? (originalSnapshot as Record<string, unknown>)
				: {};
		const agent =
			snapshot.agent && typeof snapshot.agent === 'object'
				? (snapshot.agent as Record<string, unknown>)
				: {};
		// info 打开常驻服务能力开关（仅本用例文件进程内生效）
		store.set(SETTINGS_ROOT_KEY, { ...snapshot, agent: { ...agent, serviceChannelEnabled: true } });
	});

	beforeEach(() => {
		root = mkdtempSync(path.join(tmpdir(), 'svc-fault-'));
		mockedCreateDaemonClient.mockReset();
	});

	afterEach(() => {
		rmSync(root, { recursive: true, force: true });
	});

	afterAll(() => {
		const store = getIdeYunaSettingsStore();
		if (originalSnapshot === undefined) {
			store.delete(SETTINGS_ROOT_KEY);
		} else {
			store.set(SETTINGS_ROOT_KEY, originalSnapshot);
		}
	});

	it('broker 连接失败：find 上抛 broker 故障（而非「未找到服务」）', async () => {
		mockedCreateDaemonClient.mockRejectedValue(new Error('spawn broker ENOENT'));
		const control = createServiceControl(root);
		expect(control).toBeDefined();
		await expect(control!.find('web')).rejects.toThrow(/常驻服务 broker 连接失败[\s\S]*ENOENT/);
	});

	it('broker 连接失败：stdin/mode 走 requireRegistry 同样上抛 broker 故障', async () => {
		mockedCreateDaemonClient.mockRejectedValue(new Error('connect ECONNREFUSED 127.0.0.1:1'));
		const control = createServiceControl(root);
		await expect(control!.send('web', 'x')).rejects.toThrow(/常驻服务 broker 连接失败/);
		await expect(control!.mode('web', 'persist')).rejects.toThrow(/常驻服务 broker 连接失败/);
	});

	it('按名未找到：find 返回 undefined（守护进程 not-found 应答）', async () => {
		mockedCreateDaemonClient.mockResolvedValue(
			fakeClient((op) => {
				if (op.op === 'describe') throw new Error(`service ${op.name} not found`);
				return { daemons: [] };
			}),
		);
		const control = createServiceControl(root);
		expect(await control!.find('ghost')).toBeUndefined();
	});

	it('守护进程传输故障：find 上抛（不伪装成未找到）', async () => {
		mockedCreateDaemonClient.mockResolvedValue(
			fakeClient(() => {
				throw new Error('read ECONNRESET');
			}),
		);
		const control = createServiceControl(root);
		await expect(control!.find('web')).rejects.toThrow(/service status unavailable[\s\S]*ECONNRESET/);
	});

	it('守护进程传输故障：list 返回错误态（空清单 + error 行）', async () => {
		mockedCreateDaemonClient.mockResolvedValue(
			fakeClient(() => {
				throw new Error('read ECONNRESET');
			}),
		);
		const control = createServiceControl(root);
		const listed = await control!.list();
		expect(listed.services).toEqual([]);
		expect(listed.error).toContain('ECONNRESET');
	});

	it('按名命中：find 返回服务视图', async () => {
		mockedCreateDaemonClient.mockResolvedValue(
			fakeClient((op) => {
				if (op.op === 'describe') return { daemon: makeSnapshot(op.name ?? 'web') };
				return { daemons: [] };
			}),
		);
		const control = createServiceControl(root);
		const view = await control!.find('web');
		expect(view).toMatchObject({ name: 'web', state: 'ready', persist: true });
	});
});
