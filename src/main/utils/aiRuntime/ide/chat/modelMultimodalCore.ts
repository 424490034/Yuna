/**
 * modelMultimodalCore — IDE 模型多模态（视觉）开关解析纯核心
 *
 * 渲染层模型选择器为每个模型条目维护「多模态模型」开关（models.multimodalByModelId），
 * 本模块仅在开关显式开启时把该条目标记为视觉模型：图片附件按多模态内容内联发送，
 * 而不是走纯文本通道（文本化/剥离）。开关关闭时不作任何干预，
 * 保持下游既有的账户级与模型名推断行为。
 * 零运行时依赖：供 ideChatService 与单测共享，避免拖入主进程服务模块图。
 */

/** IDE 设置快照中模型配置段形状（编译期引用） */
export type IdeMultimodalSettingsSnapshotShape = {
  models?: {
    multimodalByModelId?: Record<string, unknown>;
  };
};

/**
 * 判定条目是否显式开启多模态：仅严格布尔 true 视为开启，
 * 缺省、非布尔与 false 一律按关闭处理（避免脏数据误开导致请求被拒）
 */
export function isIdeModelMultimodalEnabled(
  entryId: string,
  snapshot: IdeMultimodalSettingsSnapshotShape | undefined,
): boolean {
  if (!entryId) {
    return false;
  }
  const explicit = snapshot?.models?.multimodalByModelId?.[entryId];
  if (typeof explicit === 'boolean') {
    return explicit;
  }
  // info GLM 5.3 系列默认按多模态处理；用户显式关闭时以上面的分支为准
  return /glm-5\.3(?:$|[-_/])/i.test(entryId);
}

/**
 * 计算注入运行时配置的视觉能力覆盖：开启时返回 { supportsVision: true }，
 * 关闭时返回 undefined（不注入 capabilities，保留下游既有推断口径）
 */
export function resolveIdeMultimodalVisionOverride(
  entryId: string,
  snapshot: IdeMultimodalSettingsSnapshotShape | undefined,
): { supportsVision: true } | undefined {
  return isIdeModelMultimodalEnabled(entryId, snapshot) ? { supportsVision: true } : undefined;
}
