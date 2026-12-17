/**
 * chat:abort 收敛韧性测试：
 * - 单个收尾步骤抛错不阻断后续清理，仍返回 ok 并回填队列；
 * - 慢 action 记录结构化告警日志（action / elapsedMs / thread）。
 */

import './helpers/messagePortPolyfill';
import './helpers/chatRpcMockEnv';
// info 隔离音频元数据包（仅声明 ESM 导入条件，Jest 解析链无法直接加载）
jest.mock(
  'music-metadata',
  () => ({
    loadMusicMetadata: jest.fn(async () => ({ parseFile: jest.fn(async () => ({ common: {} })) })),
  }),
  { virtual: true },
);
// info 隔离 osa 宿主进程守护模块：其依赖链会拉起主入口与窗口副作用
jest.mock('../../../../osa/serverHost/osaServerHost', () => ({
  osaServerPort: jest.fn(() => null),
}));

import chatRpc, { clearIdeChatStore, readSnapshot, writeSnapshot } from '../chatRpc';
import { abortIdeChat, pushIdeChatEvent } from '../../../../aiRuntime/ide/chat/ideChatService';
import type { IdeChatQueueItem } from '../../../../aiRuntime/ide/chat/ideChatQueue';
import { aiLogger } from '../../../../logger';

type ChatProps = Parameters<typeof chatRpc>[0];

/** 构造 chatRpc 入参（与 nodeServer 请求信封同构） */
function makeChatProps(action: string, args: unknown[]): ChatProps {
  return { requestBody: { body: { action, args, yunaWinId: 'w1' } } } as unknown as ChatProps;
}

/** 构造队列项 */
function queueItem(id: string, text: string): IdeChatQueueItem {
  return { id, createdAt: 1, status: 'queued', text };
}

/** 新建主线程并返回 id */
async function createThread(): Promise<string> {
  const created = (await chatRpc(makeChatProps('threads:create', []))) as unknown as { id: string };
  return created.id;
}

/** 向快照写入线程待发队列 */
function seedQueue(threadId: string, items: IdeChatQueueItem[]): void {
  const snapshot = readSnapshot();
  snapshot.pendingQueues[threadId] = items;
  writeSnapshot(snapshot);
}

const abortMock = abortIdeChat as unknown as jest.Mock;
const pushEventMock = pushIdeChatEvent as unknown as jest.Mock;

describe('chat:abort 收敛韧性', () => {
  beforeEach(() => {
    abortMock.mockReset();
    clearIdeChatStore();
    pushEventMock.mockClear();
  });

  it('中止步骤抛错时仍完成队列回填并返回 ok', async () => {
    const errorSpy = jest.spyOn(aiLogger, 'error').mockImplementation(() => undefined);
    try {
      abortMock.mockImplementation(() => {
        throw new Error('abort step boom');
      });
      const threadId = await createThread();
      seedQueue(threadId, [queueItem('q1', '待回填消息')]);

      const result = (await chatRpc(makeChatProps('chat:abort', [threadId]))) as unknown as {
        ok: boolean;
        error?: string;
      };
      expect(result.ok).toBe(true);
      expect(result.error).toBeUndefined();

      const flushed = pushEventMock.mock.calls
        .map((call) => call[1] as Record<string, unknown>)
        .find((event) => event.type === 'queue_flushed' && event.threadId === threadId);
      expect(flushed).toBeDefined();
      expect(readSnapshot().pendingQueues[threadId]).toBeUndefined();

      const errorCalls = (errorSpy.mock.calls as unknown[][]).map((call) =>
        call.map((part) => String(part)).join(' '),
      );
      expect(errorCalls.some((line) => line.includes('abort step boom') && line.includes(threadId))).toBe(
        true,
      );
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('慢 action 记录包含 action、耗时与线程的告警日志', async () => {
    const warnSpy = jest.spyOn(aiLogger, 'warn').mockImplementation(() => undefined);
    const nowSpy = jest.spyOn(performance, 'now');
    let clock = 1000;
    nowSpy.mockImplementation(() => clock);
    try {
      const threadId = await createThread();
      // info 首次进入请求耗时 5 秒，超过慢 action 阈值
      abortMock.mockImplementation(() => {
        clock += 5000;
      });

      await chatRpc(makeChatProps('chat:abort', [{ threadId }]));

      const warnLines = (warnSpy.mock.calls as unknown[][]).map((call) =>
        call.map((part) => String(part)).join(' '),
      );
      expect(
        warnLines.some(
          (line) =>
            line.includes('slow') &&
            line.includes('chat:abort') &&
            line.includes(threadId),
        ),
      ).toBe(true);
    } finally {
      nowSpy.mockRestore();
      warnSpy.mockRestore();
    }
  });
});
