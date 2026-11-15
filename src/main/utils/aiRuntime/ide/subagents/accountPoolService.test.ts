/**
 * accountPoolService 单测：账户池鉴权失败回填与同池账户切换。
 *
 * 设置与 provider 账户列表均以替身注入，不访问磁盘或网络。
 */

/** 可变的设置快照（供 mock 读取） */
const mockSettingsState: { raw: Record<string, unknown> } = { raw: {} };

/** 可变的账户候选（供 mock 读取） */
const mockAccountsState: { accounts: Array<{ id: string; enabled: boolean }> } = {
  accounts: [
    { id: 'a1', enabled: true },
    { id: 'a2', enabled: true },
  ],
};

jest.mock('../../../logger', () => ({
  aiLogger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

jest.mock('../chat/ideYunaSettingsStore', () => ({
  // 生产读取走 agent 域快照；mock 同步该路径，避免测试与真实存储结构脱节
  readIdeYunaAgentSettings: () => ({ accountPools: mockSettingsState.raw }),
  getIdeYunaSettingsStore: () => ({ get: () => undefined }),
}));

jest.mock('../../../openclaw/services/providers/provider-service', () => ({
  getProviderService: () => ({
    listAccounts: async () => mockAccountsState.accounts,
  }),
}));

import {
  getSubagentAccountPoolLease,
  handleSubagentAccountPoolAuthFailure,
  leaseSubagentAccountPool,
  noteAccountPoolAuthFailure,
  noteAccountPoolSuccess,
  prepareSubagentAccountPool,
  releaseSubagentAccountPool,
  resetAccountPoolRuntime,
} from './accountPoolService';

/** 构造双账户池设置 */
function useTwoAccountPool(): void {
  mockSettingsState.raw = {
    pools: {
      default: {
        label: '默认池',
        accounts: ['a1', 'a2'],
        limits: { maxConcurrent: 0, maxPerMinute: 0, maxPerSession: 0 },
      },
    },
    defaultPoolId: 'default',
  };
}

/** 派发并占用一个任务租约 */
async function leaseTask(taskId: string) {
  const prepared = await prepareSubagentAccountPool({ subagentName: 'task' });
  expect(prepared.status).toBe('ready');
  return leaseSubagentAccountPool({ taskId, sessionId: 'thread-1', prepared });
}

describe('accountPoolService auth failure', () => {
  beforeEach(() => {
    resetAccountPoolRuntime();
    useTwoAccountPool();
    mockAccountsState.accounts = [
      { id: 'a1', enabled: true },
      { id: 'a2', enabled: true },
    ];
  });

  it('401 后记录冷却并切换同池其他账户', async () => {
    const lease = await leaseTask('t-401');
    expect(lease.status).toBe('leased');
    expect(lease.accountId).toBe('a1');

    const next = handleSubagentAccountPoolAuthFailure({ taskId: 't-401', statusCode: 401 });
    expect(next).toMatchObject({ status: 'leased', poolId: 'default', accountId: 'a2' });
    expect(getSubagentAccountPoolLease('t-401')).toMatchObject({
      poolId: 'default',
      accountId: 'a2',
    });
  });

  it('429 后同样切换同池其他账户', async () => {
    const lease = await leaseTask('t-429');
    expect(lease.accountId).toBe('a1');

    const next = handleSubagentAccountPoolAuthFailure({ taskId: 't-429', statusCode: 429 });
    expect(next).toMatchObject({ status: 'leased', accountId: 'a2' });
    expect(getSubagentAccountPoolLease('t-429')?.accountId).toBe('a2');
  });

  it('并发上限为 1 时仍可切换同池其他账户', async () => {
    mockSettingsState.raw = {
      pools: {
        default: {
          accounts: ['a1', 'a2'],
          limits: { maxConcurrent: 1, maxPerMinute: 0, maxPerSession: 0 },
        },
      },
      defaultPoolId: 'default',
    };
    const lease = await leaseTask('t-limit');
    expect(lease.accountId).toBe('a1');

    const next = handleSubagentAccountPoolAuthFailure({ taskId: 't-limit', statusCode: 401 });
    expect(next).toMatchObject({ status: 'leased', accountId: 'a2' });
    expect(getSubagentAccountPoolLease('t-limit')?.accountId).toBe('a2');
  });

  it('租约成功不清冷却，真实请求成功后才恢复健康', async () => {
    mockSettingsState.raw = {
      pools: {
        default: {
          accounts: ['a1'],
          limits: { maxConcurrent: 0, maxPerMinute: 0, maxPerSession: 0 },
        },
      },
      defaultPoolId: 'default',
    };
    const first = await leaseTask('t-cool');
    expect(first.accountId).toBe('a1');

    // 唯一账户 401 后进入冷却，无其他账户可切换
    expect(
      handleSubagentAccountPoolAuthFailure({ taskId: 't-cool', statusCode: 401 }),
    ).toBeUndefined();
    releaseSubagentAccountPool('t-cool');

    // 新租约命中冷却账户时仍标注降级，说明租约未清除冷却
    const degraded = await leaseTask('t-degraded');
    expect(degraded.accountId).toBe('a1');
    expect(degraded.message).toContain('降级');
    releaseSubagentAccountPool('t-degraded');

    // 真实请求成功后才恢复健康
    noteAccountPoolSuccess('a1');
    const recovered = await leaseTask('t-recovered');
    expect(recovered.accountId).toBe('a1');
    expect(recovered.message).toContain('命中健康账户');
    releaseSubagentAccountPool('t-recovered');
  });

  it('成功标记只清除对应账户，其他账户保持冷却', async () => {
    noteAccountPoolAuthFailure('a1');
    noteAccountPoolAuthFailure('a2');
    noteAccountPoolSuccess('a1');

    const first = await leaseTask('t-only-a1');
    expect(first.accountId).toBe('a1');
    // a2 仍在冷却：即使负载更低也不会被选中
    const second = await leaseTask('t-only-a1-2');
    expect(second.accountId).toBe('a1');
    releaseSubagentAccountPool('t-only-a1');
    releaseSubagentAccountPool('t-only-a1-2');
  });

  it('非鉴权状态与未知任务安全跳过，不改变原租约', async () => {
    const lease = await leaseTask('t-500');
    expect(lease.accountId).toBe('a1');

    expect(handleSubagentAccountPoolAuthFailure({ taskId: 't-500', statusCode: 500 })).toBeUndefined();
    expect(getSubagentAccountPoolLease('t-500')?.accountId).toBe('a1');
    expect(handleSubagentAccountPoolAuthFailure({ taskId: 'missing', statusCode: 401 })).toBeUndefined();

    releaseSubagentAccountPool('t-500');
    expect(getSubagentAccountPoolLease('t-500')).toBeUndefined();
  });
});
