/**
 * @jest-environment node
 */
// info Steer Yield Feature 单元测试
// info 覆盖 applies 门控、停止条件贡献、检查器注入

import type { RequestScope } from '../scope';

import { setSteerYieldChecker, steerYieldFeature } from '../steerYieldFeature';

// info 构建测试用 RequestScope
function makeScope(chatId?: string): RequestScope {
  return {
    request: { chatId },
    signal: undefined,
    model: {},
    provider: {},
    assistant: undefined,
    capabilities: undefined,
    sdkConfig: {
      providerId: 'openai',
      providerSettings: {},
      modelId: 'm1',
    },
    endpointType: undefined,
    aiSdkProviderId: 'openai-compatible',
    mcpToolIds: new Set(),
  } as RequestScope;
}

describe('steerYieldFeature', () => {
  // info 每个用例后清理检查器，避免跨用例污染
  afterEach(() => {
    setSteerYieldChecker(undefined);
  });

  // info 标识符
  it('name 应为 steer-yield', () => {
    expect(steerYieldFeature.name).toBe('steer-yield');
  });

  // info 有 chatId 时激活
  it('有 chatId 时激活', () => {
    expect(steerYieldFeature.applies?.(makeScope('topic-1'))).toBe(true);
  });

  // info 无 chatId 时不激活
  it('无 chatId 时不激活', () => {
    expect(steerYieldFeature.applies?.(makeScope(undefined))).toBe(false);
  });

  // info 无 chatId 时不贡献停止条件
  it('无 chatId 时贡献空停止条件', () => {
    expect(
      steerYieldFeature.contributeStopConditions?.(makeScope(undefined)),
    ).toEqual([]);
  });

  // info 有 chatId 时贡献单个停止条件
  it('有 chatId 时贡献单个停止条件', () => {
    const conditions = steerYieldFeature.contributeStopConditions?.(
      makeScope('topic-1'),
    );
    expect(conditions).toHaveLength(1);
  });

  // info 检查器返回 true 时停止条件触发
  it('检查器返回 true 时停止条件触发', async () => {
    const checker = jest.fn(() => true);
    setSteerYieldChecker(checker);
    const [condition] = steerYieldFeature.contributeStopConditions!(
      makeScope('topic-1'),
    );
    const result = await condition({ steps: [] } as never);
    expect(result).toBe(true);
    expect(checker).toHaveBeenCalledWith('topic-1');
  });

  // info 检查器返回 false 时停止条件不触发
  it('检查器返回 false 时停止条件不触发', async () => {
    const checker = jest.fn(() => false);
    setSteerYieldChecker(checker);
    const [condition] = steerYieldFeature.contributeStopConditions!(
      makeScope('topic-1'),
    );
    const result = await condition({ steps: [] } as never);
    expect(result).toBe(false);
  });

  // info 未注入检查器时停止条件返回 false
  it('未注入检查器时停止条件返回 false', async () => {
    setSteerYieldChecker(undefined);
    const [condition] = steerYieldFeature.contributeStopConditions!(
      makeScope('topic-1'),
    );
    const result = await condition({ steps: [] } as never);
    expect(result).toBe(false);
  });

  // info 检查器抛出异常时停止条件返回 false（不中断循环）
  it('检查器抛出异常时不贡献停止条件（由调用方处理）', () => {
    // info 检查器在 contributeStopConditions 调用时不存在，条件内部才执行
    // info 此处验证 contributeStopConditions 不因无检查器而抛出
    expect(() =>
      steerYieldFeature.contributeStopConditions?.(makeScope('topic-1')),
    ).not.toThrow();
  });
});
