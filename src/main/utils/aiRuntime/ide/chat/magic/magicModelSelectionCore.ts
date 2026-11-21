/**
 * magicModelSelectionCore — magic 辅助模型选择纯核心。
 *
 * 规则与 OMP 一致：`edit.magic.model` 显式配置优先；未配置时使用 `smol` 角色；
 * 两者都没有时返回空选择，由上层明确失败（不静默回退主模型）。
 */

/** 设置快照（只取本核心关心的两个键） */
export interface MagicModelSettingSnapshot {
  /** `edit.magic.model` 显式配置 */
  magicModel?: unknown;
  /** `smol` 角色模型 */
  smolRole?: unknown;
}

/** 模型选择结果 */
export interface MagicModelSelection {
  /** 选中的模型条目 id（未配置时 undefined） */
  modelId?: string;
  /** 是否来自显式配置 */
  explicit: boolean;
}

/** 读取非空 trim 字符串 */
function readId(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * 解析 magic 辅助模型条目 id：显式 > smol 角色 > 空。
 * @param snapshot 设置快照
 * @returns 选择结果
 */
export function resolveMagicModelSelection(snapshot: MagicModelSettingSnapshot): MagicModelSelection {
  const explicit = readId(snapshot.magicModel);
  if (explicit !== '') {
    return { modelId: explicit, explicit: true };
  }
  const smol = readId(snapshot.smolRole);
  if (smol !== '') {
    return { modelId: smol, explicit: false };
  }
  return { explicit: false };
}
