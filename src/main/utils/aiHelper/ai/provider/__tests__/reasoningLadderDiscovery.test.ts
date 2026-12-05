/**
 * reasoning 梯度对象发现单测：对象形态 / 嵌套 metadata / 扁平方言优先 / native / requiresEffort /
 * 与 listModelsParse 及 OMP 目录合并的接线。
 *
 * @jest-environment node
 */
import { parseModelList } from '../listModelsParse';
import { extractDiscoveredReasoningLadder } from '../reasoningLadderCore';
import { mergeOmpProviderCatalog } from '../omp/catalogMerge';

describe('extractDiscoveredReasoningLadder', () => {
  it('解析对象形态 supported_efforts/default_effort', () => {
    const ladder = extractDiscoveredReasoningLadder({
      record: {
        reasoning: { supported_efforts: ['max', 'low', 'high'], default_effort: 'high' },
      },
    });
    expect(ladder).toEqual({
      efforts: ['max', 'low', 'high'],
      defaultEffort: 'high',
      requiresEffort: false,
      source: 'object',
    });
  });

  it('解析嵌套 metadata.reasoning（effort 对象项）', () => {
    const ladder = extractDiscoveredReasoningLadder({
      record: {
        metadata: {
          reasoning: {
            supported_efforts: [{ effort: 'low' }, { effort: 'medium' }, { effort: 'LOW' }],
            default_effort: 'medium',
          },
        },
      },
    });
    expect(ladder).toMatchObject({
      efforts: ['low', 'medium'],
      defaultEffort: 'medium',
      source: 'object',
    });
  });

  it('扁平方言与对象形态并存时扁平优先', () => {
    const ladder = extractDiscoveredReasoningLadder({
      record: {
        supported_reasoning_levels: ['minimal', 'high'],
        reasoning: { supported_efforts: ['low'], default_effort: 'low' },
      },
    });
    expect(ladder).toMatchObject({
      efforts: ['minimal', 'high'],
      source: 'flat',
    });
  });

  it('reasoning:true 为 native；reasoning:false 不产梯度', () => {
    expect(extractDiscoveredReasoningLadder({ record: { reasoning: true } })).toEqual({
      efforts: [],
      requiresEffort: false,
      source: 'native',
    });
    expect(extractDiscoveredReasoningLadder({ record: { reasoning: false } })).toBeUndefined();
  });

  it('reasoning_required 映射 requiresEffort', () => {
    const ladder = extractDiscoveredReasoningLadder({
      record: {
        reasoning: { supported_efforts: [{ effort: 'high' }] },
        reasoning_required: true,
      },
    });
    expect(ladder?.requiresEffort).toBe(true);
  });

  it('非法 supported_efforts 返回 undefined 且不抛错', () => {
    expect(
      extractDiscoveredReasoningLadder({ record: { reasoning: { supported_efforts: 123 } } }),
    ).toBeUndefined();
    expect(extractDiscoveredReasoningLadder({ record: {} })).toBeUndefined();
  });
});

describe('listModelsParse 接线', () => {
  it('OpenAI 兼容响应解析出 reasoningLadder', () => {
    const models = parseModelList(
      {
        data: [
          {
            id: 'reasoning-model',
            name: 'Reasoning',
            reasoning: { supported_efforts: ['low', 'high'], default_effort: 'high' },
          },
        ],
      },
      'openai-completions',
    );
    expect(models[0]).toMatchObject({
      id: 'reasoning-model',
      reasoningLadder: {
        efforts: ['low', 'high'],
        defaultEffort: 'high',
        source: 'object',
      },
    });
  });

  it('无 reasoning 字段的模型不产生 reasoningLadder 键', () => {
    const models = parseModelList({ data: [{ id: 'plain-model' }] }, 'openai-completions');
    expect(models[0]).not.toHaveProperty('reasoningLadder');
  });
});

describe('OMP 目录合并保留 reasoningLadder', () => {
  it('首次写入与下次无梯度刷新均保留梯度', () => {
    const modelId = 'merge-model';
    const first = mergeOmpProviderCatalog({
      fresh: [
        {
          id: modelId,
          reasoningLadder: {
            efforts: ['low', 'high'],
            defaultEffort: 'high',
            requiresEffort: false,
            source: 'object',
          },
        },
      ],
      now: 100,
    });
    expect(first.models[0]?.reasoningLadder).toMatchObject({ efforts: ['low', 'high'] });

    const second = mergeOmpProviderCatalog({
      previous: { models: first.models, updatedAt: 100 },
      fresh: [{ id: modelId }],
      now: 200,
    });
    expect(second.models[0]?.reasoningLadder).toMatchObject({
      defaultEffort: 'high',
      source: 'object',
    });
  });
});
