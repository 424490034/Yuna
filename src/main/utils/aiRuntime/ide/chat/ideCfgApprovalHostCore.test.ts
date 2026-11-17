// info 隔离窗口模块重依赖链（仅断言 applied 广播）
jest.mock('../../../routerWin/ide/yunaAppWindow', () => ({
  broadcastYunaSettingsChanged: jest.fn(),
}));

import {
  installCfgApprovalHost,
  listPendingCfgApprovals,
  resetCfgApprovalHostForTests,
  resolveCfgApproval,
  uninstallCfgApprovalHost,
  waitCfgApproval,
  type CfgApprovalRequestEvent,
} from './ideCfgApprovalHostCore';
import { resolveCfgWrite } from './ideCfgApprovalCore';
import type { SettingHandle } from '../settings/settingsRegistryCore';
import type { LayeredSettings } from '../settings/layeredSettingsCore';
import { broadcastYunaSettingsChanged } from '../../../routerWin/ide/yunaAppWindow';

const mockBroadcast = jest.mocked(broadcastYunaSettingsChanged);

/** 变更请求样本 */
const REQUEST = { path: 'agent.xdevTools', previous: 'true', value: 'false', save: false };

describe('cfg 审批等待器', () => {
  beforeEach(() => {
    resetCfgApprovalHostForTests();
    mockBroadcast.mockClear();
  });

  afterEach(() => {
    resetCfgApprovalHostForTests();
  });

  it('emit 审批事件；resolveCfgApproval 三态结算', async () => {
    const emitted: CfgApprovalRequestEvent[] = [];
    const promise = waitCfgApproval({
      threadId: 't1',
      signal: new AbortController().signal,
      emit: (event) => emitted.push(event),
      request: REQUEST,
    });
    expect(emitted).toHaveLength(1);
    expect(emitted[0].path).toBe('agent.xdevTools');
    expect(listPendingCfgApprovals()).toHaveLength(1);
    expect(resolveCfgApproval(emitted[0].approvalId, 'once')).toBe(true);
    await expect(promise).resolves.toBe('once');
    expect(listPendingCfgApprovals()).toHaveLength(0);
  });

  it('无对应等待器时 resolveCfgApproval 返回 false', () => {
    expect(resolveCfgApproval('nope', 'deny')).toBe(false);
  });

  it('中止按 deny 结算', async () => {
    const controller = new AbortController();
    const promise = waitCfgApproval({
      threadId: 't1',
      signal: controller.signal,
      emit: () => undefined,
      request: REQUEST,
    });
    controller.abort();
    await expect(promise).resolves.toBe('deny');
    expect(listPendingCfgApprovals()).toHaveLength(0);
  });

  it('超时按 timeout 结算', async () => {
    jest.useFakeTimers();
    try {
      const promise = waitCfgApproval({
        threadId: 't1',
        signal: new AbortController().signal,
        emit: () => undefined,
        request: REQUEST,
        decisionTimeoutMs: 1000,
      });
      jest.advanceTimersByTime(1000);
      await expect(promise).resolves.toBe('timeout');
    } finally {
      jest.useRealTimers();
    }
  });

  it('已中止信号不下发审批事件', async () => {
    const controller = new AbortController();
    controller.abort();
    const emitted: CfgApprovalRequestEvent[] = [];
    await expect(
      waitCfgApproval({
        threadId: 't1',
        signal: controller.signal,
        emit: (event) => emitted.push(event),
        request: REQUEST,
      }),
    ).resolves.toBe('deny');
    expect(emitted).toHaveLength(0);
  });
});

describe('cfg 审批宿主装配', () => {
  beforeEach(() => {
    resetCfgApprovalHostForTests();
    mockBroadcast.mockClear();
  });

  afterEach(() => {
    resetCfgApprovalHostForTests();
  });

  /** 最小设置句柄（boolean 型） */
  const handle = {
    id: 'agent.xdevTools',
    segments: ['agent', 'xdevTools'],
    definition: { id: 'agent.xdevTools', type: 'boolean', default: true },
    default: true,
    type: 'boolean',
    enumValues: [],
    isCredential: false,
    parse: (text: string) => text === 'true',
  } as unknown as SettingHandle;

  /** 分层设置桩（initial false → override 后可观察） */
  function makeSettings(): LayeredSettings {
    const overrides = new Map<string, unknown>();
    return {
      get: (h) => overrides.get(h.id) ?? h.default,
      resolve: async (h) => overrides.get(h.id) ?? h.default,
      layered: (h) => overrides.get(h.id) ?? h.default,
      provenance: () => 'default',
      set: () => undefined,
      override: (h, value) => overrides.set(h.id, value),
      unset: (h) => overrides.delete(h.id),
      clearOverride: (h) => overrides.delete(h.id),
      getLayerSnapshot: () => ({}),
    };
  }

  it('装配后写经审批并触发 applied 广播', async () => {
    const emitted: CfgApprovalRequestEvent[] = [];
    installCfgApprovalHost({
      threadId: 't1',
      signal: new AbortController().signal,
      emit: (event) => emitted.push(event),
    });
    const result = resolveCfgWrite({
      threadId: 't1',
      handle,
      value: false,
      save: false,
      settings: makeSettings(),
      settingsApproval: true,
      taskDepth: 0,
    });
    // info 审批入队为微任务：让出事件循环后断言 emit
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(emitted).toHaveLength(1);
    resolveCfgApproval(emitted[0].approvalId, 'once');
    await expect(result).resolves.toMatchObject({ outcome: 'applied' });
    expect(mockBroadcast).toHaveBeenCalledWith('agent.xdevTools');
  });

  it('卸载宿主后写操作抛错', async () => {
    installCfgApprovalHost({ threadId: 't1', signal: new AbortController().signal, emit: () => undefined });
    uninstallCfgApprovalHost();
    await expect(
      resolveCfgWrite({
        threadId: 't1',
        handle,
        value: false,
        save: false,
        settings: makeSettings(),
        settingsApproval: true,
        taskDepth: 0,
      }),
    ).rejects.toThrow();
  });

  it('per-write 信号优先于装配期信号：已中止的写按 deny 结算', async () => {
    // info 装配期信号存活，写信号已中止 → 审批等待应随写信号结算
    installCfgApprovalHost({
      threadId: 't1',
      signal: new AbortController().signal,
      emit: () => undefined,
    });
    const writeController = new AbortController();
    writeController.abort();
    const result = await resolveCfgWrite({
      threadId: 't1',
      handle,
      value: false,
      save: false,
      settings: makeSettings(),
      settingsApproval: true,
      taskDepth: 0,
      signal: writeController.signal,
    });
    expect(result.outcome).toBe('declined');
  });
});
