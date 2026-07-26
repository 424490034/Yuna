// info 模型解析工具 - 解析调度请求中的模型配置
// info 适配 yuan-platform 架构：通过依赖注入解耦 assistant/model/topic 服务
// info 核心职责：
// info   1. resolveModels - 解析本次调度使用的模型 ID 列表
// info   2. resolveAssistantModelId - 解析助手关联的默认模型 ID
// info   3. resolvePersistentSiblingsGroupId - 解析多模型兄弟组 ID

// info 模型解析依赖 - 由调用方注入，避免强耦合具体服务
// info 未注入时使用空实现，返回 undefined 让调用方自行兜底
export interface ModelResolutionDeps {
  // info 根据 assistantId 获取其配置的模型 ID
  getAssistantModelId?: (assistantId: string) => string | null | undefined;
  // info 获取全局默认模型 ID（无 assistant 时兜底）
  getDefaultModelId?: () => string | null | undefined;
  // info 根据 userMessageId 获取其子消息列表（用于 siblingsGroupId 继承）
  // info 返回的元素需包含 siblingsGroupId 字段供 resolvePersistentSiblingsGroupId 读取
  getChildrenByParentId?: (userMessageId: string) => Array<{ siblingsGroupId?: string }>;
}

// info 模型解析配置 - 从调度请求中提取的模型选择参数
export interface ModelResolutionConfig {
  // info 助手 ID（可选，无 assistant 时使用默认模型）
  assistantId?: string | null;
  // info @提及的模型 ID 列表（可选，多模型场景使用第一个或全部）
  mentionedModelIds?: string[];
  // info 显式指定的默认模型 ID（可选，优先级高于 assistant/default）
  defaultModelId?: string;
}

// info resolveAssistantModelId 的返回值
export interface ResolvedAssistantModel {
  // info 助手 ID（无 assistant 时为 undefined）
  assistantId: string | undefined;
  // info 解析得到的默认模型 ID
  defaultModelId: string;
}

// info 空依赖实现 - 所有方法返回 undefined
const NOOP_DEPS: ModelResolutionDeps = {
  getAssistantModelId: () => undefined,
  getDefaultModelId: () => undefined,
  getChildrenByParentId: () => [],
};

// info 合并依赖 - 用 NOOP_DEPS 填充未注入的字段
function mergeDeps(deps?: ModelResolutionDeps): ModelResolutionDeps {
  return { ...NOOP_DEPS, ...deps };
}

// info 解析模型列表 - @提及优先，其次默认模型
// info 单模型场景返回长度 1 数组，多模型场景返回全部提及模型
export function resolveModels(
  config: ModelResolutionConfig,
  deps?: ModelResolutionDeps,
): string[] {
  // info @提及的模型列表优先（多模型并行场景）
  if (config.mentionedModelIds && config.mentionedModelIds.length > 0) {
    return [...config.mentionedModelIds];
  }

  // info 显式 defaultModelId 优先于 assistant/default 配置
  if (config.defaultModelId) {
    return [config.defaultModelId];
  }

  // info 兜底：解析 assistant/default 模型
  const resolved = resolveAssistantModelId(config, deps);
  return [resolved.defaultModelId];
}

// info 解析助手模型 ID - assistant 优先，其次全局默认
// info assistantId 为空时返回 undefined（非哨兵值），由调用方决定如何处理
export function resolveAssistantModelId(
  config: ModelResolutionConfig,
  deps?: ModelResolutionDeps,
): ResolvedAssistantModel {
  const merged = mergeDeps(deps);

  // info 显式 defaultModelId 优先级最高（调用方已确定模型）
  if (config.defaultModelId) {
    return { assistantId: undefined, defaultModelId: config.defaultModelId };
  }

  // info assistantId 存在时读取其配置的模型
  if (config.assistantId) {
    const modelId = merged.getAssistantModelId?.(config.assistantId);
    if (!modelId) {
      throw new Error(`助手 ${config.assistantId} 未配置模型`);
    }
    return { assistantId: config.assistantId, defaultModelId: modelId };
  }

  // info 兜底：全局默认模型
  const defaultModelId = merged.getDefaultModelId?.();
  if (!defaultModelId) {
    throw new Error('无 assistant 且未配置全局默认模型');
  }
  return { assistantId: undefined, defaultModelId };
}

// info siblingsGroup 计数器 - 进程级单调递增，用于生成唯一组 ID
// info 与 cherry-studio 实现一致：Date.now() * 1000 + counter，counter 每 1000 取模
let siblingsGroupCounter = 0;

// info 生成下一个 siblingsGroupId - 进程内唯一，重置后从 0 开始
function nextSiblingsGroupId(): number {
  siblingsGroupCounter = (siblingsGroupCounter + 1) % 1000;
  return Date.now() * 1000 + siblingsGroupCounter;
}

// info 重置 siblingsGroup 计数器 - 仅供测试使用，重置为初始值
export function __resetSiblingsGroupCounter(): void {
  siblingsGroupCounter = 0;
}

// info 解析持久化兄弟组 ID - 多模型分配新组，单模型 regenerate 继承或分配
// info 纯读取操作，不修改任何状态
// info   - 多模型（models.length > 1）-> 分配新组 ID
// info   - 单模型且非 regenerate -> undefined（无需分组）
// info   - 单模型 regenerate -> 继承已有组或分配新组
export function resolvePersistentSiblingsGroupId(
  models: string[],
  isRegenerate: boolean,
  userMessageId: string,
  deps?: ModelResolutionDeps,
): number | undefined {
  // info 多模型场景：分配新组 ID
  if (models.length > 1) return nextSiblingsGroupId();

  // info 单模型非 regenerate：无需分组
  if (!isRegenerate) return undefined;

  // info regenerate 场景：尝试继承已有组 ID
  const merged = mergeDeps(deps);
  const children = merged.getChildrenByParentId?.(userMessageId) ?? [];
  for (const child of children) {
    if (child.siblingsGroupId) {
      // info 已有数字组 ID，解析并返回
      const existing = Number(child.siblingsGroupId);
      if (Number.isFinite(existing) && existing > 0) {
        return existing;
      }
    }
  }

  // info 无可继承的组 ID，分配新组
  return nextSiblingsGroupId();
}
