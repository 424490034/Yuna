/**
 * visionFallbackCore — 视觉兜底模型判定纯核心
 *
 * 职责：当轮用户消息含图片、主模型不具备视觉能力、且设置页已配置「视觉兜底」模型时，
 * 判定本轮请求整体切换到兜底模型；下轮无图自然回归主模型（零状态切换）。
 * 与手动「多模态开关」互斥：开关是用户断言模型有视觉（直发图片），兜底是判定无视觉时救场。
 *
 * 零运行时依赖：判定输入输出均为纯数据，供 ideChatService 与单测共享。
 */

/** 历史消息最小形状（判定图片是否存在于当轮消息；index signature 容纳多余字段） */
export interface VisionFallbackHistoryItemLike {
  /** 消息角色 */
  role: string;
  /** 落库引用块（含附件引用；存在时优先于 parts） */
  blocks?: ReadonlyArray<unknown> | null;
  /** 旧版附件 parts（无 blocks 时回退扫描） */
  parts?: ReadonlyArray<unknown> | null;
  /** 其余字段透传容忍（结构化 content 等不参与判定） */
  [key: string]: unknown;
}

/** 主模型运行时配置最小形状（视觉能力判定输入） */
export interface VisionFallbackConfigLike {
  /** 运行时能力位（supportsVision 显式 true 才视为有视觉） */
  capabilities?: { supportsVision?: boolean };
  /** 模型条目 id（兜底模型不得与主模型相同，防自指死循环） */
  accountId?: string;
}

/** 判定结果（触发时携带兜底模型条目 id 与展示名） */
export interface VisionFallbackDecision {
  /** 是否本轮切换兜底模型 */
  useFallback: boolean;
  /** 兜底模型条目 id（仅 useFallback 时有效） */
  fallbackModelId?: string;
  /** 兜底模型展示名（气泡角标数据源；缺失回退条目 id） */
  fallbackModelName?: string;
}

/** 兜底模型条目快照（设置档模型条目最小形状） */
export interface VisionFallbackEntryLike {
  /** 条目 id */
  id?: string;
  /** 条目展示名（角标展示用） */
  displayName?: string;
}

/**
 * 判定消息是否携带图片附件引用（与 buildModelMessage 同口径：blocks 优先、parts 回退）
 *
 * @param item 历史消息
 * @returns 是否含图片引用
 */
export function hasImageAttachmentRef(item: VisionFallbackHistoryItemLike): boolean {
  if (item.role !== 'user') {
    return false;
  }
  // info 落库引用块：blocks 内 attachment 块的 refs 中存在 image 类型即视为带图
  if (Array.isArray(item.blocks) && item.blocks.length > 0) {
    for (const block of item.blocks) {
      const refs = (block as { refs?: unknown } | null)?.refs;
      if (!Array.isArray(refs)) {
        continue;
      }
      for (const ref of refs) {
        if (
          ref &&
          typeof ref === 'object' &&
          (ref as { type?: unknown }).type === 'image'
        ) {
          return true;
        }
      }
    }
    return false;
  }
  // info 旧记录兼容：parts 扫描，attachment part 的 kind/type 为 image 即视为带图
  if (Array.isArray(item.parts)) {
    for (const part of item.parts) {
      if (!part || typeof part !== 'object') {
        continue;
      }
      const candidate = part as { kind?: unknown; type?: unknown };
      const kind = String(candidate.kind ?? candidate.type ?? '');
      if (kind === 'image' || kind === 'attachment-image') {
        return true;
      }
    }
  }
  return false;
}

/**
 * 判定当轮是否使用视觉兜底模型
 *
 * 触发条件（全部满足）：
 * 1. 末条 user 消息携带图片附件（本轮有图需要读）
 * 2. 主模型 capabilities.supportsVision !== true（纯文本模型，图片将被剥离）
 * 3. 设置页配置了视觉兜底模型且不等于主模型条目（防自指）
 *
 * @param history 轮次历史（末条 user 即当轮消息）
 * @param mainConfig 主模型运行时配置
 * @param fallbackModelId 兜底模型条目 id（未配置为空）
 * @param entries 设置档模型条目列表（解析兜底模型展示名）
 * @returns 判定结论
 */
export function decideVisionFallback(
  history: readonly VisionFallbackHistoryItemLike[],
  mainConfig: VisionFallbackConfigLike,
  fallbackModelId: string | undefined,
  entries: readonly VisionFallbackEntryLike[] = [],
): VisionFallbackDecision {
  // info 未配置兜底：立即不触发（最常见路径，零开销）
  const explicit = fallbackModelId?.trim();
  if (!explicit) {
    return { useFallback: false };
  }
  // info 主模型已有视觉能力：无需兜底（含手动多模态开关开启的情形，两机制互斥）
  if (mainConfig.capabilities?.supportsVision === true) {
    return { useFallback: false };
  }
  // info 当轮末条 user 消息无图片：纯文本轮不切换（下轮无图自然回归主模型）
  const lastUser = [...history].reverse().find((item) => item.role === 'user');
  if (!lastUser || !hasImageAttachmentRef(lastUser)) {
    return { useFallback: false };
  }
  // info 兜底模型不得与主模型同条目（自指无意义且可能死循环）
  if (mainConfig.accountId && mainConfig.accountId === explicit) {
    return { useFallback: false };
  }
  // info 解析兜底模型展示名（气泡角标数据源；条目不存在时仍允许切换，解析失败由调用方兜底处理）
  const entry = entries.find((item) => item.id === explicit);
  return {
    useFallback: true,
    fallbackModelId: explicit,
    fallbackModelName: entry?.displayName?.trim() || explicit,
  };
}
