import {
  applyModelAwareCompactionReserveTokensFloor,
  COMPACTION_RESERVE_TOKENS_FLOOR_RATIO,
  DEFAULT_COMPACTION_RESERVE_TOKENS_FLOOR,
  resolveModelContextWindow,
} from './openclaw-compaction';

/** 构造带指定 provider/model 的配置 */
function buildConfig(options: {
  providerKey: string;
  modelId: string;
  contextWindow?: number;
  contextTokens?: number;
  api?: string;
  defaultModelRef?: string;
}): Record<string, unknown> {
  const config: Record<string, unknown> = {
    models: {
      providers: {
        [options.providerKey]: {
          ...(options.api ? { api: options.api } : {}),
          models: [
            {
              id: options.modelId,
              ...(options.contextWindow !== undefined ? { contextWindow: options.contextWindow } : {}),
              ...(options.contextTokens !== undefined ? { contextTokens: options.contextTokens } : {}),
            },
          ],
        },
      },
    },
  };
  if (options.defaultModelRef) {
    config.agents = { defaults: { model: { primary: options.defaultModelRef } } };
  }
  return config;
}

describe('resolveModelContextWindow', () => {
  it('读取显式 contextWindow', () => {
    const config = buildConfig({ providerKey: 'openai', modelId: 'gpt-x', contextWindow: 400_000 });
    expect(resolveModelContextWindow(config, 'openai/gpt-x')).toBe(400_000);
  });

  it('contextTokens 优先于 contextWindow', () => {
    const config = buildConfig({
      providerKey: 'openai',
      modelId: 'gpt-x',
      contextWindow: 400_000,
      contextTokens: 1_000_000,
    });
    expect(resolveModelContextWindow(config, 'openai/gpt-x')).toBe(1_000_000);
  });

  it('无显式元数据时返回 undefined（不做模型名推断）', () => {
    const config = buildConfig({ providerKey: 'openai', modelId: 'gpt-x' });
    expect(resolveModelContextWindow(config, 'openai/gpt-x')).toBeUndefined();
  });

  it('ollama 前缀 provider 被钳制到本地模型窗口上限', () => {
    const config = buildConfig({
      providerKey: 'ollama',
      modelId: 'llama3',
      contextWindow: 1_000_000,
    });
    expect(resolveModelContextWindow(config, 'ollama/llama3')).toBe(131_072);
  });

  it('普通 hosted provider 含 local 词段不被误钳', () => {
    const config = buildConfig({
      providerKey: 'openai-local-proxy',
      modelId: 'gpt-x',
      contextWindow: 400_000,
    });
    expect(resolveModelContextWindow(config, 'openai-local-proxy/gpt-x')).toBe(400_000);
  });

  it('模型引用格式非法时返回 undefined', () => {
    const config = buildConfig({ providerKey: 'openai', modelId: 'gpt-x', contextWindow: 400_000 });
    expect(resolveModelContextWindow(config, 'invalid')).toBeUndefined();
    expect(resolveModelContextWindow(config, '/gpt-x')).toBeUndefined();
    expect(resolveModelContextWindow(config, 'openai/')).toBeUndefined();
  });
});

describe('applyModelAwareCompactionReserveTokensFloor', () => {
  it('按显式窗口的 25% 计算预留', () => {
    const config = buildConfig({
      providerKey: 'openai',
      modelId: 'gpt-x',
      contextWindow: 1_000_000,
      defaultModelRef: 'openai/gpt-x',
    });
    expect(applyModelAwareCompactionReserveTokensFloor(config, 'openai/gpt-x')).toBe(true);
    const compaction = (config.agents as Record<string, unknown>).defaults as Record<string, unknown>;
    const reserve = ((compaction.compaction as Record<string, unknown>).reserveTokensFloor);
    expect(reserve).toBe(1_000_000 * COMPACTION_RESERVE_TOKENS_FLOOR_RATIO);
  });

  it('无显式元数据时回退保守 50k', () => {
    const config = buildConfig({
      providerKey: 'openai',
      modelId: 'gpt-x',
      defaultModelRef: 'openai/gpt-x',
    });
    expect(applyModelAwareCompactionReserveTokensFloor(config, 'openai/gpt-x')).toBe(true);
    const defaults = (config.agents as Record<string, unknown>).defaults as Record<string, unknown>;
    const reserve = (defaults.compaction as Record<string, unknown>).reserveTokensFloor;
    expect(reserve).toBe(DEFAULT_COMPACTION_RESERVE_TOKENS_FLOOR);
  });

  it('预留值一致时返回 false（幂等）', () => {
    const config = buildConfig({
      providerKey: 'openai',
      modelId: 'gpt-x',
      contextWindow: 200_000,
      defaultModelRef: 'openai/gpt-x',
    });
    (config.agents as Record<string, unknown>).defaults = {
      model: { primary: 'openai/gpt-x' },
      compaction: { mode: 'safeguard', reserveTokensFloor: 50_000 },
    };
    expect(applyModelAwareCompactionReserveTokensFloor(config, 'openai/gpt-x')).toBe(false);
  });
});
