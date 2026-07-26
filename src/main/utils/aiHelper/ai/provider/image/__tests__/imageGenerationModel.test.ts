/**
 * @jest-environment node
 */
// info imageGenerationModel 单元测试
// info 覆盖同步/异步 transport、abort、onProgress、空响应等场景

import type {
  ImageGenerationSubmitInput,
  ImageGenerationTransport,
} from '../imageGenerationModel';
import { createImageGenerationModel } from '../imageGenerationModel';

// info 构造默认 doGenerate options
function makeOptions(
  overrides: Partial<
    Parameters<ReturnType<typeof createImageGenerationModel>['doGenerate']>[0]
  > = {},
) {
  return {
    prompt: 'a cat',
    n: 1,
    size: undefined,
    aspectRatio: undefined,
    seed: undefined,
    files: undefined,
    mask: undefined,
    providerOptions: {},
    abortSignal: undefined,
    headers: undefined,
    ...overrides,
  } as Parameters<
    ReturnType<typeof createImageGenerationModel>['doGenerate']
  >[0];
}

// info 测试套件
describe('createImageGenerationModel.doGenerate', () => {
  // info 异步 submit→poll 路径返回 URL 列表
  it('异步 submit→poll 路径返回 URL 列表', async () => {
    const transport: ImageGenerationTransport = {
      submit: jest.fn().mockResolvedValue({ taskId: 'task-1' }),
      poll: jest
        .fn()
        .mockResolvedValue(['https://img/1.png', 'https://img/2.png']),
    };
    const model = createImageGenerationModel('m', {
      provider: 'ppio',
      transport,
    });

    const result = await model.doGenerate(makeOptions());

    expect(result.images).toEqual(['https://img/1.png', 'https://img/2.png']);
    expect(result.warnings).toEqual([]);
    expect(result.response.modelId).toBe('m');
    expect(transport.poll).toHaveBeenCalledWith(
      'task-1',
      expect.objectContaining({ signal: undefined }),
    );
  });

  // info 同步路径直接返回 imageUrls
  it('同步路径直接返回 imageUrls，无需 poll', async () => {
    const transport: ImageGenerationTransport = {
      submit: jest.fn().mockResolvedValue({ imageUrls: ['https://img/sync.png'] }),
    };
    const model = createImageGenerationModel('m', {
      provider: 'ppio',
      transport,
    });

    const result = await model.doGenerate(makeOptions());

    expect(result.images).toEqual(['https://img/sync.png']);
  });

  // info poll 抛错时整体 reject（终端失败）
  it('poll 抛错时整体 reject', async () => {
    const transport: ImageGenerationTransport = {
      submit: jest.fn().mockResolvedValue({ taskId: 'task-1' }),
      poll: jest.fn().mockRejectedValue(new Error('Task failed')),
    };
    const model = createImageGenerationModel('m', {
      provider: 'ppio',
      transport,
    });

    await expect(model.doGenerate(makeOptions())).rejects.toThrow(
      'Task failed',
    );
  });

  // info 信号已中止时立即抛 AbortError 且不调用 submit
  it('信号已中止时立即抛 AbortError 且不调用 submit', async () => {
    const transport: ImageGenerationTransport = {
      submit: jest.fn(),
      poll: jest.fn(),
    };
    const model = createImageGenerationModel('m', {
      provider: 'ppio',
      transport,
    });
    const controller = new AbortController();
    controller.abort();

    await expect(
      model.doGenerate(makeOptions({ abortSignal: controller.signal })),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(transport.submit).not.toHaveBeenCalled();
  });

  // info poll 中途抛 AbortError 时整体传播
  it('poll 中途抛 AbortError 时整体传播', async () => {
    const abortError = new Error('Task polling aborted');
    abortError.name = 'AbortError';
    const transport: ImageGenerationTransport = {
      submit: jest.fn().mockResolvedValue({ taskId: 'task-1' }),
      poll: jest.fn().mockRejectedValue(abortError),
    };
    const model = createImageGenerationModel('m', {
      provider: 'ppio',
      transport,
    });

    await expect(model.doGenerate(makeOptions())).rejects.toMatchObject({
      name: 'AbortError',
    });
  });

  // info abort 后调用 transport.cancel 取消远端任务
  it('abort 后调用 transport.cancel 取消远端任务', async () => {
    const controller = new AbortController();
    const cancel = jest.fn().mockResolvedValue(undefined);
    const transport: ImageGenerationTransport = {
      submit: jest.fn().mockResolvedValue({ taskId: 'task-1' }),
      poll: jest.fn(
        async (_taskId, opts) =>
          new Promise<string[]>((_resolve, reject) => {
            opts.signal?.addEventListener('abort', () => {
              const error = new Error('Task polling aborted');
              error.name = 'AbortError';
              reject(error);
            });
          }),
      ),
      cancel,
    };
    const model = createImageGenerationModel('m', {
      provider: 'ppio',
      transport,
    });

    const promise = model.doGenerate(
      makeOptions({ abortSignal: controller.signal }),
    );
    // info 等待 poll 被调用
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    controller.abort();

    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    expect(cancel).toHaveBeenCalledWith('task-1');
  });

  // info 通过 providerOptions 透传 onProgress 与 providerParams
  it('通过 providerOptions 透传 onProgress 与 providerParams', async () => {
    const onProgress = jest.fn();
    let polledOnProgress: ((p: number) => void) | undefined;
    const transport: ImageGenerationTransport = {
      submit: jest.fn(async (input: ImageGenerationSubmitInput) => {
        expect(input.providerParams).toMatchObject({ model: 'mid', onProgress });

        return { taskId: 'task-1' };
      }),
      poll: jest.fn(async (_taskId, opts) => {
        polledOnProgress = opts.onProgress;
        opts.onProgress?.(42);

        return ['https://img/1.png'];
      }),
    };
    const model = createImageGenerationModel('m', {
      provider: 'ppio',
      transport,
    });

    await model.doGenerate(
      makeOptions({
        providerOptions: { ppio: { model: 'mid', onProgress } } as never,
      }),
    );

    expect(polledOnProgress).toBe(onProgress);
    expect(onProgress).toHaveBeenCalledWith(42);
  });

  // info submit 返回既无 taskId 也无 imageUrls 时返回空数组
  it('submit 返回既无 taskId 也无 imageUrls 时返回空数组', async () => {
    const transport: ImageGenerationTransport = {
      submit: jest.fn().mockResolvedValue({}),
    };
    const model = createImageGenerationModel('m', {
      provider: 'ppio',
      transport,
    });

    const result = await model.doGenerate(makeOptions());

    expect(result.images).toEqual([]);
  });

  // info 异步 taskId 由非 poll transport 返回时报错
  it('异步 taskId 由非 poll transport 返回时报错', async () => {
    const transport: ImageGenerationTransport = {
      submit: jest.fn().mockResolvedValue({ taskId: 'task-1' }),
    };
    const model = createImageGenerationModel('m', {
      provider: 'sync-provider',
      transport,
    });

    await expect(model.doGenerate(makeOptions())).rejects.toThrow(
      'sync-provider returned a task id but does not implement polling',
    );
  });
});
