import { store } from '../../store/basicsModel';
import type { ModelAlias, ModelAliasInput } from './types';
import { StoreStorageKey } from '../../../../consts';

// info 模型别名存储 key
const MODEL_ALIASES_KEY = StoreStorageKey.GatewayModelAliasesStore;

// info 模型别名解析器
// info 三级查找：自定义别名 → 标准前缀规则 → 内置兜底
class ModelAliasResolver {
  // info 别名缓存
  private aliases: Map<string, ModelAlias> = new Map();

  // info 内置兜底映射
  private builtinFallbacks: Record<string, { provider: string; modelId: string }> = {
    'gpt-4o': { provider: 'openai', modelId: 'gpt-4o' },
    'gpt-4o-mini': { provider: 'openai', modelId: 'gpt-4o-mini' },
    'gpt-4-turbo': { provider: 'openai', modelId: 'gpt-4-turbo' },
    'gpt-3.5-turbo': { provider: 'openai', modelId: 'gpt-3.5-turbo' },
    'claude-3-5-sonnet-20241022': { provider: 'anthropic', modelId: 'claude-3-5-sonnet-20241022' },
    'claude-3-opus-20240229': { provider: 'anthropic', modelId: 'claude-3-opus-20240229' },
    'claude-3-haiku-20240307': { provider: 'anthropic', modelId: 'claude-3-haiku-20240307' },
  };

  // info 初始化
  init(): void {
    const stored = store.get<ModelAlias[]>(MODEL_ALIASES_KEY);
    if (stored && Array.isArray(stored)) {
      for (const alias of stored) {
        if (alias.enabled) {
          this.aliases.set(alias.externalModel, alias);
        }
      }
    }
  }

  // info 持久化
  private persist(): void {
    const data = Array.from(this.aliases.values());
    store.set(MODEL_ALIASES_KEY, data);
  }

  // info 解析外部 model 名称为内部 provider + modelId
  async resolve(externalModel: string): Promise<ModelAlias | null> {
    // info 1. 自定义别名
    const custom = this.aliases.get(externalModel);
    if (custom) {
      return { ...custom };
    }

    // info 2. 标准前缀规则（provider/modelId 形式）
    const slashIndex = externalModel.indexOf('/');
    if (slashIndex > 0) {
      const provider = externalModel.slice(0, slashIndex);
      const modelId = externalModel.slice(slashIndex + 1);
      return {
        externalModel,
        provider,
        modelId,
        enabled: true,
      };
    }

    // info 3. 内置兜底
    const fallback = this.builtinFallbacks[externalModel];
    if (fallback) {
      return {
        externalModel,
        provider: fallback.provider,
        modelId: fallback.modelId,
        enabled: true,
      };
    }

    return null;
  }

  // info 添加 / 更新别名
  async upsert(input: ModelAliasInput): Promise<void> {
    this.aliases.set(input.externalModel, {
      externalModel: input.externalModel,
      provider: input.provider,
      modelId: input.modelId,
      displayName: input.displayName,
      enabled: input.enabled,
    });
    this.persist();
  }

  // info 删除别名
  async remove(externalModel: string): Promise<void> {
    this.aliases.delete(externalModel);
    this.persist();
  }

  // info 列出所有别名
  async list(): Promise<ModelAlias[]> {
    return Array.from(this.aliases.values()).map((a) => ({ ...a }));
  }
}

// info 单例导出
export const modelAliasResolver = new ModelAliasResolver();