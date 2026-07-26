/**
 * @jest-environment node
 */
// info TraceFlushListener 单元测试
// info 验证 onDone/onError/onPaused 触发 saveSpans，flush 失败不阻断流

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import { TraceFlushListener } from '../TraceFlushListener';
import type { TraceStorageService } from '../../../../observability/storage/TraceStorageService';
import type {
  StreamChunkPayload,
  StreamDonePayload,
  StreamErrorPayload,
} from '../../types';

// info 创建 mock TraceStorageService
function createMockTraceStorageService(): {
  service: TraceStorageService;
  saveSpans: jest.Mock;
} {
  const saveSpans = jest.fn().mockResolvedValue(undefined);
  const service = { saveSpans } as unknown as TraceStorageService;
  return { service, saveSpans };
}

// info 创建 mock payload
const createDonePayload = (topicId: string): StreamDonePayload => ({
  topicId,
  executionId: 'exec-1',
  finalMessage: { role: 'assistant', content: 'done' },
});

const createErrorPayload = (topicId: string): StreamErrorPayload => ({
  topicId,
  executionId: 'exec-1',
  error: new Error('test error'),
});

const createChunkPayload = (topicId: string): StreamChunkPayload => ({
  topicId,
  executionId: 'exec-1',
  chunk: { type: 'text-delta', content: 'hello' },
});

describe('TraceFlushListener', () => {
  describe('基本属性', () => {
    it('id 格式为 persistence:trace:{topicId}', () => {
      const listener = new TraceFlushListener('topic-1');
      expect(listener.id).toBe('persistence:trace:topic-1');
    });

    it('kind 标记为 persistence，避免 broadcastTopicError 循环', () => {
      const listener = new TraceFlushListener('topic-1');
      expect(listener.kind).toBe('persistence');
    });

    it('isAlive 始终返回 true', () => {
      const listener = new TraceFlushListener('topic-1');
      expect(listener.isAlive()).toBe(true);
    });

    it('onChunk 为 no-op 不抛出', () => {
      const listener = new TraceFlushListener('topic-1');
      expect(() => listener.onChunk(createChunkPayload('topic-1'))).not.toThrow();
    });
  });

  describe('flush 触发', () => {
    it('onDone 调用 saveSpans', async () => {
      const { service, saveSpans } = createMockTraceStorageService();
      const listener = new TraceFlushListener('topic-1', service);

      await listener.onDone(createDonePayload('topic-1'));

      expect(saveSpans).toHaveBeenCalledTimes(1);
      expect(saveSpans).toHaveBeenCalledWith('topic-1');
    });

    it('onError 调用 saveSpans 保留错误现场', async () => {
      const { service, saveSpans } = createMockTraceStorageService();
      const listener = new TraceFlushListener('topic-1', service);

      await listener.onError(createErrorPayload('topic-1'));

      expect(saveSpans).toHaveBeenCalledTimes(1);
      expect(saveSpans).toHaveBeenCalledWith('topic-1');
    });

    it('onPaused 调用 saveSpans 保留暂停现场', async () => {
      const { service, saveSpans } = createMockTraceStorageService();
      const listener = new TraceFlushListener('topic-1', service);

      await listener.onPaused(createDonePayload('topic-1'));

      expect(saveSpans).toHaveBeenCalledTimes(1);
      expect(saveSpans).toHaveBeenCalledWith('topic-1');
    });
  });

  describe('容错与降级', () => {
    it('traceStorageService 未注入时 flush 为 no-op', async () => {
      // info 不传入 traceStorageService
      const listener = new TraceFlushListener('topic-1');

      // info 不抛出且不调用任何外部依赖
      await expect(listener.onDone(createDonePayload('topic-1'))).resolves.toBeUndefined();
    });

    it('saveSpans 抛出异常时不阻断流', async () => {
      const { service, saveSpans } = createMockTraceStorageService();
      saveSpans.mockRejectedValueOnce(new Error('trace write failed'));
      const listener = new TraceFlushListener('topic-1', service);

      // info flush 失败仅记录日志，不抛出
      await expect(listener.onError(createErrorPayload('topic-1'))).resolves.toBeUndefined();

      expect(saveSpans).toHaveBeenCalledWith('topic-1');
    });

    it('连续触发 onDone/onError/onPaused 每次都调用 saveSpans', async () => {
      const { service, saveSpans } = createMockTraceStorageService();
      const listener = new TraceFlushListener('topic-1', service);

      await listener.onDone(createDonePayload('topic-1'));
      await listener.onError(createErrorPayload('topic-1'));
      await listener.onPaused(createDonePayload('topic-1'));

      expect(saveSpans).toHaveBeenCalledTimes(3);
    });
  });
});
