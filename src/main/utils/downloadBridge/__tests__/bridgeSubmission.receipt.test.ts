import { createBridgeSubmissionService } from '../bridgeSubmission';
import type { DownloadSubmitResult } from '../types';
import type { SubmitReceiptStore } from '../submitReceiptStore';
import type { StoredTrustedClient } from '../types';

/** 客户端存储替身 */
const createStore = () => ({
  touch: jest.fn(async () => undefined),
});

/**
 * 创建客户端
 * @returns 客户端
 */
const createClient = (): StoredTrustedClient =>
  ({
    id: 'client-1',
    browser: 'chrome',
    extensionId: 'ext-1',
  }) as unknown as StoredTrustedClient;

/**
 * 创建内存回执存储
 * @returns 回执存储
 */
const createReceipts = (): SubmitReceiptStore & {
  entries: Map<string, string>;
  active: Set<string>;
} => {
  const entries = new Map<string, string>();
  const active = new Set<string>();
  return {
    entries,
    active,
    get(clientId, submitId) {
      return entries.get(`${clientId}:${submitId}`) ?? null;
    },
    put(input) {
      entries.set(`${input.clientId}:${input.submitId}`, input.taskId);
      active.add(input.taskId);
    },
    isActive(taskId) {
      return active.has(taskId);
    },
  };
};

/**
 * 创建提交服务
 * @param submit 提交器
 * @param receipts 回执存储
 * @returns 提交服务
 */
const createService = (submit: jest.Mock, receipts: SubmitReceiptStore) =>
  createBridgeSubmissionService({
    submitter: { submit } as unknown as Parameters<
      typeof createBridgeSubmissionService
    >[0]['submitter'],
    store: createStore() as unknown as Parameters<
      typeof createBridgeSubmissionService
    >[0]['store'],
    receipts,
  });

describe('桥接提交持久幂等', () => {
  // 同一提交标识在内存缓存失效后仍由持久回执兜底
  it('重启后同一提交标识返回既有任务', async () => {
    const receipts = createReceipts();
    const submit = jest.fn(async () => ({
      taskId: 'task-1',
      duplicate: false,
    }));
    const client = createClient();

    const created = await createService(submit, receipts).submit(client, {
      url: 'https://example.com/a.bin',
      submitId: 'url:abc',
    });
    expect(created).toEqual({ taskId: 'task-1', duplicate: false });

    const reused = await createService(submit, receipts).submit(client, {
      url: 'https://example.com/a.bin',
      submitId: 'url:abc',
    });
    expect(reused).toEqual({ taskId: 'task-1', duplicate: true });
    expect(submit).toHaveBeenCalledTimes(1);
  });

  // 任务被移除后回执失效，允许重新创建
  it('回执任务被移除后重新提交会新建任务', async () => {
    const receipts = createReceipts();
    const submit = jest
      .fn()
      .mockResolvedValueOnce({ taskId: 'task-1', duplicate: false })
      .mockResolvedValueOnce({ taskId: 'task-2', duplicate: false });
    const client = createClient();
    const payload = { url: 'https://example.com/a.bin', submitId: 'url:abc' };

    await createService(submit, receipts).submit(client, payload);
    receipts.active.delete('task-1');

    const again = await createService(submit, receipts).submit(client, payload);
    expect(again).toEqual({ taskId: 'task-2', duplicate: false });
    expect(submit).toHaveBeenCalledTimes(2);
  });

  // 并发提交同一标识只执行一次
  it('并发提交同一标识合并为一次执行', async () => {
    let resolveSubmit: (value: DownloadSubmitResult) => void = () => undefined;
    const submit = jest.fn(
      () =>
        new Promise<DownloadSubmitResult>((resolve) => {
          resolveSubmit = resolve;
        }),
    );
    const client = createClient();
    const payload = { url: 'https://example.com/a.bin', submitId: 'url:abc' };
    const service = createService(submit, createReceipts());

    const first = service.submit(client, payload);
    const second = service.submit(client, payload);
    resolveSubmit({ taskId: 'task-1', duplicate: false });

    await expect(first).resolves.toEqual({
      taskId: 'task-1',
      duplicate: false,
    });
    await expect(second).resolves.toEqual({
      taskId: 'task-1',
      duplicate: true,
    });
    expect(submit).toHaveBeenCalledTimes(1);
  });
});
