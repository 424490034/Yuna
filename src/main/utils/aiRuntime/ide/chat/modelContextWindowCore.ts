/**
 * modelContextWindowCore — IDE 模型上下文窗口解析纯核心
 *
 * 渲染层模型选择器为每个模型条目维护"更大上下文"开关（models.maxContextByModelId），
 * 本模块据此把条目配置的上下文窗口扩展至不低于 1M（复杂长任务场景）。
 * 零运行时依赖：供 ideChatService 与单测共享，避免拖入主进程服务模块图。
 */

/** IDE 设置快照中模型条目形状（与渲染层 UserModelEntry 对齐；编译期引用） */
export type IdeModelEntrySnapshotShape = {
  id: string;
  providerId: string;
  contextWindowTokens?: number;
};

/** IDE 设置快照中模型配置段形状（编译期引用） */
export type IdeModelSettingsSnapshotShape = {
  models?: {
    maxContextByModelId?: Record<string, unknown>;
  };
};

/** 更大上下文（Max）覆盖阈值：开启后上下文窗口扩展至 1M（复杂长任务场景） */
export const IDE_MAX_CONTEXT_TOKENS = 1_000_000;

/**
 * 计算模型上下文窗口：条目配置为基础，启用"更大上下文"时扩展至不低于 1M；
 * 未配置条目值且未开启时返回 undefined（由消费侧取缺省）
 */
export function resolveIdeContextWindowTokens(
  entry: Pick<IdeModelEntrySnapshotShape, 'id' | 'contextWindowTokens'>,
  snapshot: IdeModelSettingsSnapshotShape | undefined,
): number | undefined {
  const base =
    typeof entry.contextWindowTokens === 'number' && entry.contextWindowTokens > 0
      ? entry.contextWindowTokens
      : undefined;
  if (snapshot?.models?.maxContextByModelId?.[entry.id] !== true) {
    return base;
  }
  return Math.max(base ?? 0, IDE_MAX_CONTEXT_TOKENS);
}
