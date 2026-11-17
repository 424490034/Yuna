/**
 * accountPoolService 等待窗口单测：任务在配额排队期间结束时不得登记泄漏租约。
 */

/** 可变的设置快照（供 mock 读取） */
const mockSettingsState: { raw: Record<string, unknown> } = { raw: {} };

jest.mock('../../../logger', () => ({
  aiLogger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

jest.mock('../chat/ideYunaSettingsStore', () => ({
  readIdeYunaAgentSettings: () => ({ accountPools: mockSettingsState.raw }),
  getIdeYunaSettingsStore: () => ({ get: () => undefined }),
}));

jest.mock('../../../openclaw/services/providers/provider-service', () => ({
  getProviderService: () => ({
    listAccounts: async () => [{ id: 'a1', enabled: true }],
  }),
}));

import {
  getAccountPoolRuntime,
  getSubagentAccountPoolLease,
  leaseSubagentAccountPool,
  prepareSubagentAccountPool,
  releaseSubagentAccountPool,
  resetAccountPoolRuntime,
} from './accountPoolService';

/** 构造并发上限为 1 的单账户池 */
function useSingleConcurrencyPool(): void {
  mockSettingsState.raw = {
    pools: {
      default: {
        accounts: ['a1'],
        limits: { maxConcurrent: 1, maxPerMinute: 0, maxPerSession: 0 },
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

/** 等待一段时间让排队流程进入等待 */
function wait(ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

describe('accountPoolService 等待窗口', () => {
  beforeEach(() => {
    resetAccountPoolRuntime();
    useSingleConcurrencyPool();
  });

  it('配额排队期间释放：不登记租约且不泄漏活跃配额', async () => {
    const holding = await leaseTask('t-hold');
    expect(holding.status).toBe('leased');
    expect(getAccountPoolRuntime().stats('default').active).toBe(1);

    const waiting = leaseTask('t-wait');
    await wait(30);
    releaseSubagentAccountPool('t-wait');
    releaseSubagentAccountPool('t-hold');

    const result = await waiting;
    expect(result.status).toBe('fallback-main');
    expect(getSubagentAccountPoolLease('t-wait')).toBeUndefined();
    expect(getAccountPoolRuntime().stats('default').active).toBe(0);
  });
});
