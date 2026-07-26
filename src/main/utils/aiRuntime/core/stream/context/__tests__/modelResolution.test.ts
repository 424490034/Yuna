/**
 * @jest-environment node
 */
// info modelResolution 测试
// info 验证模型解析逻辑：@提及优先、默认模型兜底、siblingsGroupId 分配

import {
  resolveModels,
  resolveAssistantModelId,
  resolvePersistentSiblingsGroupId,
  __resetSiblingsGroupCounter,
  type ModelResolutionDeps,
} from '../modelResolution';

// info 创建测试用依赖
function createDeps(overrides: Partial<ModelResolutionDeps> = {}): ModelResolutionDeps {
  return {
    getAssistantModelId: jest.fn((id: string) => `assistant-${id}-model`),
    getDefaultModelId: jest.fn(() => 'global-default-model'),
    getChildrenByParentId: jest.fn(() => []),
    ...overrides,
  };
}

describe('resolveModels', () => {
  it('@提及模型列表优先返回', () => {
    const result = resolveModels(
      { mentionedModelIds: ['model-a', 'model-b'] },
      createDeps(),
    );
    expect(result).toEqual(['model-a', 'model-b']);
  });

  it('无@提及时使用显式 defaultModelId', () => {
    const result = resolveModels(
      { defaultModelId: 'explicit-default' },
      createDeps(),
    );
    expect(result).toEqual(['explicit-default']);
  });

  it('无@提及和显式 defaultModelId 时回退到 assistant 解析', () => {
    const deps = createDeps();
    const result = resolveModels(
      { assistantId: 'asst-1' },
      deps,
    );
    expect(result).toEqual(['assistant-asst-1-model']);
  });

  it('无任何配置时回退到全局默认模型', () => {
    const deps = createDeps();
    const result = resolveModels({}, deps);
    expect(result).toEqual(['global-default-model']);
  });

  it('mentionedModelIds 为空数组时回退到 defaultModelId', () => {
    const result = resolveModels(
      { mentionedModelIds: [], defaultModelId: 'fallback' },
      createDeps(),
    );
    expect(result).toEqual(['fallback']);
  });
});

describe('resolveAssistantModelId', () => {
  it('显式 defaultModelId 优先级最高', () => {
    const result = resolveAssistantModelId(
      { defaultModelId: 'explicit', assistantId: 'asst-1' },
      createDeps(),
    );
    expect(result.assistantId).toBeUndefined();
    expect(result.defaultModelId).toBe('explicit');
  });

  it('assistantId 存在时返回 assistant 的模型', () => {
    const deps = createDeps();
    const result = resolveAssistantModelId(
      { assistantId: 'asst-1' },
      deps,
    );
    expect(result.assistantId).toBe('asst-1');
    expect(result.defaultModelId).toBe('assistant-asst-1-model');
    expect(deps.getAssistantModelId).toHaveBeenCalledWith('asst-1');
  });

  it('assistant 无模型时抛出错误', () => {
    const deps = createDeps({
      getAssistantModelId: jest.fn(() => null),
    });
    expect(() =>
      resolveAssistantModelId({ assistantId: 'asst-1' }, deps),
    ).toThrow(/未配置模型/);
  });

  it('无 assistantId 时使用全局默认模型', () => {
    const deps = createDeps();
    const result = resolveAssistantModelId({}, deps);
    expect(result.assistantId).toBeUndefined();
    expect(result.defaultModelId).toBe('global-default-model');
    expect(deps.getDefaultModelId).toHaveBeenCalled();
  });

  it('无 assistant 且无全局默认模型时抛出错误', () => {
    const deps = createDeps({
      getDefaultModelId: jest.fn(() => null),
    });
    expect(() => resolveAssistantModelId({}, deps)).toThrow(
      /无 assistant 且未配置全局默认模型/,
    );
  });
});

describe('resolvePersistentSiblingsGroupId', () => {
  beforeEach(() => {
    __resetSiblingsGroupCounter();
  });

  it('多模型场景分配新组 ID', () => {
    const result = resolvePersistentSiblingsGroupId(
      ['model-a', 'model-b'],
      false,
      'msg-1',
    );
    expect(result).toBeDefined();
    expect(typeof result).toBe('number');
    expect(result).toBeGreaterThan(0);
  });

  it('单模型非 regenerate 返回 undefined', () => {
    const result = resolvePersistentSiblingsGroupId(
      ['model-a'],
      false,
      'msg-1',
    );
    expect(result).toBeUndefined();
  });

  it('单模型 regenerate 且无已有组时分配新组', () => {
    const deps = createDeps({
      getChildrenByParentId: jest.fn(() => []),
    });
    const result = resolvePersistentSiblingsGroupId(
      ['model-a'],
      true,
      'msg-1',
      deps,
    );
    expect(result).toBeDefined();
    expect(typeof result).toBe('number');
  });

  it('单模型 regenerate 且有已有组时继承组 ID', () => {
    const existingGroupId = '12345';
    const deps = createDeps({
      getChildrenByParentId: jest.fn(() => [
        { siblingsGroupId: existingGroupId },
      ]),
    });
    const result = resolvePersistentSiblingsGroupId(
      ['model-a'],
      true,
      'msg-1',
      deps,
    );
    expect(result).toBe(12345);
  });

  it('单模型 regenerate 且子消息有非数字组 ID 时分配新组', () => {
    const deps = createDeps({
      getChildrenByParentId: jest.fn(() => [
        { siblingsGroupId: 'not-a-number' },
      ]),
    });
    const result = resolvePersistentSiblingsGroupId(
      ['model-a'],
      true,
      'msg-1',
      deps,
    );
    expect(result).toBeDefined();
    expect(typeof result).toBe('number');
  });

  it('连续调用多模型场景生成递增的组 ID', () => {
    const result1 = resolvePersistentSiblingsGroupId(
      ['model-a', 'model-b'],
      false,
      'msg-1',
    );
    const result2 = resolvePersistentSiblingsGroupId(
      ['model-c', 'model-d'],
      false,
      'msg-2',
    );
    expect(result2).toBeGreaterThan(result1!);
  });
});
