/**
 * 活动编辑器投影：把 IDE 的「焦点组 + 组内活动 tab」收敛成全局唯一的活动编辑器语义。
 *
 * 官方语义锚点（1.138.0，行为目标）：
 * - `vscode.window.activeTextEditor` 全局唯一，取自焦点编辑器（mainThreadDocumentsAndEditors
 *   的 `_updateState` 以 hasTextFocus/hasWidgetFocus 判定 activeEditor）；
 * - 焦点组无文本编辑器时 activeTextEditor === undefined；
 * - 组关闭后焦点回落 MRU 次序组（editorGroupModel MOST_RECENTLY_ACTIVE 语义）。
 *
 * 模型常驻（keepCurrentModel）下「打开文档集合 ≠ 用户感知 tab 集合」，
 * 本模块只做投影（输入为组状态快照），不维护任何状态。
 */

/** 活动编辑器投影输入 */
export interface ActiveEditorProjectionInput {
  /** 焦点组 id（编辑器组服务 activeGroupId） */
  activeGroupId: string | null;
  /** 各组的活动 tab 对应的 monacoDocumentPath（file:// 绝对路径串）；null 表示该组无活动文本 tab */
  activeGroupTabs: Map<string, string | null>;
  /** 锁定组集合（锁定组不投影为活动编辑器） */
  lockedGroupIds: ReadonlySet<string>;
  /** 组激活 MRU 栈（首=最近激活；缺省按 tab 表出现顺序回落） */
  groupMru?: readonly string[];
}

/** 活动编辑器投影输出 */
export interface ActiveEditorProjection {
  /** 活动组 id；无可投影组时为 null */
  groupId: string | null;
  /** 活动文档路径；null 表示活动编辑器不是文本文档（activeTextEditor === undefined 语义） */
  path: string | null;
}

/**
 * 投影规则：
 * 1. 无焦点组 → {null, null}
 * 2. 焦点组锁定 → 回落到 MRU 栈中下一个非锁定且存在于 tab 表的组，再按规则 3/4 输出；全部不可用 → {null, null}
 * 3. 焦点组空（无活动 tab 或悬空组）→ {activeGroupId, null}
 * 4. 其余 → {activeGroupId, activeTabPath}
 */
export function projectActiveEditor(input: ActiveEditorProjectionInput): ActiveEditorProjection {
  const { activeGroupId, activeGroupTabs, lockedGroupIds, groupMru } = input;
  // 规则 1：无焦点组无可投影对象
  if (!activeGroupId) {
    return { groupId: null, path: null };
  }
  // 规则 2：焦点组锁定 → 沿 MRU 栈找第一个非锁定且存活组
  let targetGroupId = activeGroupId;
  if (lockedGroupIds.has(activeGroupId)) {
    const candidates = groupMru ?? [...activeGroupTabs.keys()];
    const fallback = candidates.find(
      (id) => id !== activeGroupId && !lockedGroupIds.has(id) && activeGroupTabs.has(id)
    );
    if (!fallback) {
      return { groupId: null, path: null };
    }
    targetGroupId = fallback;
  }
  // 规则 3/4：组存在且有活动 tab → 输出路径；空组/悬空组 → path 为 null
  const path = activeGroupTabs.get(targetGroupId) ?? null;
  return { groupId: targetGroupId, path };
}
