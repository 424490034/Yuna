/**
 * @jest-environment node
 */
// info 计划并发租约中间件单测：凭证作用域串行、无 plan 直通、异常/取消释放

import type {
  LanguageModelV3,
  LanguageModelV3CallOptions,
  LanguageModelV3GenerateResult,
  LanguageModelV3StreamPart,
} from '@ai-sdk/provider';
import {
  resetProviderPlanCapLanesForTest,
  wrapModelWithProviderPlanCap,
} from '../providerPlanCapMiddleware';

/** 等待一轮宏任务，驱动排队者被唤醒 */
function flush(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

/** 可控生成闸门 */
interface Deferred {
  /** 闸门 Promise */
  promise: Promise<void>;
  /** 打开闸门 */
  open: () => void;
}

/** 构造一次性闸门 */
function createDeferred(): Deferred {
  let open!: () => void;
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}

/** 假模型并发统计 */
interface FakeStats {
  /** 当前打开的流数 */
  activeStream: number;
  /** 流并发峰值 */
  maxActiveStream: number;
  /** 当前生成数 */
  activeGenerate: number;
  /** 生成并发峰值 */
  maxActiveGenerate: number;
}

/** 假模型配置 */
interface FakeModelOptions {
  /** 生成闸门（阻塞在途生成） */
  generateGate?: () => Promise<void>;
  /** 首次流调用是否抛错 */
  streamShouldThrowOnce?: boolean;
  /** 首次生成是否抛错 */
  generateShouldThrowOnce?: boolean;
  /** 首次流读取是否中断 */
  streamErrorOnce?: boolean;
}

/** 构造可控假语言模型 */
function createFakeModel(options: FakeModelOptions = {}): {
  model: LanguageModelV3;
  stats: FakeStats;
} {
  const stats: FakeStats = {
    activeStream: 0,
    maxActiveStream: 0,
    activeGenerate: 0,
    maxActiveGenerate: 0,
  };
  let streamThrown = false;
  let streamErrored = false;
  let generateThrown = false;
  const model = {
    specificationVersion: 'v3',
    provider: 'fake',
    modelId: 'fake-model',
    supportedUrls: {},
    doGenerate: async (): Promise<LanguageModelV3GenerateResult> => {
      if (options.generateShouldThrowOnce && !generateThrown) {
        generateThrown = true;
        throw new Error('fake-generate-fail');
      }
      stats.activeGenerate += 1;
      stats.maxActiveGenerate = Math.max(stats.maxActiveGenerate, stats.activeGenerate);
      try {
        if (options.generateGate) {
          await options.generateGate();
        }
        return {} as LanguageModelV3GenerateResult;
      } finally {
        stats.activeGenerate -= 1;
      }
    },
    doStream: async (): Promise<{ stream: ReadableStream<LanguageModelV3StreamPart> }> => {
      if (options.streamShouldThrowOnce && !streamThrown) {
        streamThrown = true;
        throw new Error('fake-stream-fail');
      }
      if (options.streamErrorOnce && !streamErrored) {
        streamErrored = true;
        return {
          stream: new ReadableStream<LanguageModelV3StreamPart>({
            pull: (controller) => {
              controller.error(new Error('fake-stream-interrupt'));
            },
          }),
        };
      }
      stats.activeStream += 1;
      stats.maxActiveStream = Math.max(stats.maxActiveStream, stats.activeStream);
      const stream = new ReadableStream<LanguageModelV3StreamPart>({
        cancel: () => {
          stats.activeStream -= 1;
        },
      });
      return { stream };
    },
  } as unknown as LanguageModelV3;
  return { model, stats };
}

/** 计划型 provider 配置（单凭证） */
const PLAN_CONFIG = {
  providerKey: 'coralbricks-subscription',
  accountId: 'acc-1',
  apiKey: 'key-1',
};

/** 空调用参数 */
const EMPTY_OPTIONS = {} as LanguageModelV3CallOptions;

beforeEach(() => {
  resetProviderPlanCapLanesForTest();
});

describe('wrapModelWithProviderPlanCap（无 plan 直通）', () => {
  it('无计划上限的 provider 原样返回同一模型实例', () => {
    const { model } = createFakeModel();
    const wrapped = wrapModelWithProviderPlanCap(model, {
      providerKey: 'openai',
      accountId: 'acc-1',
      apiKey: 'key-1',
    });
    expect(wrapped).toBe(model);
  });

  it('空 provider 原样返回', () => {
    const { model } = createFakeModel();
    expect(wrapModelWithProviderPlanCap(model, { providerKey: '' })).toBe(model);
  });
});

describe('wrapModelWithProviderPlanCap（凭证作用域串行）', () => {
  it('同凭证流式请求串行：第二请求等待第一流结束后放行', async () => {
    const { model, stats } = createFakeModel();
    const wrapped = wrapModelWithProviderPlanCap(model, PLAN_CONFIG) as LanguageModelV3;

    const first = await wrapped.doStream(EMPTY_OPTIONS);
    expect(stats.activeStream).toBe(1);

    let secondResolved = false;
    const secondPromise = wrapped.doStream(EMPTY_OPTIONS).then((result) => {
      secondResolved = true;
      return result;
    });
    await flush();
    expect(secondResolved).toBe(false);
    expect(stats.activeStream).toBe(1);

    await first.stream.cancel();
    const second = await secondPromise;
    expect(secondResolved).toBe(true);
    expect(stats.maxActiveStream).toBe(1);

    await second.stream.cancel();
    expect(stats.activeStream).toBe(0);
  });

  it('不同凭证各自独立，不被串行', async () => {
    const { model, stats } = createFakeModel();
    const wrappedA = wrapModelWithProviderPlanCap(model, PLAN_CONFIG) as LanguageModelV3;
    const wrappedB = wrapModelWithProviderPlanCap(model, {
      ...PLAN_CONFIG,
      accountId: 'acc-2',
      apiKey: 'key-2',
    }) as LanguageModelV3;

    const first = await wrappedA.doStream(EMPTY_OPTIONS);
    const second = await wrappedB.doStream(EMPTY_OPTIONS);
    expect(stats.activeStream).toBe(2);
    expect(stats.maxActiveStream).toBe(2);

    await first.stream.cancel();
    await second.stream.cancel();
    expect(stats.activeStream).toBe(0);
  });

  it('同凭证生成请求串行', async () => {
    const gate = createDeferred();
    const { model, stats } = createFakeModel({ generateGate: () => gate.promise });
    const wrapped = wrapModelWithProviderPlanCap(model, PLAN_CONFIG) as LanguageModelV3;

    const firstPromise = wrapped.doGenerate(EMPTY_OPTIONS);
    await flush();
    const secondPromise = wrapped.doGenerate(EMPTY_OPTIONS);
    await flush();
    expect(stats.activeGenerate).toBe(1);

    gate.open();
    await firstPromise;
    await secondPromise;
    expect(stats.maxActiveGenerate).toBe(1);
    expect(stats.activeGenerate).toBe(0);
  });
});

describe('wrapModelWithProviderPlanCap（异常释放）', () => {
  it('流式调用抛错后释放租约，后续请求可立即放行', async () => {
    const { model } = createFakeModel({ streamShouldThrowOnce: true });
    const wrapped = wrapModelWithProviderPlanCap(model, PLAN_CONFIG) as LanguageModelV3;

    await expect(wrapped.doStream(EMPTY_OPTIONS)).rejects.toThrow('fake-stream-fail');

    // info 错误释放后：第二请求应立即拿到流，无需等待
    const second = await wrapped.doStream(EMPTY_OPTIONS);
    await second.stream.cancel();
  });

  it('流中途中断释放租约，后续请求可立即放行', async () => {
    const { model } = createFakeModel({ streamErrorOnce: true });
    const wrapped = wrapModelWithProviderPlanCap(model, PLAN_CONFIG) as LanguageModelV3;
    const first = await wrapped.doStream(EMPTY_OPTIONS);
    await expect(first.stream.getReader().read()).rejects.toThrow('fake-stream-interrupt');
    const second = await wrapped.doStream(EMPTY_OPTIONS);
    await second.stream.cancel();
  });

  it('生成抛错后释放租约，后续生成可立即放行', async () => {
    const { model } = createFakeModel({ generateShouldThrowOnce: true });
    const wrapped = wrapModelWithProviderPlanCap(model, PLAN_CONFIG) as LanguageModelV3;
    await expect(wrapped.doGenerate(EMPTY_OPTIONS)).rejects.toThrow('fake-generate-fail');
    await expect(wrapped.doGenerate(EMPTY_OPTIONS)).resolves.toBeDefined();
  });
});
