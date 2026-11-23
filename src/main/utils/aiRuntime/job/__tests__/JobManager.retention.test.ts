// info 文件处理作业管理器：取消完整性与终态裁剪测试
import { jobManager } from '../JobManager';
import { fileProcessorRegistry } from '../../inference/FileProcessorRegistry';

// info 复用进程内处理器注册表，注入轻量替身
jest.mock('../../inference/FileProcessorRegistry', () => ({
  fileProcessorRegistry: {
    get: jest.fn(),
  },
}));

// info 获取注册表替身
const registryGet = fileProcessorRegistry.get as jest.Mock;

// info 可控延迟对象
interface Deferred {
  promise: Promise<void>;
  resolve: () => void;
}

// info 创建可控延迟对象
function createDeferred(): Deferred {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

// info 轮询等待条件成立
async function waitFor(cond: () => boolean, timeoutMs = 3000): Promise<void> {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('waitFor 超时：条件未在限时内成立');
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

// info 注册文档转 Markdown 替身
function useDocumentHandler(
  documentToMarkdown: (
    filePath: string,
    options?: Record<string, unknown>,
    signal?: AbortSignal,
  ) => Promise<{ markdown: string }>,
): void {
  registryGet.mockReturnValue({
    id: 'test-processor',
    supportedFeatures: ['document_to_markdown'],
    isAvailable: () => true,
    imageToText: async () => ({ text: '' }),
    documentToMarkdown,
  });
}

describe('文件处理作业管理器维护', () => {
  afterEach(() => {
    registryGet.mockReset();
  });

  // info 取消运行中作业后即使处理器返回也不能落为完成
  test('取消运行中作业不会被处理器返回覆盖为完成', async () => {
    const deferred = createDeferred();
    let capturedSignal: AbortSignal | undefined;

    useDocumentHandler(async (_filePath, _options, signal) => {
      capturedSignal = signal;
      await deferred.promise;
      return { markdown: 'done' };
    });

    const jobId = await jobManager.createAndStart({
      mode: 'background',
      feature: 'document_to_markdown',
      processorId: 'test-processor',
      filePath: '/tmp/test.md',
    });

    await waitFor(() => jobManager.getJob(jobId)?.status === 'running');
    expect(capturedSignal?.aborted).toBe(false);
    expect(jobManager.cancel(jobId)).toBe(true);
    expect(capturedSignal?.aborted).toBe(true);

    deferred.resolve();
    await waitFor(() => jobManager.getJob(jobId)?.status === 'cancelled');
    expect(jobManager.getJob(jobId)?.status).toBe('cancelled');
    // info 终态作业不可重复取消
    expect(jobManager.cancel(jobId)).toBe(false);
  });

  // info 终态裁剪：超过保留期的作业被 cleanup 删除，队列深度归零
  test('终态作业按保留期裁剪', async () => {
    useDocumentHandler(async () => ({ markdown: 'ok' }));

    const ids: string[] = [];
    for (let index = 0; index < 3; index++) {
      const jobId = await jobManager.createAndStart({
        mode: 'background',
        feature: 'document_to_markdown',
        processorId: 'test-processor',
        filePath: `/tmp/file-${index}.md`,
      });
      ids.push(jobId);
    }

    await waitFor(() =>
      ids.every((id) => jobManager.getJob(id)?.status === 'completed'),
    );
    expect(jobManager.getQueueStats().completed).toBeGreaterThanOrEqual(3);

    await new Promise((resolve) => setTimeout(resolve, 5));
    jobManager.cleanup(0);

    for (const id of ids) {
      expect(jobManager.getJob(id)).toBeUndefined();
    }
    expect(jobManager.getQueueStats().total).toBe(0);
  });
});
